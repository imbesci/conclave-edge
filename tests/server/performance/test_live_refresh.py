from __future__ import annotations

import asyncio
import time

import pytest


def test_messages_live_ws_refreshes_thread_approvals_and_full_row_digests(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_thread_apr_1"
    state = {
        "messages": [
            {
                "message_id": "msg_1",
                "epoch": 1,
                "author": "ana",
                "kind": "task",
                "task_id": "tsk_1",
                "body": {"prompt": "Go"},
            }
        ],
        "approvals": [
            {
                "approval_id": "apr_1",
                "space_id": sid,
                "status": "pending",
                "current_stage": 0,
                "stages": [{"role": "lead", "status": "pending"}],
                "summary": {"action": "Send email"},
            }
        ],
        "files": [
            {
                "artifact_id": "art_1",
                "version": 1,
                "name": "memo.pdf",
                "title": "Memo",
                "page_count": 1,
                "classification_state": "pending",
                "label_ids": [],
            }
        ],
        "memories": [],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {
                "space_id": sid,
                "kind": "private",
                "name": "Thread Apr Room",
                "current_epoch": 1,
                "members": ["ana"],
            }
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [{"principal_id": "ana", "display_name": "Ana"}], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return list(state["files"])
        if path == f"/v1/spaces/{sid}/memories":
            return list(state["memories"])
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert len(initial["approvals"]) == 1
        time.sleep(0.1)

        state["approvals"] = [
            {
                "approval_id": "apr_1",
                "space_id": sid,
                "status": "pending",
                "current_stage": 0,
                "stages": [{"role": "lead", "status": "approved", "decided_by": "ana"}],
                "summary": {"action": "Send email"},
            }
        ]
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "task_id": "tsk_1", "epoch": 1})
        delta = ws.receive_json()
        assert "approvals" in delta
        assert delta["approvals"][0]["stages"][0]["status"] == "approved"

        state["files"] = [
            {
                "artifact_id": "art_1",
                "version": 1,
                "name": "memo.pdf",
                "title": "Memo",
                "page_count": 4,
                "classification_state": "classified",
                "label_ids": ["lbl_restricted"],
            }
        ]
        sse_queue.put_nowait({"type": "space_event", "kind": "artifact", "epoch": 1})
        file_delta = ws.receive_json()
        assert "files" in file_delta
        assert file_delta["files"][0]["classification_state"] == "classified"
        assert file_delta["files"][0]["label_ids"] == ["lbl_restricted"]
        assert file_delta["files"][0]["page_count"] == 4

        sse_queue.put_nowait({"type": "__stop__"})


def test_doc_worker_startup_errors_wrap_as_doc_worker_error_and_cancellation_propagates(monkeypatch):
    from edge_api.document_worker import frames, process_control, running
    from edge_api.document_worker import pool as doc_worker_pool

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker_pool.shutdown_doc_worker_pool()

        orig_exec = asyncio.create_subprocess_exec

        async def _dying_subprocess(*_a, **_kw):
            return await orig_exec(
                process_control.sys.executable,
                "-c",
                "import sys; sys.exit(1)",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _dying_subprocess)
        with pytest.raises(frames.DocWorkerError, match="startup handshake"):
            await running._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
        monkeypatch.undo()

        never = asyncio.Event()

        class _FakeProc:
            pid = 0
            returncode = 0
            stdin = None
            stdout = None
            stderr = None

        w = doc_worker_pool._PooledWorker(_FakeProc(), "hash")

        async def _hang_stderr():
            await never.wait()

        w._stderr_task = asyncio.create_task(_hang_stderr())
        cleanup_task = asyncio.create_task(w._finish_cleanup())
        await asyncio.sleep(0.02)
        cleanup_task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await cleanup_task
        assert cleanup_task.cancelled()
        await doc_worker_pool.shutdown_doc_worker_pool()

    asyncio.run(_run())


def test_messages_live_partial_syncs_do_not_starve_periodic_full_refresh(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "0.35")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_starve_check_1"
    state = {
        "messages": [],
        "approvals": [{"approval_id": "apr_exp", "space_id": sid, "status": "pending"}],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {
                "space_id": sid,
                "kind": "private",
                "name": "Starve Room",
                "current_epoch": 1,
                "members": ["ana"],
            }
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return []
        if path == f"/v1/spaces/{sid}/memories":
            return []
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert initial["approvals"][0]["status"] == "pending"

        state["approvals"] = [{"approval_id": "apr_exp", "space_id": sid, "status": "expired"}]

        saw_expired = False
        for idx in range(6):
            state["messages"].append(
                {
                    "message_id": f"m_{idx}",
                    "epoch": 1,
                    "author": "ana",
                    "kind": "chat",
                    "body": {"text": f"hi {idx}"},
                }
            )
            sse_queue.put_nowait({"type": "space_event", "kind": "message", "epoch": 1})
            time.sleep(0.1)
            frame = ws.receive_json()
            if "approvals" in frame and frame["approvals"][0]["status"] == "expired":
                saw_expired = True
                break
        if not saw_expired:
            frame = ws.receive_json()
            saw_expired = "approvals" in frame and frame["approvals"][0]["status"] == "expired"
        assert saw_expired, "frequent partial syncs starved periodic full-snapshot approval refresh"
        sse_queue.put_nowait({"type": "__stop__"})


def test_teams_pooled_client_rejects_cookies():
    import httpx
    from chat_adapter.core_client import CoreChatClient
    from chat_adapter.teams.adapter import TeamsAdapter

    async def _run():
        adapter = TeamsAdapter(CoreChatClient())
        try:
            c = adapter._http_client()
            req = httpx.Request("GET", "https://smba.trafficmanager.net/amer/v3/conversations")
            resp = httpx.Response(200, headers={"Set-Cookie": "sid=bot; Path=/"}, request=req)
            c.cookies.extract_cookies(resp)
            assert len(c.cookies) == 0
        finally:
            await adapter.aclose()

    asyncio.run(_run())


def test_doc_worker_deep_json_releases_worker_and_startup_logs_stderr(monkeypatch, caplog):
    import logging

    from edge_api.document_worker import frames, process_control, running
    from edge_api.document_worker import pool as doc_worker_pool

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker_pool.shutdown_doc_worker_pool()

        orig_exec = asyncio.create_subprocess_exec

        async def _stderr_dying_subprocess(*_a, **_kw):
            return await orig_exec(
                process_control.sys.executable,
                "-c",
                "import sys; sys.stderr.write('ImportError: broken image\\n'); sys.stderr.flush(); sys.exit(1)",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _stderr_dying_subprocess)
        with (
            caplog.at_level(logging.WARNING, logger="conclave.edge.doc_worker"),
            pytest.raises(frames.DocWorkerError, match="startup handshake"),
        ):
            await running._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
        assert any("ImportError: broken image" in rec.message for rec in caplog.records)
        monkeypatch.undo()

        pool = doc_worker_pool._pool_for_loop()
        killed = False

        class _DeepJsonWorker:
            proc = type("_P", (), {"returncode": None, "pid": 0, "stdin": None, "stdout": None})()

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                return (b"[" * 5000) + (b"]" * 5000)

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                nonlocal killed
                killed = True

            async def retire(self) -> None:
                return None

        deep_worker = _DeepJsonWorker()
        orig_acquire = pool.acquire

        async def _acquire_deep(_env, _eh):
            pool.active.add(deep_worker)
            return deep_worker, True

        pool.acquire = _acquire_deep
        try:
            with pytest.raises(frames.DocWorkerError, match="unreadable response"):
                await running._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert killed, "worker must be killed on RecursionError"
            assert deep_worker not in pool.active, "worker must be removed from pool.active on RecursionError"
        finally:
            pool.acquire = orig_acquire
            await doc_worker_pool.shutdown_doc_worker_pool()

    asyncio.run(_run())


def test_messages_live_access_reason_triggers_full_refresh_and_reconnect_marks_all_dirty(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_access_refresh_1"
    state = {
        "messages": [],
        "approvals": [],
        "files": [{"artifact_id": "art_1", "version": 1, "name": "secret.pdf", "title": "Secret"}],
        "memories": [{"memory_id": "mem_1", "text": "Confidential note"}],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {
                "space_id": sid,
                "kind": "division",
                "name": "Div Room",
                "current_epoch": 1,
                "members": ["ana"],
            }
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return list(state["files"])
        if path == f"/v1/spaces/{sid}/memories":
            return list(state["memories"])
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert len(initial["files"]) == 1 and len(initial["memories"]) == 1
        time.sleep(0.1)

        state["files"] = []
        state["memories"] = []
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "reason": "access", "epoch": 1})
        frame = ws.receive_json()
        assert frame.get("files") == []
        assert frame.get("memories") == []

        sse_queue.put_nowait({"type": "__stop__"})
