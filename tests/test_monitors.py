"""Edge API tests for monitors and watchlists: access control, lifecycle, drafts, and watchlist readings."""

from __future__ import annotations

import uuid


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


HEADROOM = {
    "name": "Northwind headroom",
    "subjects": ["Northwind Logistics"],
    "figures": [{"name": "Covenant headroom", "note": "RCF leverage test"}],
    "conditions": [{"type": "below", "limit": "10%"}],
    "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
    "on_changes": ["files", "documents", "data"],
    "tell": "people",
    "tell_people": ["ana"],
    "post_in_room": False,
    "daily_limit": 12,
}


def test_monitors_lifecycle_and_governance_through_edge(client, stack):
    tag = uuid.uuid4().hex[:6]
    # Register watcher role so core can enqueue monitor checks & drafts cleanly.
    core, sess, policy = stack["core"], stack["session"], stack["policy"]
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "watcher", "version": 1, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()

    # Create a private room with Ana and Ben (Chloe is outside).
    room_r = client.post(
        "/api/spaces",
        json={"name": f"Credit Monitors {tag}", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room_r.status_code == 201, room_r.text
    room = room_r.json()["space_id"]

    # Unauthenticated calls fail 401; outsider Chloe gets 404 on space-scoped creation and listing.
    assert client.get("/api/monitors").status_code == 401
    assert client.get("/api/monitors", params={"space_id": room}, headers=as_("chloe")).status_code == 404
    assert client.post(f"/api/spaces/{room}/monitors", json=HEADROOM, headers=as_("chloe")).status_code == 404

    # Ana creates a monitor; edge sets created_by from auth, not request body.
    created = client.post(
        f"/api/spaces/{room}/monitors",
        json={**HEADROOM, "name": f"Northwind headroom {tag}"},
        headers=as_("ana"),
    )
    assert created.status_code == 201, created.text
    mon = created.json()
    mid = mon["monitor_id"]
    assert mon["state"] == "watching" and mon["created_by"] == "ana"

    # Both Ana and Ben see it; Chloe gets 404 (not 403) and does not see it in her list.
    assert client.get(f"/api/monitors/{mid}", headers=as_("ana")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_("ben")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_("chloe")).status_code == 404
    chloe_ids = {m["monitor_id"] for m in client.get("/api/monitors", headers=as_("chloe")).json()["monitors"]}
    assert mid not in chloe_ids
    assert client.get("/api/monitors/bad_id", headers=as_("ana")).status_code == 404

    # Non-editor Ben can follow/unfollow, but cannot edit, pause or delete.
    assert client.post(f"/api/monitors/{mid}/follow", headers=as_("ben")).status_code == 200
    followed = client.get(f"/api/monitors/{mid}", headers=as_("ben")).json()
    assert any(p["id"] == "ben" for p in followed["tell_people"])
    assert client.post(f"/api/monitors/{mid}/unfollow", headers=as_("ben")).status_code == 200
    assert client.post(f"/api/monitors/{mid}/pause", headers=as_("ben")).status_code == 403
    assert client.put(f"/api/monitors/{mid}", json=HEADROOM, headers=as_("ben")).status_code == 403
    assert client.delete(f"/api/monitors/{mid}", headers=as_("ben")).status_code == 403

    # Edit to a 2-subject watchlist while only Ana and Ben (both in 'credit') are in the room.
    edited = client.put(
        f"/api/monitors/{mid}",
        json={
            **HEADROOM,
            "name": f"Northwind watchlist {tag}",
            "subjects": ["Northwind Logistics", "Harbor Utilities"],
            "conditions": [{"type": "below", "limit": "12%"}],
            "restart": True,
        },
        headers=as_("ana"),
    )
    assert edited.status_code == 200, edited.text
    assert len(edited.json()["subjects"]) == 2

    # Claim and complete the watcher check with a credit-labeled reading.
    credit_label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()["label_id"]
    claimed = core.post(f"{sess}/v1/launches/claim", json={"limit": 20}).json()
    match = next(c for c in claimed if "Harbor Utilities" in c["prompt"])
    sub_id = edited.json()["subjects"][0]["id"]
    fig_id = edited.json()["figures"][0]["id"]
    core.post(
        f"{sess}/v1/tasks/{match['task_id']}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": credit_label,
                    "object_ref": f"rec-nw-{tag}",
                    "evidence": {
                        "kind": "sql_row",
                        "record_id": f"rec-nw-{tag}",
                        "title": "Northwind Logistics",
                        "fields": {"issuer": "Northwind Logistics", "headroom": 9.1},
                    },
                }
            ],
        },
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{match['task_id']}/result",
        json={
            "result": {
                "readings": [
                    {
                        "subject": sub_id,
                        "figure": fig_id,
                        "status": "found",
                        "server": "store1",
                        "source_id": f"rec-nw-{tag}",
                        "field": "headroom",
                        "unit": "%",
                    },
                    {
                        "subject": edited.json()["subjects"][1]["id"],
                        "figure": fig_id,
                        "status": "not_available",
                        "why": "Not listed yet",
                    },
                ]
            }
        },
    ).raise_for_status()

    ana_detail = client.get(f"/api/monitors/{mid}", headers=as_("ana")).json()
    assert any(r["shown"] == "9.1%" for r in ana_detail["latest"])
    assert len(ana_detail["alerts"]) == 1

    # Late joiner Frank (who also lacks 'credit') cannot see the monitor until shared, and even then sees neither old readings nor alerts.
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "frank"}, headers=as_("ana")).raise_for_status()
    assert client.get(f"/api/monitors/{mid}", headers=as_("frank")).status_code == 404
    assert client.post(f"/api/monitors/{mid}/share", headers=as_("ana")).status_code == 200
    frank_detail = client.get(f"/api/monitors/{mid}", headers=as_("frank")).json()
    assert not any(r["shown"] == "9.1%" for r in frank_detail["latest"])
    assert frank_detail["alerts"] == []

    # Pause and resume.
    assert client.post(f"/api/monitors/{mid}/pause", headers=as_("ana")).json()["state"] == "paused"
    assert client.post(f"/api/monitors/{mid}/resume", headers=as_("ana")).json()["state"] == "watching"

    # Invalid limit returns 400 with core's plain error message.
    bad = client.post(
        f"/api/spaces/{room}/monitors",
        json={**HEADROOM, "conditions": [{"type": "below", "limit": "very low"}]},
        headers=as_("ana"),
    )
    assert bad.status_code == 400 and "isn't a limit" in bad.json()["detail"]

    # Delete removes it.
    assert client.delete(f"/api/monitors/{mid}", headers=as_("ana")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_("ana")).status_code == 404


def test_monitor_drafts_through_edge(client, stack):
    core, sess = stack["core"], stack["session"]
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "watcher", "version": 1, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()

    # Personal space works too!
    ps = client.post("/api/personal/sessions", json={"name": "Watchlist scratch"}, headers=as_("ana")).json()["space_id"]
    draft = client.post(
        f"/api/spaces/{ps}/monitor-drafts",
        json={"request": "Tell me if Northwind headroom drops below 10%"},
        headers=as_("ana"),
    )
    assert draft.status_code == 201, draft.text
    did = draft.json()["draft_id"]
    assert draft.json()["status"] == "working"

    # Ben cannot see Ana's personal draft.
    assert client.get(f"/api/spaces/{ps}/monitor-drafts/{did}", headers=as_("ben")).status_code == 404

    claimed = core.post(f"{sess}/v1/launches/claim", json={"limit": 20}).json()
    d_launch = next(c for c in claimed if "Tell me if Northwind headroom drops below 10%" in c["prompt"])
    core.post(
        f"{sess}/v1/tasks/{d_launch['task_id']}/result",
        json={
            "result": {
                "name": "Northwind headroom",
                "subjects": ["Northwind Logistics"],
                "figures": [{"name": "Covenant headroom"}],
                "conditions": [{"type": "below", "limit": "10%"}],
                "schedule": {"every": "weekday", "time": "08:00"},
                "on_changes": ["files", "documents", "data"],
                "readings": [],
            }
        },
    ).raise_for_status()

    ready = client.get(f"/api/spaces/{ps}/monitor-drafts/{did}", headers=as_("ana"))
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"
    assert ready.json()["proposal"]["name"] == "Northwind headroom"
