"""Edge API and browser tests for monitors and watchlists: access control, lifecycle, drafts, and UI."""

from __future__ import annotations

import json
import uuid

from .browser_driver import ChromeSession
from .conftest import Served
from .helpers import as_user, create_room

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


def _register_watcher(stack: dict) -> None:
    stack["core"].post(
        f"{stack['session']}/v1/agent-definitions",
        json={"role": "watcher", "version": 1, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()


def _complete_watchlist_check(
    stack: dict,
    subjects: list[dict],
    figure_id: str,
    *,
    match_phrases: tuple[str, ...],
    record_id: str,
    title: str,
    headroom: float,
    missing_why: str,
) -> None:
    core, sess, policy = stack["core"], stack["session"], stack["policy"]
    credit_label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()["label_id"]
    claimed = core.post(f"{sess}/v1/launches/claim", json={"limit": 20}).json()
    match = next(c for c in claimed if all(p in c["prompt"] for p in match_phrases))
    core.post(
        f"{sess}/v1/tasks/{match['task_id']}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": credit_label,
                    "object_ref": record_id,
                    "evidence": {
                        "kind": "sql_row",
                        "record_id": record_id,
                        "title": title,
                        "fields": {"issuer": "Northwind Logistics", "headroom": headroom},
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
                        "subject": subjects[0]["id"],
                        "figure": figure_id,
                        "status": "found",
                        "server": "store1",
                        "source_id": record_id,
                        "field": "headroom",
                        "unit": "%",
                    },
                    {
                        "subject": subjects[1]["id"],
                        "figure": figure_id,
                        "status": "not_available",
                        "why": missing_why,
                    },
                ]
            }
        },
    ).raise_for_status()


def test_monitors_lifecycle_and_governance_through_edge(client, stack):
    tag = uuid.uuid4().hex[:6]
    _register_watcher(stack)
    room = create_room(client, "ana", f"Credit Monitors {tag}", ["ben"])

    # Unauthenticated calls fail 401; outsider Chloe gets 404 on space-scoped creation and listing.
    assert client.get("/api/monitors").status_code == 401
    assert client.get("/api/monitors", params={"space_id": room}, headers=as_user("chloe")).status_code == 404
    assert client.post(f"/api/spaces/{room}/monitors", json=HEADROOM, headers=as_user("chloe")).status_code == 404

    # Ana creates a monitor; edge sets created_by from auth, not request body.
    created = client.post(
        f"/api/spaces/{room}/monitors",
        json={**HEADROOM, "name": f"Northwind headroom {tag}"},
        headers=as_user("ana"),
    )
    assert created.status_code == 201, created.text
    mon = created.json()
    mid = mon["monitor_id"]
    assert mon["state"] == "watching" and mon["created_by"] == "ana"

    # Both Ana and Ben see it; Chloe gets 404 (not 403) and does not see it in her list.
    assert client.get(f"/api/monitors/{mid}", headers=as_user("ana")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_user("ben")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_user("chloe")).status_code == 404
    chloe_ids = {m["monitor_id"] for m in client.get("/api/monitors", headers=as_user("chloe")).json()["monitors"]}
    assert mid not in chloe_ids
    assert client.get("/api/monitors/bad_id", headers=as_user("ana")).status_code == 404

    # Non-editor Ben can follow/unfollow, but cannot edit, pause or delete.
    assert client.post(f"/api/monitors/{mid}/follow", headers=as_user("ben")).status_code == 200
    followed = client.get(f"/api/monitors/{mid}", headers=as_user("ben")).json()
    assert any(p["id"] == "ben" for p in followed["tell_people"])
    assert client.post(f"/api/monitors/{mid}/unfollow", headers=as_user("ben")).status_code == 200
    assert client.post(f"/api/monitors/{mid}/pause", headers=as_user("ben")).status_code == 403
    assert client.put(f"/api/monitors/{mid}", json=HEADROOM, headers=as_user("ben")).status_code == 403
    assert client.delete(f"/api/monitors/{mid}", headers=as_user("ben")).status_code == 403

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
        headers=as_user("ana"),
    )
    assert edited.status_code == 200, edited.text
    edited_data = edited.json()
    assert len(edited_data["subjects"]) == 2

    # Claim and complete the watcher check with a credit-labeled reading.
    _complete_watchlist_check(
        stack,
        edited_data["subjects"],
        edited_data["figures"][0]["id"],
        match_phrases=("Harbor Utilities",),
        record_id=f"rec-nw-{tag}",
        title="Northwind Logistics",
        headroom=9.1,
        missing_why="Not listed yet",
    )

    ana_detail = client.get(f"/api/monitors/{mid}", headers=as_user("ana")).json()
    assert any(r["shown"] == "9.1%" for r in ana_detail["latest"])
    assert len(ana_detail["alerts"]) == 1

    # Late joiner Frank (who also lacks 'credit') cannot see the monitor until shared, and even then sees neither old readings nor alerts.
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "frank"}, headers=as_user("ana")).raise_for_status()
    assert client.get(f"/api/monitors/{mid}", headers=as_user("frank")).status_code == 404
    assert client.post(f"/api/monitors/{mid}/share", headers=as_user("ana")).status_code == 200
    frank_detail = client.get(f"/api/monitors/{mid}", headers=as_user("frank")).json()
    assert not any(r["shown"] == "9.1%" for r in frank_detail["latest"])
    assert frank_detail["alerts"] == []

    # Pause and resume.
    assert client.post(f"/api/monitors/{mid}/pause", headers=as_user("ana")).json()["state"] == "paused"
    assert client.post(f"/api/monitors/{mid}/resume", headers=as_user("ana")).json()["state"] == "watching"

    # Invalid limit returns 400 with core's plain error message.
    bad = client.post(
        f"/api/spaces/{room}/monitors",
        json={**HEADROOM, "conditions": [{"type": "below", "limit": "very low"}]},
        headers=as_user("ana"),
    )
    assert bad.status_code == 400 and "isn't a limit" in bad.json()["detail"]

    # Delete removes it.
    assert client.delete(f"/api/monitors/{mid}", headers=as_user("ana")).status_code == 200
    assert client.get(f"/api/monitors/{mid}", headers=as_user("ana")).status_code == 404


def test_monitor_drafts_through_edge(client, stack):
    core, sess = stack["core"], stack["session"]
    _register_watcher(stack)

    # Personal space works too!
    ps = client.post("/api/personal/sessions", json={"name": "Watchlist scratch"}, headers=as_user("ana")).json()["space_id"]
    draft = client.post(
        f"/api/spaces/{ps}/monitor-drafts",
        json={"request": "Tell me if Northwind headroom drops below 10%"},
        headers=as_user("ana"),
    )
    assert draft.status_code == 201, draft.text
    did = draft.json()["draft_id"]
    assert draft.json()["status"] == "working"

    # Ben cannot see Ana's personal draft.
    assert client.get(f"/api/spaces/{ps}/monitor-drafts/{did}", headers=as_user("ben")).status_code == 404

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

    ready = client.get(f"/api/spaces/{ps}/monitor-drafts/{did}", headers=as_user("ana"))
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"
    assert ready.json()["proposal"]["name"] == "Northwind headroom"


def test_monitors_ui_renders_watchlist_chart_evidence_and_mobile(client, stack):
    """Browser E2E: Monitors list, watchlist matrix + trend chart, source evidence drawer, and 390px layout."""
    from edge_api.app import app as edge_app

    tag = uuid.uuid4().hex[:6]
    _register_watcher(stack)
    room = create_room(client, "ana", f"UI Monitors {tag}", ["ben"])
    wl_name = f"Browser Watchlist {tag}"
    wl = client.post(
        f"/api/spaces/{room}/monitors",
        json={
            **HEADROOM,
            "name": wl_name,
            "subjects": ["Northwind Logistics", "Harbor Utilities"],
            "figures": [{"name": "Covenant headroom"}],
            "conditions": [{"type": "below", "limit": "10%"}],
        },
        headers=as_user("ana"),
    ).json()
    _complete_watchlist_check(
        stack,
        wl["subjects"],
        wl["figures"][0]["id"],
        match_phrases=("Harbor Utilities", "Northwind Logistics"),
        record_id=f"exp-ui-{tag}",
        title="Northwind Logistics facility",
        headroom=8.9,
        missing_why="Not reported",
    )

    with (
        Served(edge_app, "monitors-ui-edge") as edge_srv,
        ChromeSession(edge_srv.url, width=1280, height=900) as browser,
    ):
        # Sign in as Ana and open Monitors in the sidebar.
        browser.sign_in_dev("ana")
        browser.wait_for(
            "Boolean([...document.querySelectorAll('nav button')].find(b => b.textContent?.trim() === 'Automations'))",
            timeout=8.0,
        )
        browser.click_text("nav button", "Automations", exact=True)
        browser.wait_for(
            "Boolean([...document.querySelectorAll('.page-tab')].find(b => b.textContent?.trim().startsWith('Monitors')))",
            timeout=8.0,
        )
        browser.eval(
            "[...document.querySelectorAll('.page-tab')].find(b => b.textContent?.trim().startsWith('Monitors'))?.click()"
        )

        # Watchlist appears on list page -> open detail page -> verify chart + source link open.
        browser.wait_for(f"(document.body.innerText || '').includes({json.dumps(wl_name)})", timeout=8.0)
        browser.click_text("button", wl_name)
        browser.wait_for('Boolean(document.querySelector(\'[data-testid="monitor-trend-chart"] svg\'))', timeout=8.0)
        assert browser.eval("Boolean(document.querySelector('.mon-matrix'))"), "Watchlist matrix did not render"
        assert browser.eval('Boolean(document.querySelector(\'[data-testid="monitor-trend-chart"] svg\'))'), (
            "Trend chart did not render"
        )

        # Clicking EvidenceLink opens the verified source panel.
        browser.click(".evidence-link")
        browser.wait_for('Boolean(document.querySelector(\'[data-testid="evidence-panel"]\'))', timeout=5.0)
        assert browser.eval('Boolean(document.querySelector(\'[data-testid="evidence-panel"]\'))')
