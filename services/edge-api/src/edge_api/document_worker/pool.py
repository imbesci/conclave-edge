from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import struct
import sys
import weakref
from collections import deque

from edge_api.document_worker.environment import _MAX_STDOUT_BYTES, _POOL_MAX_IDLE, _POOL_READY_TIMEOUT
from edge_api.document_worker.errors import _LIVE_POOL_PIDS, _LIVE_POOL_PIDS_LOCK
from edge_api.document_worker.frames import DocWorkerError, _FrameOverflowError, _WorkerDeadBeforeSendError
from edge_api.document_worker.process_control import (
    _env_fingerprint,
    _kill_proc_group,
    _pool_enabled,
    clean_worker_env,
)

log = logging.getLogger("conclave.edge.doc_worker")

_pools_by_loop: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, _DocWorkerPool] = (
    weakref.WeakKeyDictionary()
)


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
                "edge_api.document_worker.worker_process",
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
            raise _WorkerDeadBeforeSendError(
                "Pre-warmed document worker pipe closed before receiving job."
            ) from exc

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
        except Exception as exc:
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
        except Exception:
            with contextlib.suppress(Exception):
                await w.kill()
        finally:
            self.retiring.discard(w)

    async def release(self, w: _PooledWorker, *, healthy: bool, env_hash: str, op: str = "") -> None:
        self.active.discard(w)
        if healthy:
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
            except Exception as exc:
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
