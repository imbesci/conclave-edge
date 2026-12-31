from __future__ import annotations

import asyncio
import atexit
import contextlib
import ctypes
import hashlib
import json
import os
import resource
import signal
import stat
import sys

from edge_api.document_worker.environment import (
    _BACKGROUND_CONCURRENCY,
    _INTERACTIVE_CONCURRENCY,
    _MAX_AS_BYTES,
    _MAX_FSIZE_BYTES,
    _SAFE_ENV_KEYS,
    _SRC_ROOT,
    _sems_by_loop,
)
from edge_api.document_worker.errors import _LIVE_POOL_PIDS, _LIVE_POOL_PIDS_LOCK
from edge_api.document_worker.frames import DocWorkerError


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
    from edge_api.uploads import scanned_pages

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
            libc.prctl(4, 0, 0, 0, 0)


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
    return hashlib.sha256(json.dumps(env, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[
        :16
    ]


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


async def _read_stream_capped(
    stream: asyncio.StreamReader, cap: int, *, drain_excess: bool
) -> tuple[bytes, bool]:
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
        from edge_api.office.office_xml import CannotEdit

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


def _pool_enabled() -> bool:
    return os.environ.get("CONCLAVE_DOC_WORKER_POOL", "1") != "0"
