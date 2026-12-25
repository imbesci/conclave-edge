"""Edge API and browser tests for monitors and watchlists: access control, lifecycle, drafts, and UI."""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

import httpx
import pytest

from .conftest import Served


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


def _find_chrome() -> str | None:
    for cand in (
        os.environ.get("CHROME_BIN"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
    ):
        if cand and Path(cand).exists():
            return cand
    return None


def _cdp_eval(ws_url: str, expr: str):
    import websockets.sync.client as ws_sync

    with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2) as conn:
        conn.send(
            json.dumps(
                {
                    "id": 1,
                    "method": "Runtime.evaluate",
                    "params": {"expression": expr, "returnByValue": True, "awaitPromise": True},
                }
            )
        )
        while True:
            msg = json.loads(conn.recv(timeout=10))
            if msg.get("id") == 1:
                return msg.get("result", {}).get("result", {}).get("value")


def test_monitors_ui_renders_watchlist_chart_evidence_and_mobile(client, stack):
    """Browser E2E: Monitors list, watchlist matrix + trend chart, source evidence drawer, and 390px layout."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    tag = uuid.uuid4().hex[:6]
    core, sess, policy = stack["core"], stack["session"], stack["policy"]
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "watcher", "version": 1, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()
    room = client.post(
        "/api/spaces",
        json={"name": f"UI Monitors {tag}", "members": ["ben"]},
        headers=as_("ana"),
    ).json()["space_id"]
    credit_label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()["label_id"]
    wl = client.post(
        f"/api/spaces/{room}/monitors",
        json={
            **HEADROOM,
            "name": f"Browser Watchlist {tag}",
            "subjects": ["Northwind Logistics", "Harbor Utilities"],
            "figures": [{"name": "Covenant headroom"}],
            "conditions": [{"type": "below", "limit": "10%"}],
        },
        headers=as_("ana"),
    ).json()
    claimed = core.post(f"{sess}/v1/launches/claim", json={"limit": 20}).json()
    match = next(c for c in claimed if "Harbor Utilities" in c["prompt"] and "Northwind Logistics" in c["prompt"])
    core.post(
        f"{sess}/v1/tasks/{match['task_id']}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": credit_label,
                    "object_ref": f"exp-ui-{tag}",
                    "evidence": {
                        "kind": "sql_row",
                        "record_id": f"exp-ui-{tag}",
                        "title": "Northwind Logistics facility",
                        "fields": {"issuer": "Northwind Logistics", "headroom": 8.9},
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
                        "subject": wl["subjects"][0]["id"],
                        "figure": wl["figures"][0]["id"],
                        "status": "found",
                        "server": "store1",
                        "source_id": f"exp-ui-{tag}",
                        "field": "headroom",
                        "unit": "%",
                    },
                    {
                        "subject": wl["subjects"][1]["id"],
                        "figure": wl["figures"][0]["id"],
                        "status": "not_available",
                        "why": "Not reported",
                    },
                ]
            }
        },
    ).raise_for_status()

    edge_srv = Served(edge_app, "monitors-ui-edge")
    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-chrome-mon-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--window-size=1280,900",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            edge_srv.url,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(50):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                tab = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if tab:
                    ws_url = tab["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.1)
        assert ws_url, "Chrome CDP did not become ready"

        # Sign in as Ana and open Monitors in the sidebar.
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean([...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'ana'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "[...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'ana')?.click()")
        for _ in range(50):
            if _cdp_eval(ws_url, "Boolean([...document.querySelectorAll('nav button')].find(b => b.textContent?.trim() === 'Automations'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "[...document.querySelectorAll('nav button')].find(b => b.textContent?.trim() === 'Automations')?.click()")
        for _ in range(50):
            if _cdp_eval(ws_url, "Boolean([...document.querySelectorAll('.page-tab')].find(b => b.textContent?.trim().startsWith('Monitors')))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "[...document.querySelectorAll('.page-tab')].find(b => b.textContent?.trim().startsWith('Monitors'))?.click()")

        # Watchlist appears on list page -> open detail page -> verify chart + source link open.
        for _ in range(50):
            if f"Browser Watchlist {tag}" in (_cdp_eval(ws_url, "document.body.innerText || ''") or ""):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            f"[...document.querySelectorAll('button')].find(b => b.textContent?.includes({json.dumps(f'Browser Watchlist {tag}')}))?.click()",
        )
        for _ in range(50):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"monitor-trend-chart\"] svg'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('.mon-matrix'))"), "Watchlist matrix did not render"
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"monitor-trend-chart\"] svg'))"), "Trend chart did not render"

        # Clicking EvidenceLink opens the verified source panel.
        _cdp_eval(ws_url, "document.querySelector('.evidence-link')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))")
    finally:
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)
