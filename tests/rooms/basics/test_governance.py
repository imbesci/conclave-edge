from __future__ import annotations

from datetime import datetime

from tests.helpers import as_user
from tests.rooms.basics.helpers import _create_approval


def test_audit_explorer_walls_rationale_and_follow_up(client, stack, room):
    core, s = stack["core"], stack["session"]
    core.post(
        f"{s}/v1/principals",
        json={
            "principal_id": "edge_comp",
            "display_name": "Edge Compliance",
            "barrier": "public",
            "is_compliance": True,
            "groups": ["research"],
        },
    ).raise_for_status()
    core.post(
        f"{s}/v1/roles", json={"principal_id": "edge_comp", "role": "compliance_admin", "scope_id": "*"}
    ).raise_for_status()

    for path in (
        "/api/audit/events",
        "/api/audit/token-mints",
        "/api/audit/entitlements",
        "/api/barriers/conflicts",
    ):
        assert client.get(path, headers=as_user("ana")).status_code == 403

    for path, key in (
        ("/api/audit/events", "events"),
        ("/api/audit/token-mints", "mints"),
        ("/api/audit/entitlements", "events"),
    ):
        resp = client.get(path, headers=as_user("edge_comp"))
        assert resp.status_code == 200 and key in resp.json()

    created_wall = client.post(
        "/api/barriers/conflicts",
        json={"barrier_a": "deal:falcon", "barrier_b": "deal:orion", "description": "Competing bids"},
        headers=as_user("edge_comp"),
    )
    assert created_wall.status_code == 201, created_wall.text
    walls = client.get("/api/barriers/conflicts", headers=as_user("edge_comp")).json()
    assert any(w["barrier_a"] == "deal:falcon" and w["barrier_b"] == "deal:orion" for w in walls)
    deleted_wall = client.delete(
        "/api/barriers/conflicts",
        params={"barrier_a": "deal:falcon", "barrier_b": "deal:orion"},
        headers=as_user("edge_comp"),
    )
    assert deleted_wall.status_code == 200 and deleted_wall.json()["deleted"] is True

    run_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Check Q4 risks"}, headers=as_user("ben")
    ).json()["task_id"]
    assert (
        client.post(
            f"/api/runs/{run_id}/steer",
            json={"text": "then format as table", "mode": "follow_up"},
            headers=as_user("ana"),
        ).status_code
        == 202
    )
    assert stack["agents_seen"]["steers"][-1] == (
        run_id,
        {"author": "ana", "text": "then format as table", "mode": "follow_up"},
    )
    apr = _create_approval(
        stack, run_id, args_digest="sha256:edge_reason", summary={"action": "Send summary"}
    )
    dec = client.post(
        f"/api/approvals/{apr['approval_id']}",
        json={"allow": True, "reason": "Reviewed numbers with desk head"},
        headers=as_user("ben"),
    )
    assert dec.status_code == 200 and dec.json()["decision_reason"] == "Reviewed numbers with desk head"

    core.post(
        f"{s}/v1/tasks/{run_id}/deliver",
        json={"body": {"text": "Done."}, "usage": {"total_tokens": 900, "cost_usd": 0.002}},
    ).raise_for_status()
    run = client.get(f"/api/runs/{run_id}", headers=as_user("ben")).json()
    assert run["usage"]["total_tokens"] == 900
    created, ended, now = (datetime.fromisoformat(run[k]) for k in ("created_at", "ended_at", "server_time"))
    assert created <= ended <= now
