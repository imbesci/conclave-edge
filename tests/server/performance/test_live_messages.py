from __future__ import annotations

import asyncio
import time


def test_messages_live_ws_sends_delta_only_on_plain_chat_message(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_delta_1"
    state = {
        "messages": [
            {"message_id": "msg_1", "epoch": 1, "author": "ana", "kind": "chat", "body": {"text": "Hello"}}
        ],
        "approvals": [],
        "files": [{"artifact_id": "art_1", "version": 1, "name": "memo.pdf", "title": "Memo"}],
        "memories": [{"memory_id": "mem_1", "updated_at": "2026-12-29T00:00:00Z", "title": "Note 1"}],
    }
    calls_after_init: list[str] = []
    recording = False
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if recording and method == "GET":
            calls_after_init.append(path)
        if path == f"/v1/spaces/{sid}":
            return {
                "space_id": sid,
                "kind": "private",
                "name": "Delta Room",
                "current_epoch": 1,
                "members": ["ana", "ben"],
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
        assert {"messages", "approvals", "files", "memories"} <= set(initial.keys())
        assert len(initial["messages"]) == 1

        time.sleep(0.1)
        calls_after_init.clear()
        recording = True

        state["messages"].append(
            {
                "message_id": "msg_2",
                "epoch": 1,
                "author": "ben",
                "kind": "chat",
                "body": {"text": "Delta check!"},
            }
        )
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "epoch": 1})

        delta = ws.receive_json()
        assert "messages" in delta and delta["messages"][0]["message_id"] == "msg_2"
        assert "approvals" not in delta, f"unchanged approvals leaked into WS delta: {delta}"
        assert "files" not in delta, f"unchanged files leaked into WS delta: {delta}"
        assert "memories" not in delta, f"unchanged memories leaked into WS delta: {delta}"
        assert f"/v1/spaces/{sid}/messages" in calls_after_init
        assert "/v1/approvals" not in calls_after_init
        assert f"/v1/spaces/{sid}/artifacts" not in calls_after_init
        assert f"/v1/spaces/{sid}/memories" not in calls_after_init

        calls_after_init.clear()
        state["memories"].append(
            {"memory_id": "mem_2", "updated_at": "2026-12-29T00:01:00Z", "title": "Note 2"}
        )
        sse_queue.put_nowait({"type": "space_event", "kind": "memory", "epoch": 1})
        mem_delta = ws.receive_json()
        assert "memories" in mem_delta and len(mem_delta["memories"]) == 2
        assert "messages" not in mem_delta
        assert "approvals" not in mem_delta
        assert "files" not in mem_delta
        assert calls_after_init == [f"/v1/spaces/{sid}/memories"]

        sse_queue.put_nowait({"type": "__stop__"})
