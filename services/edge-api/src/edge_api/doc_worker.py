"""Env-stripped, non-dumpable, resource-capped subprocess worker for untrusted Office/PDF parsing and editing.

Running ``openpyxl``, ``lxml``, ``pypdf``, and Office XML mutators inside disposable single-use child processes whose
environment is stripped of secrets (with ``PR_SET_DUMPABLE=0`` on both parent and child, bounded pipe/file reads,
``O_NOFOLLOW`` output reads, isolated per-job temp dirs, and OS CPU/FSIZE/AS limits) keeps parser crashes, memory
spikes, and env/proc-environ reads out of the web process. Note: the child currently shares the container UID and
filesystem with ``edge-api`` (so file-mounted secrets such as ``/var/run/secrets/conclave/token`` remain reachable by a
compromised parser until deployed under a separate UID or dedicated pod/service boundary).

A bounded pool of pre-warmed single-use isolated worker processes eliminates ~140ms Python cold-start per document
operation: every pre-warmed child serves **exactly one job** and exits immediately after writing its response while the
pool spawns a fresh replacement process in the background up to the pool size, preventing any cross-tenant state reuse,
cumulative ``RLIMIT_CPU`` exhaustion, cross-job stderr bleed, or peak-memory retention.
Set ``CONCLAVE_DOC_WORKER_POOL=0`` to disable pre-warming and spawn on demand for every call.
"""

from __future__ import annotations

import asyncio
import atexit
import contextlib
import ctypes
import hashlib
import json
import logging
import os
import resource
import shutil
import signal
import stat
import struct
import sys
import tempfile
import threading
import traceback
import weakref
from collections import deque
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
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
_POOL_MAX_IDLE = max(1, min(_INTERACTIVE_CONCURRENCY, 4))
_POOL_READY_TIMEOUT = 15.0
_MAX_FSIZE_BYTES = 256 * 1024 * 1024
_MAX_AS_BYTES = 1536 * 1024 * 1024
_MAX_STDOUT_BYTES = 64 * 1024 * 1024
_MAX_STDERR_BYTES = 256 * 1024
_MAX_OUTPUT_FILE_BYTES = 100 * 1024 * 1024

_sems_by_loop: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, tuple[asyncio.Semaphore, asyncio.Semaphore]] = (
    weakref.WeakKeyDictionary()
)
_pools_by_loop: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, _DocWorkerPool] = weakref.WeakKeyDictionary()

_LIVE_POOL_PIDS: set[int] = set()
_LIVE_POOL_PIDS_LOCK = threading.Lock()


class DocWorkerError(RuntimeError):
    """Infrastructure/worker failure (timeout, OOM/SIGKILL, busy queue, pipe/output error) — never a corrupt user file."""


def _kill_pid_group(pid: int) -> None:
    with contextlib.suppress(ProcessLookupError, PermissionError, OSError):
        os.killpg(pid, signal.SIGKILL)
    with contextlib.suppress(ProcessLookupError, PermissionError, OSError):
        os.kill(pid, signal.SIGKILL)


def _atexit_cleanup_pool() -> None:
    with _LIVE_POOL_PIDS_LOCK:
        pids = list(_LIVE_POOL_PIDS)
        _LIVE_POOL_PIDS.clear()
    for pid in pids:
        _kill_pid_group(pid)


atexit.register(_atexit_cleanup_pool)


def _default_stream_timeout() -> float:
    """Default streaming reader deadline: generous margin above ``scanned_pages.FILE_SECONDS`` + non-OCR parsing."""
    env_override = os.environ.get("CONCLAVE_DOC_WORKER_STREAM_TIMEOUT")
    if env_override:
        return max(1.0, float(env_override))
    from . import scanned_pages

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


def _env_fingerprint(env: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(env, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:16]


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
    if proc.returncode is not None:
        return
    with contextlib.suppress(ProcessLookupError, PermissionError, OSError):
        os.killpg(proc.pid, signal.SIGKILL)
    if proc.returncode is None:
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
        from .office_xml import CannotEdit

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


# ---------------------------------------------------------------- Single-use pre-warmed worker pool


def _pool_enabled() -> bool:
    return os.environ.get("CONCLAVE_DOC_WORKER_POOL", "1") != "0"


class _FrameOverflowError(DocWorkerError):
    pass


class _WorkerDeadBeforeSendError(DocWorkerError):
    """Raised only when a pre-warmed worker exited or closed stdin BEFORE receiving a job request."""


class _PooledWorker:
    """Single-use pre-warmed isolated child process: serves exactly one length-prefixed JSON RPC job and exits."""

    def __init__(self, proc: asyncio.subprocess.Process, env_hash: str) -> None:
        self.proc = proc
        self.env_hash = env_hash
        self.used = False
        self.closed = False
        self._stderr_chunks: deque[bytes] = deque(maxlen=16)
        self._stderr_task: asyncio.Task[None] | None = None

    @classmethod
    async def spawn(cls, env: dict[str, str], env_hash: str) -> _PooledWorker:
        try:
            proc = await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "edge_api.doc_worker",
                "--pool",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                env=env,
                start_new_session=True,
            )
        except OSError as exc:
            raise DocWorkerError("Document worker failed to start.") from exc
        with _LIVE_POOL_PIDS_LOCK:
            _LIVE_POOL_PIDS.add(proc.pid)
        worker = cls(proc, env_hash)
        worker._stderr_task = asyncio.create_task(worker._drain_stderr())
        try:
            ready_raw = await asyncio.wait_for(worker._read_frame(), timeout=_POOL_READY_TIMEOUT)
            ready_msg = json.loads(ready_raw.decode("utf-8"))
            if not isinstance(ready_msg, dict) or not ready_msg.get("ready"):
                raise DocWorkerError("Document worker failed startup handshake.")
        except asyncio.CancelledError:
            await worker.kill()
            raise
        except DocWorkerError:
            await worker.kill()
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker startup stderr: %s", stderr_text[-1000:])
            raise
        except TimeoutError as exc:
            await worker.kill()
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker startup stderr: %s", stderr_text[-1000:])
            raise DocWorkerError("Document worker timed out during startup.") from exc
        except Exception as exc:
            await worker.kill()
            stderr_text = worker.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker startup stderr: %s", stderr_text[-1000:])
            raise DocWorkerError("Document worker failed startup handshake.") from exc
        return worker

    async def _drain_stderr(self) -> None:
        assert self.proc.stderr is not None
        try:
            while True:
                chunk = await self.proc.stderr.read(4096)
                if not chunk:
                    break
                self._stderr_chunks.append(chunk)
        except (asyncio.CancelledError, OSError):
            return

    def pop_stderr_text(self) -> str:
        if not self._stderr_chunks:
            return ""
        text = b"".join(self._stderr_chunks).decode("utf-8", errors="replace").strip()
        self._stderr_chunks.clear()
        return text

    def is_alive(self, env_hash: str) -> bool:
        return (
            not self.closed
            and not self.used
            and self.proc.returncode is None
            and self.env_hash == env_hash
            and self.proc.stdin is not None
            and not self.proc.stdin.is_closing()
            and (self.proc.stdout is None or not self.proc.stdout.at_eof())
        )

    async def _read_frame(self) -> bytes:
        assert self.proc.stdout is not None
        hdr = await self.proc.stdout.readexactly(4)
        (length,) = struct.unpack(">I", hdr)
        if length <= 0 or length > _MAX_STDOUT_BYTES:
            raise _FrameOverflowError("Document worker output exceeded size limit.")
        return await self.proc.stdout.readexactly(length)

    async def call(self, payload: bytes, timeout: float) -> bytes:
        if self.used:
            raise DocWorkerError("Single-use document worker cannot serve more than one job.")
        self.used = True
        if (
            self.proc.returncode is not None
            or self.proc.stdin is None
            or self.proc.stdin.is_closing()
            or (self.proc.stdout is not None and self.proc.stdout.at_eof())
        ):
            raise _WorkerDeadBeforeSendError("Pre-warmed document worker exited before receiving job.")

        frame = struct.pack(">I", len(payload)) + payload
        try:
            self.proc.stdin.write(frame)
            await asyncio.wait_for(self.proc.stdin.drain(), timeout=min(timeout, 5.0))
        except (BrokenPipeError, ConnectionResetError, OSError) as exc:
            raise _WorkerDeadBeforeSendError("Pre-warmed document worker pipe closed before receiving job.") from exc

        try:
            return await asyncio.wait_for(self._read_frame(), timeout=timeout)
        except asyncio.IncompleteReadError:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self.proc.wait(), timeout=1.0)
            if self.proc.returncode == 3:
                raise _FrameOverflowError("Document worker output exceeded size limit.") from None
            raise

    async def retire(self) -> None:
        if self.closed:
            return
        self.closed = True
        if self.proc.stdin is not None and not self.proc.stdin.is_closing():
            with contextlib.suppress(OSError):
                self.proc.stdin.close()
        try:
            if self.proc.returncode is None:
                await asyncio.wait_for(self.proc.wait(), timeout=1.0)
        except (TimeoutError, OSError):
            _kill_proc_group(self.proc)
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self.proc.wait(), timeout=2.0)
        except asyncio.CancelledError:
            if self.proc.returncode is None:
                _kill_proc_group(self.proc)
            raise
        finally:
            await self._finish_cleanup()

    async def kill(self) -> None:
        self.closed = True
        _kill_proc_group(self.proc)
        try:
            if self.proc.returncode is None:
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(self.proc.wait(), timeout=2.0)
        finally:
            await self._finish_cleanup()

    async def _finish_cleanup(self) -> None:
        with _LIVE_POOL_PIDS_LOCK:
            _LIVE_POOL_PIDS.discard(self.proc.pid)
        if self._stderr_task is not None and not self._stderr_task.done():
            try:
                await asyncio.wait_for(asyncio.shield(self._stderr_task), timeout=0.2)
            except TimeoutError:
                self._stderr_task.cancel()
                with contextlib.suppress(BaseException):
                    await self._stderr_task
            except asyncio.CancelledError:
                self._stderr_task.cancel()
                with contextlib.suppress(BaseException):
                    await self._stderr_task
                raise


class _DocWorkerPool:
    """Event-loop-local pool of single-use pre-warmed isolated document worker subprocesses."""

    def __init__(self) -> None:
        self.idle: deque[_PooledWorker] = deque()
        self.active: set[_PooledWorker] = set()
        self.retiring: set[_PooledWorker] = set()
        self._replenish_tasks: set[asyncio.Task[None]] = set()
        self._retire_tasks: set[asyncio.Task[None]] = set()
        self._target_warm = 1
        self._closed = False
        self._spawn_count = 0
        self._warm_hit_count = 0

    def _schedule_replenish(self, env: dict[str, str], env_hash: str) -> None:
        if self._closed or not _pool_enabled():
            return
        target = max(0, min(self._target_warm, _POOL_MAX_IDLE))
        ready_or_pending = sum(1 for w in self.idle if w.is_alive(env_hash)) + len(self._replenish_tasks)
        while ready_or_pending < target:
            task = asyncio.create_task(self._replenish_one(env, env_hash))
            self._replenish_tasks.add(task)
            task.add_done_callback(self._replenish_tasks.discard)
            ready_or_pending += 1

    async def _replenish_one(self, env: dict[str, str], env_hash: str) -> None:
        try:
            w = await _PooledWorker.spawn(env, env_hash)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.debug("doc_worker background replenish skipped: %s", exc)
            return
        if self._closed or not _pool_enabled() or len(self.idle) >= _POOL_MAX_IDLE:
            await w.kill()
            return
        self._spawn_count += 1
        self.idle.append(w)

    async def acquire(self, env: dict[str, str], env_hash: str) -> tuple[_PooledWorker, bool]:
        while self.idle:
            w = self.idle.popleft()
            if w.is_alive(env_hash):
                self.active.add(w)
                self._warm_hit_count += 1
                self._schedule_replenish(env, env_hash)
                return w, True
            await w.kill()
        w = await _PooledWorker.spawn(env, env_hash)
        self._spawn_count += 1
        self.active.add(w)
        self._schedule_replenish(env, env_hash)
        return w, False

    async def _retire_one(self, w: _PooledWorker, op: str) -> None:
        try:
            await w.retire()
            stderr_text = w.pop_stderr_text()
            if stderr_text:
                log.warning("doc_worker(%s) stderr: %s", op, stderr_text[-1000:])
        except asyncio.CancelledError:
            await w.kill()
            raise
        except Exception:  # noqa: BLE001
            with contextlib.suppress(Exception):
                await w.kill()
        finally:
            self.retiring.discard(w)

    async def release(self, w: _PooledWorker, *, healthy: bool, env_hash: str, op: str = "") -> None:
        self.active.discard(w)
        # Single-use: NEVER return a worker that handled a job to `self.idle`.
        if healthy:
            # Close stdin synchronously so the child starts exiting right away, then reap
            # in the background so we don't hold the concurrency slot during Python teardown.
            if w.proc.stdin is not None and not w.proc.stdin.is_closing():
                with contextlib.suppress(OSError):
                    w.proc.stdin.close()
            if self._closed:
                await w.kill()
            else:
                self.retiring.add(w)
                task = asyncio.create_task(self._retire_one(w, op))
                self._retire_tasks.add(task)
                task.add_done_callback(self._retire_tasks.discard)
        else:
            await w.kill()
        self._schedule_replenish(clean_worker_env(), env_hash)

    async def warm(self, count: int = 1) -> None:
        if self._closed or not _pool_enabled():
            return
        env = clean_worker_env()
        env_hash = _env_fingerprint(env)
        target = max(0, min(count, _POOL_MAX_IDLE))
        self._target_warm = max(self._target_warm, target)
        # Discard any stale idle workers whose environment changed.
        kept: deque[_PooledWorker] = deque()
        while self.idle:
            w = self.idle.popleft()
            if w.is_alive(env_hash):
                kept.append(w)
            else:
                await w.kill()
        self.idle = kept
        if self._replenish_tasks:
            await asyncio.gather(*list(self._replenish_tasks), return_exceptions=True)
        while len(self.idle) < target and not self._closed:
            try:
                w = await _PooledWorker.spawn(env, env_hash)
                self._spawn_count += 1
                self.idle.append(w)
            except Exception as exc:  # noqa: BLE001
                log.debug("doc_worker pre-warm skipped: %s", exc)
                break

    async def shutdown(self) -> None:
        self._closed = True
        pending = list(self._replenish_tasks)
        self._replenish_tasks.clear()
        for t in pending:
            t.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
        retiring_tasks = list(self._retire_tasks)
        self._retire_tasks.clear()
        for t in retiring_tasks:
            t.cancel()
        if retiring_tasks:
            await asyncio.gather(*retiring_tasks, return_exceptions=True)
        workers = [*self.idle, *self.active, *self.retiring]
        self.idle.clear()
        self.active.clear()
        self.retiring.clear()
        if workers:
            await asyncio.gather(*(w.kill() for w in workers), return_exceptions=True)


def _pool_for_loop() -> _DocWorkerPool:
    loop = asyncio.get_running_loop()
    pool = _pools_by_loop.get(loop)
    if pool is None:
        pool = _DocWorkerPool()
        _pools_by_loop[loop] = pool
    return pool


async def warm_doc_worker_pool(count: int = 1) -> None:
    """Pre-warm ``count`` isolated document worker processes on the current event loop."""
    if not _pool_enabled():
        return
    await _pool_for_loop().warm(count)


async def shutdown_doc_worker_pool() -> None:
    """Terminate all pooled document worker processes for the current event loop."""
    loop = asyncio.get_running_loop()
    pool = _pools_by_loop.pop(loop, None)
    if pool is not None:
        await pool.shutdown()


# ---------------------------------------------------------------- Worker dispatch (pooled + one-shot fallback)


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
            # Only retry once if a pre-warmed idle worker died BEFORE receiving the job request.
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
            # Request was already delivered to the worker — NEVER retry so crashing inputs aren't parsed twice.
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
        # Single-use worker exits right after writing its response; retire and drain stderr asynchronously
        # so the caller and concurrency slot are not blocked on interpreter shutdown.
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

        req_payload = json.dumps({"op": op, "args": req, "cpu": int(timeout) + 5}, separators=(",", ":")).encode("utf-8")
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


# ---------------------------------------------------------------- Typed async client wrappers


async def validate_ooxml_header_isolated(path: Path | None, kind: str, *, data: bytes | None = None) -> None:
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    await _run_worker("validate_ooxml_header", args, input_bytes=data)


async def extract_sensitivity_labels_isolated(path: Path | None, kind: str, *, data: bytes | None = None) -> list[str]:
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("extract_sensitivity_labels", args, input_bytes=data)
    return [str(x) for x in (res.get("labels") or []) if isinstance(x, str) and x.strip()]


async def validate_ooxml_header_and_labels_isolated(
    path: Path | None, kind: str, *, data: bytes | None = None
) -> list[str]:
    """Validate an OOXML header and extract Purview sensitivity labels in a single worker round-trip."""
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("validate_ooxml_header_and_labels", args, input_bytes=data)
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
    path: Path | None,
    filename: str,
    *,
    raw_sha256: str,
    max_sections: int,
    data: bytes | None = None,
) -> tuple[ParsedUpload, bool]:
    from . import uploads as _uploads
    from .uploads import ParsedUpload

    args: dict[str, Any] = {
        "filename": filename,
        "raw_sha256": raw_sha256,
        "max_sections": int(max_sections),
        "max_csv_rows": int(_uploads.MAX_CSV_ROWS),
    }
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("parse_upload_path", args, input_bytes=data)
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
    from .workbook_check import WorkbookReport

    res, _ = await _run_worker("analyze_workbook", {}, input_bytes=data)
    return WorkbookReport(
        findings=list(res["findings"]),
        formulas=int(res["formulas"]),
        sheets=int(res["sheets"]),
        truncated=bool(res["truncated"]),
    )


async def index_slide_pack_isolated(path: Path | None, filename: str, *, data: bytes | None = None) -> dict[str, Any]:
    """Validate and index a corporate `.pptx`/`.potx` slide pack inside the isolated worker subprocess."""
    args: dict[str, Any] = {"filename": filename}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker(
        "index_slide_pack",
        args,
        input_bytes=data,
        timeout=30.0,
    )
    return dict(res["catalog"])


async def validate_slide_pack_logo_isolated(path: Path | None, *, data: bytes | None = None) -> None:
    """Validate an uploaded slide pack logo via Pillow inside the isolated worker subprocess (H4)."""
    args: dict[str, Any] = {}
    if path is not None and data is None:
        args["path"] = str(path)
    await _run_worker(
        "validate_slide_pack_logo",
        args,
        input_bytes=data,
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
    from . import uploads as _uploads
    from .uploads import ExtractSummary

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
    ox = sys.modules.get("edge_api.office_xml")
    if ox is not None and isinstance(exc, ox.CannotEdit):
        return "CannotEdit", str(exc)
    if isinstance(exc, ValueError):
        return "ValueError", str(exc)
    if isinstance(exc, OSError):
        return "OSError", str(exc)
    traceback.print_exc(file=sys.stderr)
    return "InternalError", type(exc).__name__


def _input_path(args: dict[str, Any]) -> Path:
    return Path(args["in_path"]) if args.get("in_path") else Path(args["path"])


def _dispatch_worker_op(op: str, args: dict[str, Any]) -> dict[str, Any]:
    if op == "validate_ooxml_header":
        from .uploads import validate_ooxml_header

        validate_ooxml_header(_input_path(args), str(args["kind"]))
        return {"ok": True}

    if op == "extract_sensitivity_labels":
        from .uploads import extract_sensitivity_labels

        return {"labels": extract_sensitivity_labels(_input_path(args), str(args["kind"]))}

    if op == "validate_ooxml_header_and_labels":
        from .uploads import extract_sensitivity_labels, validate_ooxml_header

        p = _input_path(args)
        kind = str(args["kind"])
        validate_ooxml_header(p, kind)
        return {"labels": extract_sensitivity_labels(p, kind)}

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

        prev_max_csv = uploads.MAX_CSV_ROWS
        if args.get("max_csv_rows"):
            uploads.MAX_CSV_ROWS = int(args["max_csv_rows"])
        try:
            parsed, overflowed = uploads.parse_upload_path(
                _input_path(args),
                str(args["filename"]),
                raw_sha256=str(args["raw_sha256"]),
                max_sections=int(args["max_sections"]),
            )
        finally:
            uploads.MAX_CSV_ROWS = prev_max_csv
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

        cat = pptx_catalog.index_slide_pack_path(_input_path(args), str(args.get("filename") or "pack.potx"))
        return {"catalog": cat}

    if op == "validate_slide_pack_logo":
        from . import pptx_catalog

        pptx_catalog.validate_logo_path(_input_path(args))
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
            from .office_xml import CannotEdit

            raise CannotEdit(f"unsupported Office review mode: {mode}")
        Path(args["out_path"]).write_bytes(new_bytes)
        return {"outcomes": outcomes}

    raise ValueError(f"unknown document worker op: {op}")


def _read_exact_sync(stream, n: int) -> bytes | None:
    buf = bytearray()
    while len(buf) < n:
        chunk = stream.read(n - len(buf))
        if not chunk:
            return None if not buf else bytes(buf)
        buf.extend(chunk)
    return bytes(buf)


def _write_frame_sync(stream, payload: bytes) -> None:
    stream.write(struct.pack(">I", len(payload)))
    stream.write(payload)
    stream.flush()


def _main_pool() -> int:
    # Duplicate fd 1 to a private protocol pipe and redirect fd 1 -> fd 2 so stray prints can never corrupt framing.
    proto_fd = os.dup(1)
    os.dup2(2, 1)
    proto_out = os.fdopen(proto_fd, "wb", buffering=0)
    proto_in = sys.stdin.buffer
    # Make idle pre-warmed worker non-dumpable immediately; per-job CPU/FSIZE/AS limits are applied upon job receipt.
    disable_process_dumpable()
    try:
        _write_frame_sync(proto_out, json.dumps({"ready": True}, separators=(",", ":")).encode("utf-8"))
        hdr = _read_exact_sync(proto_in, 4)
        if not hdr or len(hdr) < 4:
            return 0
        (length,) = struct.unpack(">I", hdr)
        if length <= 0 or length > _MAX_STDOUT_BYTES:
            return 2
        raw = _read_exact_sync(proto_in, length)
        if not raw or len(raw) < length:
            return 0
        req = json.loads(raw.decode("utf-8"))
        op = str(req["op"])
        args = dict(req.get("args") or {})
        _harden_child(int(req.get("cpu") or (int(_DEFAULT_TIMEOUT) + 5)), clamp_as=bool(req.get("clamp_as", True)))
        try:
            res = _dispatch_worker_op(op, args)
            out = json.dumps({"ok": True, "result": res}, separators=(",", ":")).encode("utf-8")
        except Exception as exc:  # noqa: BLE001
            err_kind, msg = _classify_exc(exc)
            out = json.dumps({"ok": False, "err": err_kind, "msg": msg}, separators=(",", ":")).encode("utf-8")
            _write_frame_sync(proto_out, out)
            return 0
        if len(out) > _MAX_STDOUT_BYTES:
            return 3
        _write_frame_sync(proto_out, out)
        # Single-use: exit immediately after serving exactly one job.
        return 0
    except (BrokenPipeError, ConnectionResetError):
        return 0
    finally:
        with contextlib.suppress(OSError):
            proto_out.close()


def _main() -> int:
    if len(sys.argv) >= 2 and sys.argv[1] == "--pool":
        return _main_pool()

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
