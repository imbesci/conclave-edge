"""Tests for thread-root validation via single-message lookup (including threads older than 200 messages)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

from edge_api.clients import Upstream


def as_(who: str) -> dict:
    return {"X-Conclave-User": who}


def test_old_thread_root_beyond_200_messages_allows_run(client, stack):
    room = client.post(
        "/api/spaces",
        json={"name": "Old Thread Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room.status_code == 201, room.text
    space_id = room.json()["space_id"]

    root = client.post(
        f"/api/spaces/{space_id}/messages",
        json={"text": "Original thread root"},
        headers=as_("ana"),
    )
    assert root.status_code == 201, root.text
    root_id = root.json()["message_id"]

    # Post 205 newer top-level messages directly via core so root_id falls outside the newest 200.
    core, session_url = stack["core"], stack["session"]
    for i in range(205):
        r = core.post(
            f"{session_url}/v1/spaces/{space_id}/messages",
            json={"author": "ana", "kind": "chat", "body": {"text": f"Newer message {i}"}},
        )
        assert r.status_code == 200, r.text

    # Confirm root_id is indeed absent from the default 200-message feed.
    recent = client.get(f"/api/spaces/{space_id}/messages", headers=as_("ben")).json()
    assert not any(m["message_id"] == root_id for m in recent)

    # Asking an agent in the old thread must still succeed.
    run = client.post(
        f"/api/spaces/{space_id}/runs",
        json={"prompt": "Follow up on the original thread", "thread_root_id": root_id},
        headers=as_("ben"),
    )
    assert run.status_code == 201, run.text
    assert stack["agents_seen"]["runs"][-1]["thread_root_id"] == root_id


def test_thread_root_rejects_reply_prejoin_other_space_and_preserves_5xx(client, stack):
    room = client.post(
        "/api/spaces",
        json={"name": "Thread Root Guards", "members": []},
        headers=as_("ana"),
    )
    assert room.status_code == 201, room.text
    space_id = room.json()["space_id"]

    other_room = client.post(
        "/api/spaces",
        json={"name": "Other Thread Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert other_room.status_code == 201, other_room.text
    other_space_id = other_room.json()["space_id"]

    # Pre-join message in private room before ben joins.
    pre_join_root = client.post(
        f"/api/spaces/{space_id}/messages",
        json={"text": "Pre-join root"},
        headers=as_("ana"),
    ).json()["message_id"]

    add = client.post(
        f"/api/spaces/{space_id}/members",
        json={"principal_id": "ben"},
        headers=as_("ana"),
    )
    assert add.status_code == 200, add.text

    visible_root = client.post(
        f"/api/spaces/{space_id}/messages",
        json={"text": "Visible root"},
        headers=as_("ana"),
    ).json()["message_id"]
    reply = client.post(
        f"/api/spaces/{space_id}/messages",
        json={"text": "A reply", "thread_root_id": visible_root},
        headers=as_("ana"),
    ).json()["message_id"]
    other_msg = client.post(
        f"/api/spaces/{other_space_id}/messages",
        json={"text": "Other space message"},
        headers=as_("ana"),
    ).json()["message_id"]

    # Reply used as a thread root is refused with 404 "unknown thread".
    r_reply = client.post(
        f"/api/spaces/{space_id}/runs",
        json={"prompt": "Nested reply run", "thread_root_id": reply},
        headers=as_("ben"),
    )
    assert r_reply.status_code == 404
    assert r_reply.json() == {"detail": "unknown thread"}

    # Pre-join message used as a thread root is refused with 404 "unknown thread".
    r_prejoin = client.post(
        f"/api/spaces/{space_id}/runs",
        json={"prompt": "Pre-join run", "thread_root_id": pre_join_root},
        headers=as_("ben"),
    )
    assert r_prejoin.status_code == 404
    assert r_prejoin.json() == {"detail": "unknown thread"}

    # Message from another space is refused with 404 "unknown thread".
    r_other = client.post(
        f"/api/spaces/{space_id}/runs",
        json={"prompt": "Cross-space run", "thread_root_id": other_msg},
        headers=as_("ben"),
    )
    assert r_other.status_code == 404
    assert r_other.json() == {"detail": "unknown thread"}

    # Unknown message id is refused with 404 "unknown thread".
    r_unknown = client.post(
        f"/api/spaces/{space_id}/runs",
        json={"prompt": "Missing root run", "thread_root_id": "msg_missing123"},
        headers=as_("ben"),
    )
    assert r_unknown.status_code == 404
    assert r_unknown.json() == {"detail": "unknown thread"}

    # Non-403/404 upstream errors from core must NOT be disguised as 404.
    from edge_api import deps as edge_deps

    real_core = edge_deps.svc.core

    async def core_with_500(method: str, path: str, **kw):
        if method == "GET" and f"/v1/spaces/{space_id}/messages/{visible_root}" in path:
            raise Upstream(500, "database unavailable")
        return await real_core(method, path, **kw)

    with patch.object(edge_deps.svc, "core", new=AsyncMock(side_effect=core_with_500)):
        r_500 = client.post(
            f"/api/spaces/{space_id}/runs",
            json={"prompt": "Upstream error test", "thread_root_id": visible_root},
            headers=as_("ben"),
        )
    assert r_500.status_code == 502
    assert r_500.json() != {"detail": "unknown thread"}
