from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import TYPE_CHECKING, Any

from edge_api.document_worker.environment import _MAX_STDERR_BYTES
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.process_control import (
    _acquire_slot,
    _default_stream_timeout,
    _kill_proc_group,
    _loop_sem,
    _read_stream_capped,
    _rethrow_worker_error,
    clean_worker_env,
)

if TYPE_CHECKING:
    from edge_api.uploads.models import ExtractSummary
log = logging.getLogger("conclave.edge.doc_worker")


async def _run_extraction(
    on_batch: Callable[[int, list[dict[str, Any]], int, list[dict[str, Any]]], Awaitable[None]] | None,
    worker_budget,
    req_payload,
    sem,
    proc: asyncio.subprocess.Process | None,
    stderr_task: asyncio.Task[tuple[bytes, bool]] | None,
) -> ExtractSummary:
    from edge_api.uploads.models import ExtractSummary

    try:
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "edge_api.document_worker.worker_process",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=clean_worker_env(),
            limit=32 * 1024 * 1024,
            start_new_session=True,
        )
        assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
        stderr_task = asyncio.create_task(
            _read_stream_capped(proc.stderr, _MAX_STDERR_BYTES, drain_excess=True)
        )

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
    from edge_api.uploads import csv_text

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
                "max_csv_rows": int(csv_text.MAX_CSV_ROWS),
            },
        },
        separators=(",", ":"),
    ).encode("utf-8")

    sem = _loop_sem(background=True)
    await _acquire_slot(sem, wait_timeout=None)
    proc: asyncio.subprocess.Process | None = None
    stderr_task: asyncio.Task[tuple[bytes, bool]] | None = None
    return await _run_extraction(on_batch, worker_budget, req_payload, sem, proc, stderr_task)
