from __future__ import annotations

from datetime import datetime

import pytest
from starlette.websockets import WebSocketDisconnect

from tests.helpers import as_user
from tests.rooms.basics.helpers import _create_approval


def test_messages_and_live_updates(client, room):
    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws:
        assert "messages" in ws.receive_json()
        assert (
            client.post(
                f"/api/spaces/{room}/messages", json={"text": "Committee on Monday"}, headers=as_user("ana")
            ).status_code
            == 201
        )
        for _ in range(20):
            if any(m["body"].get("text") == "Committee on Monday" for m in ws.receive_json()["messages"]):
                break
        else:
            pytest.fail("the new message never arrived")
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(f"/api/spaces/{room}/live?as=chloe") as ws,
    ):
        ws.receive_json()


def test_runs_post_to_the_room_and_only_the_requester_stops_them(client, stack, room):
    r = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Summarise Northwind"}, headers=as_user("ben")
    )
    assert r.status_code == 201, r.text
    task_id = r.json()["task_id"]
    msgs = client.get(f"/api/spaces/{room}/messages", headers=as_user("ana")).json()
    assert any(m["kind"] == "task" and m["task_id"] == task_id for m in msgs)
    run = client.get(f"/api/runs/{task_id}", headers=as_user("ana")).json()
    assert run["workflow"]["phase"] == "running"
    now = datetime.fromisoformat(run["server_time"])
    assert now.tzinfo and datetime.fromisoformat(run["created_at"]) <= now and run["ended_at"] is None
    assert client.get(f"/api/runs/{task_id}", headers=as_user("chloe")).status_code == 404
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_user("ana")).status_code == 403
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_user("ben")).status_code == 202
    assert stack["agents_seen"]["cancelled"][-1] == task_id


def test_only_the_requester_approves_and_the_agent_is_woken(client, stack, room):
    task_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Email ana"}, headers=as_user("ben")
    ).json()["task_id"]
    apr = _create_approval(
        stack, task_id, args_digest="sha256:x", summary={"action": "Send email", "to": ["ana"]}
    )
    assert [a["approval_id"] for a in client.get("/api/approvals", headers=as_user("ben")).json()] == [
        apr["approval_id"]
    ]
    assert client.get("/api/approvals", headers=as_user("ana")).json() == []
    assert (
        client.post(
            f"/api/approvals/{apr['approval_id']}", json={"allow": True}, headers=as_user("ana")
        ).status_code
        == 403
    )
    ok = client.post(f"/api/approvals/{apr['approval_id']}", json={"allow": True}, headers=as_user("ben"))
    assert ok.json()["status"] == "approved"
    assert stack["agents_seen"]["routed"] == [apr["approval_id"]]
