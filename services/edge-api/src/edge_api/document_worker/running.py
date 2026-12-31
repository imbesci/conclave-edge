from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

from edge_api.document_worker.environment import (
    _DEFAULT_TIMEOUT,
    _INTERACTIVE_WAIT_TIMEOUT,
    _MAX_OUTPUT_FILE_BYTES,
    _MAX_STDERR_BYTES,
    _MAX_STDOUT_BYTES,
)
from edge_api.document_worker.frames import DocWorkerError, _FrameOverflowError, _WorkerDeadBeforeSendError
from edge_api.document_worker.pool import _pool_for_loop
from edge_api.document_worker.process_control import (
    _acquire_slot,
    _env_fingerprint,
    _kill_proc_group,
    _loop_sem,
    _pool_enabled,
    _read_regular_file_bounded,
    _read_stream_capped,
    _rethrow_worker_error,
    clean_worker_env,
)

log = logging.getLogger("conclave.edge.doc_worker")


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


async def _run_worker_oneshot(
    op: str,
    req_payload: bytes,
    *,
    timeout: float,
) -> tuple[bytes, bool, bytes]:
    proc: asyncio.subprocess.Process | None = None
    try:
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-m",
            "edge_api.document_worker.worker_process",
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
            out_t = asyncio.create_task(
                _read_stream_capped(proc.stdout, _MAX_STDOUT_BYTES, drain_excess=False)
            )
            err_t = asyncio.create_task(
                _read_stream_capped(proc.stderr, _MAX_STDERR_BYTES, drain_excess=True)
            )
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
            return await asyncio.wait_for(_run_io(), timeout=timeout)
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


async def _run_worker_pooled(
    op: str,
    req_payload: bytes,
    *,
    timeout: float,
) -> tuple[dict[str, Any], str]:
    env = clean_worker_env()
    env_hash = _env_fingerprint(env)
    pool = _pool_for_loop()

    for attempt in range(2):
        try:
            worker, from_pool = await pool.acquire(env, env_hash)
        except DocWorkerError:
            raise
        except Exception as exc:
            raise DocWorkerError("Document worker failed to start.") from exc
        try:
            raw_resp = await worker.call(req_payload, timeout=timeout)
        except _WorkerDeadBeforeSendError as exc:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
            if from_pool and attempt == 0:
                continue
            raise DocWorkerError("Document worker failed to process this file.") from exc
        except TimeoutError:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
            raise DocWorkerError("Document worker timed out while processing this file.") from None
        except _FrameOverflowError:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
            raise DocWorkerError("Document worker output exceeded size limit.") from None
        except (BrokenPipeError, ConnectionResetError, asyncio.IncompleteReadError, OSError) as exc:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
            raise DocWorkerError("Document worker failed to process this file.") from exc
        except BaseException:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            raise

        try:
            resp = json.loads(raw_resp.decode("utf-8"))
        except Exception as exc:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            raise DocWorkerError("Document worker returned an unreadable response.") from exc
        except BaseException:
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            raise
        if not isinstance(resp, dict):
            await pool.release(worker, healthy=False, env_hash=env_hash, op=op)
            raise DocWorkerError("Document worker returned an unreadable response.")
        await pool.release(worker, healthy=True, env_hash=env_hash, op=op)
        return resp, ""

    raise DocWorkerError("Document worker failed to process this file.")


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

        req_payload = json.dumps(
            {"op": op, "args": req, "cpu": int(timeout) + 5}, separators=(",", ":")
        ).encode("utf-8")
        sem = _loop_sem(background=background)
        await _acquire_slot(sem, wait_timeout=None if background else _INTERACTIVE_WAIT_TIMEOUT)
        try:
            if _pool_enabled():
                resp, stderr_text = await _run_worker_pooled(op, req_payload, timeout=timeout)
            else:
                stdout, out_overflow, stderr = await _run_worker_oneshot(op, req_payload, timeout=timeout)
                stderr_text = stderr.decode("utf-8", errors="replace").strip()
                if stderr_text:
                    log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
                    stderr_text = ""
                if out_overflow:
                    raise DocWorkerError("Document worker output exceeded size limit.")
                if not stdout:
                    raise DocWorkerError("Document worker failed to process this file.")
                try:
                    resp = json.loads(stdout.decode("utf-8"))
                except Exception as exc:
                    raise DocWorkerError("Document worker returned an unreadable response.") from exc
                if not isinstance(resp, dict):
                    raise DocWorkerError("Document worker returned an unreadable response.")
        finally:
            sem.release()

        if stderr_text:
            log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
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
