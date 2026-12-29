"""Env-stripped, non-dumpable, resource-capped subprocess worker for untrusted Office/PDF parsing and editing.

Running ``openpyxl``, ``lxml``, ``pypdf``, and Office XML mutators inside a disposable child process whose environment
is stripped of secrets (with ``PR_SET_DUMPABLE=0`` on both parent and child, bounded pipe/file reads, ``O_NOFOLLOW``
output reads, and OS CPU/FSIZE/AS limits) keeps parser crashes, memory spikes, and env/proc-environ reads out of the
web process. Note: the child currently shares the container UID and filesystem with ``edge-api`` (so file-mounted
secrets such as ``/var/run/secrets/conclave/token`` remain reachable by a compromised parser until deployed under a
separate UID or dedicated pod/service boundary).
"""

from __future__ import annotations

import asyncio
import contextlib
import ctypes
import json
import logging
import os
import resource
import shutil
import signal
import stat
import sys
import tempfile
import traceback
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from . import scanned_pages
from . import uploads as _uploads
from .office_xml import CannotEdit
from .uploads import ExtractSummary, ParsedUpload
from .workbook_check import WorkbookReport

log = logging.getLogger("conclave.edge.doc_worker")

_SRC_ROOT = str(Path(__file__).resolve().parents[1])
_SAFE_ENV_KEYS = frozenset(
    {
        "PATH",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "TMPDIR",
        "HOME",
        "VIRTUAL_ENV",
        "TESSDATA_PREFIX",
        "CONCLAVE_READ_SCANS",
        "CONCLAVE_SCAN_MINUTES",
    }
)
_INTERACTIVE_CONCURRENCY = max(1, min(int(os.environ.get("CONCLAVE_DOC_WORKER_CONCURRENCY", "4")), 8))
_BACKGROUND_CONCURRENCY = max(1, min(int(os.environ.get("CONCLAVE_FILE_READER_CONCURRENCY", "2")), 4))
_INTERACTIVE_WAIT_TIMEOUT = float(os.environ.get("CONCLAVE_DOC_WORKER_WAIT_TIMEOUT", "15"))
_DEFAULT_TIMEOUT = float(os.environ.get("CONCLAVE_DOC_WORKER_TIMEOUT", "60"))
_MAX_FSIZE_BYTES = 256 * 1024 * 1024
_MAX_AS_BYTES = 1536 * 1024 * 1024
_MAX_STDOUT_BYTES = 64 * 1024 * 1024
_MAX_STDERR_BYTES = 256 * 1024
_MAX_OUTPUT_FILE_BYTES = 100 * 1024 * 1024

_sems_by_loop: dict[asyncio.AbstractEventLoop, tuple[asyncio.Semaphore, asyncio.Semaphore]] = {}


class DocWorkerError(RuntimeError):
    """Infrastructure/worker failure (timeout, OOM/SIGKILL, busy queue, pipe/output error) — never a corrupt user file."""


def _default_stream_timeout() -> float:
    """Default streaming reader deadline: generous margin above ``scanned_pages.FILE_SECONDS`` + non-OCR parsing."""
    env_override = os.environ.get("CONCLAVE_DOC_WORKER_STREAM_TIMEOUT")
    if env_override:
        return max(1.0, float(env_override))
    return float(max(scanned_pages.FILE_SECONDS + 900, 3000))


def _loop_sem(*, background: bool = False) -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    pair = _sems_by_loop.get(loop)
    if pair is None:
        pair = (asyncio.Semaphore(_INTERACTIVE_CONCURRENCY), asyncio.Semaphore(_BACKGROUND_CONCURRENCY))
        _sems_by_loop[loop] = pair
    return pair[1] if background else pair[0]


def disable_process_dumpable() -> None:
    """Set Linux ``PR_SET_DUMPABLE=0`` so same-UID child processes cannot read ``/proc/<pid>/environ`` or ptrace."""
    if sys.platform.startswith("linux"):
        with contextlib.suppress(Exception):
            libc = ctypes.CDLL(None)
            libc.prctl(4, 0, 0, 0, 0)  # PR_SET_DUMPABLE = 0


def clean_worker_env() -> dict[str, str]:
    """Build a minimal environment stripped of all service tokens, AWS keys, DB URLs, and IdP secrets."""
    env: dict[str, str] = {}
    for k, v in os.environ.items():
        if k in _SAFE_ENV_KEYS:
            env[k] = v
    existing_pp = os.environ.get("PYTHONPATH", "")
    pp_parts = [_SRC_ROOT] + ([p for p in existing_pp.split(os.pathsep) if p and p != _SRC_ROOT])
    env["PYTHONPATH"] = os.pathsep.join(pp_parts)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["OMP_NUM_THREADS"] = "1"
    env["OPENBLAS_NUM_THREADS"] = "1"
    return env


def _harden_child(cpu_seconds: int, *, clamp_as: bool = True) -> None:
    """Apply non-dumpable flag and OS resource limits inside the untrusted document parser subprocess."""
    disable_process_dumpable()

    def _clamp(limit_id: int, val: int) -> None:
        with contextlib.suppress(ValueError, OSError):
            _, hard = resource.getrlimit(limit_id)
            if hard != resource.RLIM_INFINITY and val > hard:
                val = hard
            resource.setrlimit(limit_id, (val, val if hard == resource.RLIM_INFINITY else hard))

    _clamp(resource.RLIMIT_CPU, max(10, int(cpu_seconds)))
    _clamp(resource.RLIMIT_FSIZE, _MAX_FSIZE_BYTES)
    # macOS arm64 dyld maps >2 GiB virtual memory; OCR/onnxruntime also reserves wide virtual address space on Linux.
    if clamp_as and sys.platform != "darwin":
        _clamp(resource.RLIMIT_AS, _MAX_AS_BYTES)


def _kill_proc_group(proc: asyncio.subprocess.Process) -> None:
    with contextlib.suppress(ProcessLookupError, PermissionError, OSError):
        os.killpg(proc.pid, signal.SIGKILL)
    with contextlib.suppress(ProcessLookupError, OSError):
        proc.kill()


def _read_regular_file_bounded(path: str, max_bytes: int) -> bytes:
    """Open ``path`` with ``O_NOFOLLOW``, verify regular file and size cap, and read exact bytes (H3)."""
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise DocWorkerError("Document worker produced a non-regular output file.")
        if st.st_size > max_bytes:
            raise DocWorkerError("Document worker output exceeded size limit.")
        chunks: list[bytes] = []
        total = 0
        while True:
            part = os.read(fd, 65_536)
            if not part:
                break
            total += len(part)
            if total > max_bytes:
                raise DocWorkerError("Document worker output exceeded size limit.")
            chunks.append(part)
        return b"".join(chunks)
    finally:
        os.close(fd)


async def _read_stream_capped(stream: asyncio.StreamReader, cap: int, *, drain_excess: bool) -> tuple[bytes, bool]:
    """Read an async pipe up to ``cap`` bytes; either stop with overflow=True or drain remaining bytes without OOM."""
    buf = bytearray()
    overflow = False
    while True:
        chunk = await stream.read(65_536)
        if not chunk:
            break
        if not overflow:
            room = cap - len(buf)
            if len(chunk) <= room:
                buf.extend(chunk)
            else:
                if room > 0:
                    buf.extend(chunk[:room])
                overflow = True
                if not drain_excess:
                    break
    return bytes(buf), overflow


def _rethrow_worker_error(err_kind: str, msg: str) -> None:
    if err_kind == "CannotEdit":
        raise CannotEdit(msg)
    if err_kind == "ValueError":
        raise ValueError(msg)
    if err_kind == "OSError":
        raise OSError(msg)
    raise DocWorkerError(msg or "Document worker failed to process this file.")


async def _acquire_slot(sem: asyncio.Semaphore, *, wait_timeout: float | None) -> None:
    if wait_timeout is None:
        await sem.acquire()
        return
    try:
        await asyncio.wait_for(sem.acquire(), timeout=wait_timeout)
    except TimeoutError:
        raise DocWorkerError("Document processor is busy; please try again shortly.") from None


async def _run_worker(
    op: str,
    args: dict[str, Any],
    *,
    input_bytes: bytes | None = None,
    expect_output_bytes: bool = False,
    timeout: float = _DEFAULT_TIMEOUT,
    background: bool = False,
) -> tuple[dict[str, Any], bytes | None]:
    from conclave_edge_obs import start_span

    with start_span("edge.doc_worker", kind=op):
        return await _run_worker_inner(
            op,
            args,
            input_bytes=input_bytes,
            expect_output_bytes=expect_output_bytes,
            timeout=timeout,
            background=background,
        )


async def _run_worker_inner(
    op: str,
    args: dict[str, Any],
    *,
    input_bytes: bytes | None = None,
    expect_output_bytes: bool = False,
    timeout: float = _DEFAULT_TIMEOUT,
    background: bool = False,
) -> tuple[dict[str, Any], bytes | None]:
    tmp_dir: str | None = None
    try:
        req = dict(args)
        out_path: str | None = None
        if input_bytes is not None or expect_output_bytes:
            tmp_dir = tempfile.mkdtemp(prefix="conclave-docw-")
            os.chmod(tmp_dir, 0o700)
            if input_bytes is not None:
                in_path = os.path.join(tmp_dir, "in.bin")
                await asyncio.to_thread(Path(in_path).write_bytes, input_bytes)
                req["in_path"] = in_path
            if expect_output_bytes:
                out_path = os.path.join(tmp_dir, "out.bin")
                req["out_path"] = out_path

        req_payload = json.dumps({"op": op, "args": req, "cpu": int(timeout) + 5}, separators=(",", ":")).encode("utf-8")
        sem = _loop_sem(background=background)
        await _acquire_slot(sem, wait_timeout=None if background else _INTERACTIVE_WAIT_TIMEOUT)
        proc: asyncio.subprocess.Process | None = None
        try:
            proc = await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "edge_api.doc_worker",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env=clean_worker_env(),
                start_new_session=True,
            )
            assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None

            async def _feed() -> None:
                with contextlib.suppress(BrokenPipeError, ConnectionResetError):
                    proc.stdin.write(req_payload)
                    await proc.stdin.drain()
                proc.stdin.close()

            async def _run_io() -> tuple[bytes, bool, bytes]:
                feed_t = asyncio.create_task(_feed())
                out_t = asyncio.create_task(_read_stream_capped(proc.stdout, _MAX_STDOUT_BYTES, drain_excess=False))
                err_t = asyncio.create_task(_read_stream_capped(proc.stderr, _MAX_STDERR_BYTES, drain_excess=True))
                try:
                    await feed_t
                    stdout_b, out_over = await out_t
                    if out_over:
                        _kill_proc_group(proc)
                    stderr_b, _ = await err_t
                    await proc.wait()
                    return stdout_b, out_over, stderr_b
                finally:
                    for t in (feed_t, out_t, err_t):
                        if not t.done():
                            t.cancel()
                    await asyncio.gather(feed_t, out_t, err_t, return_exceptions=True)

            try:
                stdout, out_overflow, stderr = await asyncio.wait_for(_run_io(), timeout=timeout)
            except TimeoutError:
                _kill_proc_group(proc)
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(proc.wait(), timeout=5)
                raise DocWorkerError("Document worker timed out while processing this file.") from None
        finally:
            if proc is not None:
                _kill_proc_group(proc)
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(proc.wait(), timeout=2)
            sem.release()

        stderr_text = stderr.decode("utf-8", errors="replace").strip()
        if stderr_text:
            log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
        if out_overflow:
            raise DocWorkerError("Document worker output exceeded size limit.")
        if not stdout:
            raise DocWorkerError("Document worker failed to process this file.")
        try:
            resp = json.loads(stdout.decode("utf-8"))
        except ValueError as exc:
            raise DocWorkerError("Document worker returned an unreadable response.") from exc
        if not resp.get("ok"):
            _rethrow_worker_error(str(resp.get("err") or ""), str(resp.get("msg") or "document error"))
        out_bytes = (
            await asyncio.to_thread(_read_regular_file_bounded, out_path, _MAX_OUTPUT_FILE_BYTES)
            if (expect_output_bytes and out_path and os.path.lexists(out_path))
            else None
        )
        return resp["result"], out_bytes
    finally:
        if tmp_dir:
            shutil.rmtree(tmp_dir, ignore_errors=True)


# ---------------------------------------------------------------- Typed async client wrappers


async def validate_ooxml_header_isolated(path: Path, kind: str) -> None:
    await _run_worker("validate_ooxml_header", {"path": str(path), "kind": kind})


async def extract_sensitivity_labels_isolated(path: Path, kind: str) -> list[str]:
    res, _ = await _run_worker("extract_sensitivity_labels", {"path": str(path), "kind": kind})
    return [str(x) for x in (res.get("labels") or []) if isinstance(x, str) and x.strip()]


async def validate_ooxml_headers_batch_isolated(items: list[tuple[Path, str]]) -> dict[int, str]:
    """Validate many OOXML files in a single worker process; returns ``{index: error_msg}`` for invalid entries (M4)."""
    if not items:
        return {}
    res, _ = await _run_worker(
        "validate_ooxml_headers_batch",
        {"items": [[str(p), kind] for p, kind in items]},
    )
    return {int(k): str(v) for k, v in (res.get("errors") or {}).items()}


async def parse_upload_path_isolated(
    path: Path, filename: str, *, raw_sha256: str, max_sections: int
) -> tuple[ParsedUpload, bool]:
    res, _ = await _run_worker(
        "parse_upload_path",
        {
            "path": str(path),
            "filename": filename,
            "raw_sha256": raw_sha256,
            "max_sections": int(max_sections),
            "max_csv_rows": int(_uploads.MAX_CSV_ROWS),
        },
    )
    p = res["parsed"]
    parsed = ParsedUpload(
        name=str(p["name"]),
        kind=str(p["kind"]),
        page_count=p["page_count"],
        meta=dict(p["meta"]),
        chunks=list(p["chunks"]),
        notice=str(p.get("notice") or ""),
    )
    return parsed, bool(res["overflowed"])


async def analyze_workbook_isolated(data: bytes) -> WorkbookReport:
    res, _ = await _run_worker("analyze_workbook", {}, input_bytes=data)
    return WorkbookReport(
        findings=list(res["findings"]),
        formulas=int(res["formulas"]),
        sheets=int(res["sheets"]),
        truncated=bool(res["truncated"]),
    )


async def index_slide_pack_isolated(path: Path, filename: str) -> dict[str, Any]:
    """Validate and index a corporate `.pptx`/`.potx` slide pack inside the isolated worker subprocess."""
    res, _ = await _run_worker(
        "index_slide_pack",
        {"path": str(path), "filename": filename},
        timeout=30.0,
    )
    return dict(res["catalog"])


async def validate_slide_pack_logo_isolated(path: Path) -> None:
    """Validate an uploaded slide pack logo via Pillow inside the isolated worker subprocess (H4)."""
    await _run_worker(
        "validate_slide_pack_logo",
        {"path": str(path)},
        timeout=15.0,
    )


async def review_list_blocks_isolated(
    mode: str, data: bytes, near: list[tuple[str, str]] | None = None
) -> tuple[list[dict[str, Any]], bool]:
    res, _ = await _run_worker(
        "review_list_blocks",
        {"mode": mode, "near": [list(pair) for pair in (near or [])]},
        input_bytes=data,
    )
    return list(res["blocks"]), bool(res["partial"])


async def docx_read_changes_isolated(data: bytes) -> tuple[list[dict[str, Any]], int]:
    res, _ = await _run_worker("docx_read_changes", {}, input_bytes=data)
    return list(res["changes"]), int(res["unsupported"])


async def docx_settle_changes_isolated(
    data: bytes, *, decisions: dict[str, str], all_choice: str | None, remove_comments: bool
) -> tuple[bytes, dict[str, int]]:
    res, out_bytes = await _run_worker(
        "docx_settle_changes",
        {"decisions": decisions, "all_choice": all_choice, "remove_comments": bool(remove_comments)},
        input_bytes=data,
        expect_output_bytes=True,
    )
    if out_bytes is None:
        raise DocWorkerError("Document worker produced no output file.")
    return out_bytes, dict(res["counts"])


async def review_apply_edits_isolated(
    mode: str,
    data: bytes,
    edits: list[dict[str, Any]],
    comments: list[dict[str, Any]],
    *,
    asked_by: str = "Someone",
    background: bool = True,
) -> tuple[bytes, list[dict[str, Any]]]:
    res, out_bytes = await _run_worker(
        "review_apply_edits",
        {"mode": mode, "edits": edits, "comments": comments, "asked_by": asked_by},
        input_bytes=data,
        expect_output_bytes=True,
        background=background,
    )
    if out_bytes is None:
        raise DocWorkerError("Document worker produced no output file.")
    return out_bytes, list(res["outcomes"])


async def extract_file_streaming_isolated(
    path: Path,
    filename: str,
    *,
    kind: str | None = None,
    on_batch: Callable[[int, list[dict[str, Any]], int, list[dict[str, Any]]], Awaitable[None]] | None = None,
    batch_size: int = 50,
    max_sections: int = 50_000,
    leave_scans: bool = False,
    timeout: float | None = None,
) -> ExtractSummary:
    """Run ``extract_file_streaming`` inside an isolated subprocess, delivering JSONL batches asynchronously.

    Time spent inside ``on_batch`` (posting batches to core) is NOT charged to the worker deadline, and any error
    raised by ``on_batch`` (including ``TimeoutError``) propagates unchanged so transient core faults never delete files.
    """
    worker_budget = _default_stream_timeout() if timeout is None else float(timeout)
    cpu_budget = max(int(worker_budget) * 2, 120)
    req_payload = json.dumps(
        {
            "op": "extract_file_streaming",
            "cpu": cpu_budget,
            "clamp_as": False,
            "args": {
                "path": str(path),
                "filename": filename,
                "kind": kind,
                "batch_size": int(batch_size),
                "max_sections": int(max_sections),
                "leave_scans": bool(leave_scans),
                "max_csv_rows": int(_uploads.MAX_CSV_ROWS),
            },
        },
        separators=(",", ":"),
    ).encode("utf-8")

    sem = _loop_sem(background=True)
    await _acquire_slot(sem, wait_timeout=None)
    proc: asyncio.subprocess.Process | None = None
    stderr_task: asyncio.Task[tuple[bytes, bool]] | None = None
    try:
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "edge_api.doc_worker",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=clean_worker_env(),
            limit=32 * 1024 * 1024,
            start_new_session=True,
        )
        assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
        stderr_task = asyncio.create_task(_read_stream_capped(proc.stderr, _MAX_STDERR_BYTES, drain_excess=True))

        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            proc.stdin.write(req_payload)
            await proc.stdin.drain()
        proc.stdin.close()

        loop = asyncio.get_running_loop()
        remaining = worker_budget
        summary_dict: dict[str, Any] | None = None

        while True:
            if remaining <= 0:
                raise DocWorkerError("Document worker timed out while reading this file.")
            t0 = loop.time()
            try:
                line = await asyncio.wait_for(proc.stdout.readline(), timeout=remaining)
            except TimeoutError:
                raise DocWorkerError("Document worker timed out while reading this file.") from None
            except ValueError as exc:
                raise DocWorkerError("Document worker stream line exceeded limit.") from exc
            remaining -= loop.time() - t0
            if not line:
                break
            try:
                msg = json.loads(line.decode("utf-8"))
            except ValueError as exc:
                raise DocWorkerError("Document worker emitted unreadable stream data.") from exc
            ev_type = msg.get("type")
            if ev_type == "batch":
                # Run on_batch OUTSIDE the worker timeout window so core delays/timeouts never become DocWorkerError/ValueError.
                if on_batch is not None:
                    await on_batch(
                        int(msg["from_ord"]),
                        list(msg["sections"]),
                        int(msg["pages_read"]),
                        list(msg["layouts"]),
                    )
            elif ev_type == "done":
                summary_dict = dict(msg["summary"])
                break
            elif ev_type == "error":
                _rethrow_worker_error(str(msg.get("err") or ""), str(msg.get("msg") or "file read error"))

        try:
            await asyncio.wait_for(proc.wait(), timeout=max(1.0, min(remaining, 10.0)))
        except TimeoutError:
            raise DocWorkerError("Document worker did not exit cleanly.") from None

        stderr_bytes, _ = await stderr_task
        stderr_text = stderr_bytes.decode("utf-8", errors="replace").strip()
        if stderr_text:
            log.warning("doc_worker(extract_file_streaming) stderr: %s", stderr_text[-1000:])
        if summary_dict is None:
            raise DocWorkerError("Document worker stopped before finishing this file.")
        return ExtractSummary(
            name=str(summary_dict["name"]),
            kind=str(summary_dict["kind"]),
            page_count=summary_dict["page_count"],
            meta=dict(summary_dict["meta"]),
            notice=str(summary_dict.get("notice") or ""),
            sections=int(summary_dict["sections"]),
            pages_read=int(summary_dict["pages_read"]),
        )
    finally:
        if proc is not None:
            _kill_proc_group(proc)
            with contextlib.suppress(Exception):
                await asyncio.wait_for(proc.wait(), timeout=2)
        if stderr_task is not None and not stderr_task.done():
            stderr_task.cancel()
            with contextlib.suppress(BaseException):
                await stderr_task
        sem.release()


# ---------------------------------------------------------------- Subprocess entry point


def _classify_exc(exc: BaseException) -> tuple[str, str]:
    if isinstance(exc, CannotEdit):
        return "CannotEdit", str(exc)
    if isinstance(exc, ValueError):
        return "ValueError", str(exc)
    if isinstance(exc, OSError):
        return "OSError", str(exc)
    traceback.print_exc(file=sys.stderr)
    return "InternalError", type(exc).__name__


def _dispatch_worker_op(op: str, args: dict[str, Any]) -> dict[str, Any]:
    if op == "validate_ooxml_header":
        from .uploads import validate_ooxml_header

        validate_ooxml_header(Path(args["path"]), str(args["kind"]))
        return {"ok": True}

    if op == "extract_sensitivity_labels":
        from .uploads import extract_sensitivity_labels

        return {"labels": extract_sensitivity_labels(Path(args["path"]), str(args["kind"]))}

    if op == "validate_ooxml_headers_batch":
        from .uploads import validate_ooxml_header

        errors: dict[str, str] = {}
        for idx, pair in enumerate(args.get("items") or []):
            try:
                validate_ooxml_header(Path(pair[0]), str(pair[1]))
            except ValueError as exc:
                errors[str(idx)] = str(exc)
        return {"errors": errors}

    if op == "parse_upload_path":
        from . import uploads

        if args.get("max_csv_rows"):
            uploads.MAX_CSV_ROWS = int(args["max_csv_rows"])
        parsed, overflowed = uploads.parse_upload_path(
            Path(args["path"]),
            str(args["filename"]),
            raw_sha256=str(args["raw_sha256"]),
            max_sections=int(args["max_sections"]),
        )
        return {
            "parsed": {
                "name": parsed.name,
                "kind": parsed.kind,
                "page_count": parsed.page_count,
                "meta": parsed.meta,
                "chunks": parsed.chunks,
                "notice": parsed.notice,
            },
            "overflowed": overflowed,
        }

    if op == "analyze_workbook":
        from .workbook_check import analyze_workbook

        rep = analyze_workbook(Path(args["in_path"]).read_bytes())
        return {"findings": rep.findings, "formulas": rep.formulas, "sheets": rep.sheets, "truncated": rep.truncated}

    if op == "review_list_blocks":
        data = Path(args["in_path"]).read_bytes()
        mode = str(args["mode"])
        if mode == "docx":
            from . import docx_review

            return {"blocks": docx_review.list_blocks(data), "partial": False}
        if mode == "xlsx":
            from . import xlsx_review

            near = [(str(a), str(b)) for a, b in (args.get("near") or [])]
            blocks, partial = xlsx_review.list_blocks(data, near)
            return {"blocks": blocks, "partial": partial}
        if mode == "pptx":
            from . import pptx_review

            return {"blocks": pptx_review.list_blocks(data), "partial": False}
        return {"blocks": [], "partial": False}

    if op == "docx_read_changes":
        from . import docx_review

        changes, unsupported = docx_review.read_changes(Path(args["in_path"]).read_bytes())
        return {"changes": changes, "unsupported": unsupported}

    if op == "docx_settle_changes":
        from . import docx_review

        all_choice = args.get("all_choice")
        decisions: dict[str, str] = dict(args.get("decisions") or {})

        def decide(cid: str) -> bool | None:
            if all_choice is not None:
                return all_choice == "accept"
            choice = decisions.get(cid)
            return None if choice is None else choice == "accept"

        new_bytes, counts = docx_review.settle_changes(
            Path(args["in_path"]).read_bytes(),
            accept=decide,
            remove_comments=bool(args.get("remove_comments")),
        )
        Path(args["out_path"]).write_bytes(new_bytes)
        return {"counts": counts}

    if op == "index_slide_pack":
        from . import pptx_catalog

        cat = pptx_catalog.index_slide_pack_path(Path(args["path"]), str(args.get("filename") or "pack.potx"))
        return {"catalog": cat}

    if op == "validate_slide_pack_logo":
        from . import pptx_catalog

        pptx_catalog.validate_logo_path(Path(args["path"]))
        return {"ok": True}

    if op == "review_apply_edits":
        data = Path(args["in_path"]).read_bytes()
        mode = str(args["mode"])
        edits = list(args.get("edits") or [])
        comments = list(args.get("comments") or [])
        if mode == "docx":
            from . import docx_review

            new_bytes, outcomes = docx_review.apply_edits(
                data, edits, comments, asked_by=str(args.get("asked_by") or "Someone")
            )
        elif mode == "xlsx":
            from . import xlsx_review

            new_bytes, outcomes = xlsx_review.apply_edits(data, edits, comments)
        elif mode == "pptx":
            from . import pptx_review

            new_bytes, outcomes = pptx_review.apply_edits(data, edits, comments)
        else:
            raise CannotEdit(f"unsupported Office review mode: {mode}")
        Path(args["out_path"]).write_bytes(new_bytes)
        return {"outcomes": outcomes}

    raise ValueError(f"unknown document worker op: {op}")


def _main() -> int:
    raw = sys.stdin.buffer.read()
    if not raw:
        return 2
    req = json.loads(raw.decode("utf-8"))
    op = str(req["op"])
    args = dict(req.get("args") or {})
    _harden_child(int(req.get("cpu") or 60), clamp_as=bool(req.get("clamp_as", True)))

    if op == "extract_file_streaming":
        from . import uploads

        if args.get("max_csv_rows"):
            uploads.MAX_CSV_ROWS = int(args["max_csv_rows"])

        def _emit(obj: dict[str, Any]) -> None:
            sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
            sys.stdout.flush()

        def _on_batch(from_ord: int, sections: list[dict[str, Any]], pages_read: int, layouts: list[dict[str, Any]]) -> None:
            _emit({"type": "batch", "from_ord": from_ord, "sections": sections, "pages_read": pages_read, "layouts": layouts})

        try:
            summary = uploads.extract_file_streaming(
                Path(args["path"]),
                str(args["filename"]),
                kind=args.get("kind"),
                on_batch=_on_batch,
                batch_size=int(args["batch_size"]),
                max_sections=int(args["max_sections"]),
                leave_scans=bool(args["leave_scans"]),
            )
            _emit(
                {
                    "type": "done",
                    "summary": {
                        "name": summary.name,
                        "kind": summary.kind,
                        "page_count": summary.page_count,
                        "meta": summary.meta,
                        "notice": summary.notice,
                        "sections": summary.sections,
                        "pages_read": summary.pages_read,
                    },
                }
            )
            return 0
        except Exception as exc:  # noqa: BLE001
            err_kind, msg = _classify_exc(exc)
            _emit({"type": "error", "err": err_kind, "msg": msg})
            return 0

    try:
        res = _dispatch_worker_op(op, args)
        sys.stdout.write(json.dumps({"ok": True, "result": res}, separators=(",", ":")))
        sys.stdout.flush()
        return 0
    except Exception as exc:  # noqa: BLE001
        err_kind, msg = _classify_exc(exc)
        sys.stdout.write(json.dumps({"ok": False, "err": err_kind, "msg": msg}, separators=(",", ":")))
        sys.stdout.flush()
        return 0


if __name__ == "__main__":
    raise SystemExit(_main())
