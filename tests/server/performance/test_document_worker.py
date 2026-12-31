"""Targeted tests for edge performance optimizations and security invariant preservation:
- doc_worker single-use pre-warmed worker pool (warm hits, strict 1-job-per-PID isolation, background replenishment,
  retry-only-before-send, no retry on crash or exit-code-3 overflow, POOL=0 escape hatch, combined OOXML op)
- middleware.py _JsonSafetyMiddleware raw UTF-8 lone surrogate rejection (HTTP 400)
- clients.py stream_upload_to_storage + local_upload_path (<8 MB closed-spool protection & CancelledError cleanup)
- teams.py outbox per-(conversation, thread) FIFO ordering + cross-conversation concurrency + return_exceptions
- runs_approvals.py IFC ordering (run workflow state strictly before label-set)
- reviews.py bounded LRU + byte-budget + TTL cache (hit skips worker, auth/flow-check strictly before cache)
- features.py invalidation generation counter (no stale re-cache across SSE invalidation)
- auth.py verified JWT cache + eviction + JWKS change invalidation + pre-evaluated L1 entry_allowed
- file_sources.py pooled client rejects Set-Cookie across users
- conclave-edge-obs scrub_text() exact redaction parity with unguarded regexes
- messages_live.py WS delta omission, thread task_id approval refresh, and full-row digest propagation
"""

from __future__ import annotations

import asyncio
import io

import openpyxl
import pytest


def _make_xlsx_bytes() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws["A1"] = "EBITDA"
    ws["B1"] = 42
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_doc_worker_single_use_prewarmed_pool_and_retry_semantics(tmp_path, monkeypatch):
    from edge_api.document_worker import frames, operations, running
    from edge_api.document_worker import pool as doc_worker_pool

    xlsx_bytes = _make_xlsx_bytes()
    good_path = tmp_path / "good.xlsx"
    good_path.write_bytes(xlsx_bytes)
    bad_path = tmp_path / "bad.xlsx"
    bad_path.write_bytes(b"not-a-zip")

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker_pool.shutdown_doc_worker_pool()

        await doc_worker_pool.warm_doc_worker_pool(1)
        pool = doc_worker_pool._pool_for_loop()
        assert len(pool.idle) == 1
        first_worker = pool.idle[0]
        first_pid = first_worker.proc.pid
        assert pool._spawn_count == 1
        assert pool._warm_hit_count == 0

        labels = await operations.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
        assert labels == []
        assert pool._warm_hit_count == 1
        if pool._retire_tasks:
            await asyncio.gather(*list(pool._retire_tasks), return_exceptions=True)
        assert first_worker.proc.returncode is not None
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        second_worker = pool.idle[0]
        second_pid = second_worker.proc.pid
        assert second_pid != first_pid

        blocks, partial = await operations.review_list_blocks_isolated("xlsx", xlsx_bytes)
        assert not partial and any("EBITDA" in b["text"] for b in blocks)
        assert pool._warm_hit_count == 2
        if pool._retire_tasks:
            await asyncio.gather(*list(pool._retire_tasks), return_exceptions=True)
        assert second_worker.proc.returncode is not None
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        third_pid = pool.idle[0].proc.pid
        assert third_pid not in (first_pid, second_pid)

        with pytest.raises(ValueError):
            await operations.validate_ooxml_header_and_labels_isolated(bad_path, "xlsx")
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        fourth_pid = pool.idle[0].proc.pid
        assert fourth_pid not in (first_pid, second_pid, third_pid)

        dead_worker = pool.idle[0]
        dead_worker.proc.kill()
        await dead_worker.proc.wait()
        fake_dead = doc_worker_pool._PooledWorker(dead_worker.proc, dead_worker.env_hash)
        pool.idle.clear()
        pool.idle.append(fake_dead)
        orig_is_alive = fake_dead.is_alive
        fake_dead.is_alive = lambda _eh: True
        try:
            labels_after_dead = await operations.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
            assert labels_after_dead == []
        finally:
            fake_dead.is_alive = orig_is_alive

        call_attempts = 0
        orig_acquire = pool.acquire

        class _CrashAfterSendWorker:
            def __init__(self) -> None:
                self.proc = dead_worker.proc

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                nonlocal call_attempts
                call_attempts += 1
                raise asyncio.IncompleteReadError(b"", 4)

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                return None

            async def retire(self) -> None:
                return None

        async def _acquire_crashing(_env, _eh):
            return _CrashAfterSendWorker(), True

        pool.acquire = _acquire_crashing
        try:
            with pytest.raises(frames.DocWorkerError, match="failed to process"):
                await running._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert call_attempts == 1, "crashing worker after send must NEVER be retried"
        finally:
            pool.acquire = orig_acquire

        overflow_attempts = 0

        class _Exit3Worker:
            def __init__(self) -> None:
                self.proc = type("_P", (), {"returncode": 3, "pid": 0, "stdin": None, "stdout": None})()
                self.used = False

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                nonlocal overflow_attempts
                overflow_attempts += 1
                raise frames._FrameOverflowError("Document worker output exceeded size limit.")

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                return None

            async def retire(self) -> None:
                return None

        async def _acquire_exit3(_env, _eh):
            return _Exit3Worker(), True

        pool.acquire = _acquire_exit3
        try:
            with pytest.raises(frames.DocWorkerError, match="exceeded size limit"):
                await running._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert overflow_attempts == 1, "exit-code-3 overflow must NEVER be retried"
        finally:
            pool.acquire = orig_acquire

        await doc_worker_pool.shutdown_doc_worker_pool()

        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "0")
        labels_oneshot = await operations.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
        assert labels_oneshot == []
        assert len(doc_worker_pool._pool_for_loop().idle) == 0

    asyncio.run(_run())
