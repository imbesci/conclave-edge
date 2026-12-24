"""Edge API tests for resetting a conversation's Python session ("Start fresh")."""

from __future__ import annotations

import uuid


def _as(user: str) -> dict[str, str]:
    return {"X-Conclave-User": user}


def test_member_can_start_fresh_in_room_and_thread(client, stack):
    # Ana creates a private room with Ben.
    r = client.post("/api/spaces", headers=_as("ana"), json={"name": f"PyReset {uuid.uuid4().hex[:6]}", "members": ["ben"]})
    assert r.status_code == 201, r.text
    sid = r.json()["space_id"]

    # Post a message to anchor a thread.
    m = client.post(f"/api/spaces/{sid}/messages", headers=_as("ana"), json={"text": "thread anchor"})
    assert m.status_code == 201, m.text
    thread_root = m.json()["message_id"]

    # Create tasks in main feed and in the thread so we can inspect core's reset_marker.
    core = stack["core"]
    s_url = stack["session"]
    t_main = core.post(f"{s_url}/v1/tasks", json={"space_id": sid, "requested_by": "ana", "agent_role": "analyst"}).json()["task_id"]
    t_thread = core.post(
        f"{s_url}/v1/tasks",
        json={"space_id": sid, "requested_by": "ben", "agent_role": "analyst", "thread_root_id": thread_root},
    ).json()["task_id"]

    m0 = core.post(f"{s_url}/v1/tasks/{t_main}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"]
    th0 = core.post(f"{s_url}/v1/tasks/{t_thread}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"]

    # Ben starts fresh in the thread only.
    res_th = client.post(
        f"/api/spaces/{sid}/python-session/reset",
        headers=_as("ben"),
        json={"thread_root_id": thread_root},
    )
    assert res_th.status_code == 200 and res_th.json() == {"ok": True}
    assert core.post(f"{s_url}/v1/tasks/{t_main}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"] == m0
    th1 = core.post(f"{s_url}/v1/tasks/{t_thread}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"]
    assert th1 > th0

    # Ana starts fresh in the main conversation.
    res_main = client.post(f"/api/spaces/{sid}/python-session/reset", headers=_as("ana"), json={})
    assert res_main.status_code == 200 and res_main.json() == {"ok": True}
    assert core.post(f"{s_url}/v1/tasks/{t_main}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"] > m0
    assert core.post(f"{s_url}/v1/tasks/{t_thread}/sandbox-scope", json={"label_ids": []}).json()["reset_marker"] == th1

    # System event message appears in the feed.
    msgs = client.get(f"/api/spaces/{sid}/messages", headers=_as("ana")).json()
    assert any("started fresh" in str(msg.get("body", "")).lower() for msg in msgs)


def test_outsider_late_joiner_unauth_and_nul_rejected(client, stack):
    r = client.post("/api/spaces", headers=_as("ana"), json={"name": f"PyGuard {uuid.uuid4().hex[:6]}", "members": ["ben"]})
    assert r.status_code == 201
    sid = r.json()["space_id"]
    m = client.post(f"/api/spaces/{sid}/messages", headers=_as("ana"), json={"text": "before chloe"})
    assert m.status_code == 201
    old_thread = m.json()["message_id"]

    # Unauthenticated -> 401.
    assert client.post(f"/api/spaces/{sid}/python-session/reset", json={}).status_code == 401

    # Outsider (Chloe) -> 404, same as unknown space.
    out = client.post(f"/api/spaces/{sid}/python-session/reset", headers=_as("chloe"), json={})
    miss = client.post("/api/spaces/no_such_space/python-session/reset", headers=_as("chloe"), json={})
    assert out.status_code == miss.status_code == 404

    # NUL byte in thread_root_id -> rejected (400/422).
    bad = client.post(
        f"/api/spaces/{sid}/python-session/reset",
        headers=_as("ana"),
        json={"thread_root_id": "msg_1\x00bad"},
    )
    assert bad.status_code in (400, 422)

    # Chloe joins later -> cannot reset the pre-join thread (404), but CAN reset main conversation (200).
    inv = client.post(f"/api/spaces/{sid}/members", headers=_as("ana"), json={"principal_id": "chloe"})
    assert inv.status_code == 200
    pre_join = client.post(
        f"/api/spaces/{sid}/python-session/reset",
        headers=_as("chloe"),
        json={"thread_root_id": old_thread},
    )
    assert pre_join.status_code == 404
    main_ok = client.post(f"/api/spaces/{sid}/python-session/reset", headers=_as("chloe"), json={})
    assert main_ok.status_code == 200
