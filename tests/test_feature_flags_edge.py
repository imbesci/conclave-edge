"""Edge feature flags: /api/me payload, route guards, baseline chat/files safety (C1/H1), M1/M2/H6 security, and live WS push."""

from __future__ import annotations

import os
import time

import psycopg
import pytest


def _sql(q, *args):
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(q, args)


@pytest.fixture(scope="module")
def ff_users(stack):
    core = stack["core"]
    base = stack["session"]
    for g in ("ff_g1", "ff_g2"):
        core.post(f"{base}/v1/groups", json={"group_id": g, "display_name": g}).raise_for_status()
    for pid, groups in (
        ("ff_super", ["ff_g1"]),
        ("ff_plat", ["ff_g1"]),
        ("ff_owner", ["ff_g1"]),
        ("ff_user", ["ff_g1"]),
        ("ff_other", ["ff_g2"]),
    ):
        core.post(f"{base}/v1/principals", json={"principal_id": pid, "display_name": pid, "groups": groups}).raise_for_status()
    core.post(f"{base}/v1/roles", json={"principal_id": "ff_super", "role": "super_admin", "scope_id": "*"}).raise_for_status()
    core.post(f"{base}/v1/roles", json={"principal_id": "ff_plat", "role": "platform_admin", "scope_id": "*"}).raise_for_status()
    yield stack
    _sql("delete from feature_change_request")
    _sql("delete from feature_flag_rule")
    _sql(
        """update feature_flag
           set default_enabled = true, kill_switched = false, kill_reason = '', killed_by = null, killed_at = null,
               private_room_policy = null,
               owners = '[{"kind":"role","id":"platform_admin"}]'::jsonb,
               approval_policy = '{"enable_stages":[{"kind":"owner","label":"Feature owner"}],"disable_requires_approval":false,"allow_owner_self_approve":true,"reminder_hours":24,"ttl_hours":168}'::jsonb"""
    )
    _sql("update feature_flag_settings set private_room_policy = 'acting_user'")
    _sql("delete from principal_role where principal_id = 'ff_super'")
    from edge_api.routes.features import invalidate_feature_cache

    invalidate_feature_cache()


def test_edge_me_route_guards_temporal_approval_and_live_ws_push(ff_users, client):
    h_user = {"X-Conclave-User": "ff_user"}
    h_other = {"X-Conclave-User": "ff_other"}
    h_plat = {"X-Conclave-User": "ff_plat"}
    h_super = {"X-Conclave-User": "ff_super"}
    h_owner = {"X-Conclave-User": "ff_owner"}

    # 1. /api/me carries resolved features (all ON by default) and scenarios route works
    me = client.get("/api/me", headers=h_user).json()
    assert me["features"]["calculators"] is True
    assert client.get("/api/scenarios", headers=h_user).status_code == 200

    # H6: Regular user cannot read full governance catalog
    assert client.get("/api/features/catalog", headers=h_user).status_code == 403

    # 2. Configure named owner for calculators with 4-eyes approval so Temporal workflow approval triggers on re-enable
    r = client.put(
        "/api/features/calculators/governance",
        headers=h_super,
        json={
            "owners": [{"kind": "user", "id": "ff_owner"}],
            "approval_policy": {
                "enable_stages": [{"kind": "owner", "label": "Calculator owner"}],
                "disable_requires_approval": False,
                "allow_owner_self_approve": False,
                "reminder_hours": 24,
                "ttl_hours": 168,
            },
        },
    )
    assert r.status_code == 200, r.text

    # 3. Open live /api/me/live WebSocket for ff_user and disable calculators
    received: list[dict] = []
    with client.websocket_connect("/api/me/live?as=ff_user") as ws:
        initial = ws.receive_json()
        assert initial["type"] == "changed"

        dis = client.post(
            "/api/feature-requests",
            headers=h_plat,
            json={"feature_key": "calculators", "action": "disable", "reason": "Turn off"},
        )
        assert dis.status_code == 201 and dis.json()["applied"] is True, dis.text

        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            msg = ws.receive_json()
            received.append(msg)
            if "features" in (msg.get("what") or []):
                break

    feat_events = [m for m in received if "features" in (m.get("what") or [])]
    assert feat_events, f"expected live features event, got {received}"
    assert feat_events[-1]["features"]["calculators"] is False

    # Route guard immediately rejects disabled feature — even if caller spoofs ?space_id=div-credit (M1)!
    assert client.get("/api/scenarios", headers=h_user).status_code == 403
    assert client.get("/api/scenarios?space_id=div-credit", headers=h_user).status_code == 403

    # 4. Request re-enable -> launches Temporal workflow via agents-api -> owner approves -> applied synchronously (M7)!
    req = client.post(
        "/api/feature-requests",
        headers=h_plat,
        json={"feature_key": "calculators", "action": "enable", "reason": "Ready for rollout"},
    )
    assert req.status_code == 201 and req.json()["applied"] is False, req.text
    rid = req.json()["request"]["request_id"]
    assert rid in ff_users["agents_seen"].get("feature_workflows", [])

    dec = client.post(
        f"/api/feature-requests/{rid}/decide",
        headers=h_owner,
        json={"allow": True, "reason": "Looks good"},
    )
    assert dec.status_code == 200 and dec.json()["applied"] is True, dec.text
    assert rid in ff_users["agents_seen"].get("feature_signals", [])
    assert client.get("/api/scenarios", headers=h_user).status_code == 200

    # 5. C1 & H1 regression check: disabling document_review and data_rooms must NEVER break baseline chat or room files!
    room = client.post("/api/spaces", headers=h_user, json={"name": "Baseline Safety", "members": []}).json()
    sid = room["space_id"]

    # M2: Non-member cannot query GET /api/features?space_id=<private room>
    assert client.get(f"/api/features?space_id={sid}", headers=h_other).status_code == 404

    client.post(
        "/api/feature-requests",
        headers=h_plat,
        json={"feature_key": "document_review", "action": "disable", "reason": "Test C1"},
    ).raise_for_status()
    client.post(
        "/api/feature-requests",
        headers=h_plat,
        json={"feature_key": "data_rooms", "action": "disable", "reason": "Test H1"},
    ).raise_for_status()

    # Baseline chat /send, /address, and room /files MUST continue returning 200/201!
    addr = client.post(f"/api/spaces/{sid}/address", headers=h_user, json={"text": "hello", "to": "people"})
    assert addr.status_code == 200, addr.text
    sent = client.post(f"/api/spaces/{sid}/send", headers=h_user, json={"text": "still works!", "to": "people"})
    assert sent.status_code == 201, sent.text
    files = client.get(f"/api/spaces/{sid}/files", headers=h_user)
    assert files.status_code == 200, files.text

    # Meanwhile actual grid & review endpoints ARE properly blocked with 403!
    assert client.get("/api/grids", headers=h_user).status_code == 403
    assert client.get(f"/api/spaces/{sid}/artifacts/art_fake/reviews", headers=h_user).status_code == 403


def test_chrome_admin_features_kill_modal_and_instant_sidebar_toggle(ff_users, client):
    """Browser E2E: Admin -> Platform -> Features renders, kill modal Cancel does NOT kill (H5),
    confirming kill hides Calculators from sidebar instantaneously without reload, and Lift kill restores it."""
    import json
    import shutil
    import socket
    import subprocess
    import tempfile
    from pathlib import Path

    import httpx
    from edge_api.app import app as edge_app
    from edge_api.routes.features import invalidate_feature_cache
    from websockets.sync.client import connect as ws_connect

    from tests.conftest import Served

    chrome = next(
        (
            p
            for p in (
                os.environ.get("CHROME_BIN"),
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                shutil.which("google-chrome"),
                shutil.which("chromium"),
            )
            if p and Path(p).exists()
        ),
        None,
    )
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    # Reset flags cleanly before launching Chrome
    _sql("delete from feature_change_request")
    _sql("delete from feature_flag_rule")
    _sql(
        """update feature_flag
           set default_enabled = true, kill_switched = false, kill_reason = '', killed_by = null, killed_at = null,
               private_room_policy = null,
               owners = '[{"kind":"role","id":"platform_admin"}]'::jsonb,
               approval_policy = '{"enable_stages":[{"kind":"owner","label":"Feature owner"}],"disable_requires_approval":false,"allow_owner_self_approve":true,"reminder_hours":24,"ttl_hours":168}'::jsonb"""
    )
    invalidate_feature_cache()

    edge_srv = Served(edge_app, "edge-ff-chrome")
    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-ff-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1280,860",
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
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        with ws_connect(ws_url, max_size=8_000_000) as cdp:
            seq = [0]

            def ev(expr: str):
                seq[0] += 1
                cid = seq[0]
                cdp.send(json.dumps({"id": cid, "method": "Runtime.evaluate", "params": {"expression": expr, "returnByValue": True}}))
                while True:
                    msg = json.loads(cdp.recv())
                    if msg.get("id") == cid:
                        return msg.get("result", {}).get("result", {}).get("value")

            def wait(expr: str, secs: float = 8.0) -> bool:
                end = time.monotonic() + secs
                while time.monotonic() < end:
                    if ev(expr):
                        return True
                    time.sleep(0.15)
                return False

            # 1. Sign in as frank (platform_admin)
            assert wait("Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'frank')")
            ev("Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'frank')?.click()")

            # 2. Verify Calculators is initially shown in sidebar, then open Admin -> Platform -> Features
            assert wait("Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.trim() === 'Calculators')")
            assert wait("Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.includes('Admin config'))")
            ev("Array.from(document.querySelectorAll('nav.nav button')).find(b => b.textContent.includes('Admin config'))?.click()")
            assert wait("Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.trim() === 'Platform')")
            ev("Array.from(document.querySelectorAll('.page-tab')).find(b => b.textContent.trim() === 'Platform')?.click()")
            assert wait("Array.from(document.querySelectorAll('.admin-parts button')).some(b => b.textContent.trim() === 'Features')")
            ev("Array.from(document.querySelectorAll('.admin-parts button')).find(b => b.textContent.trim() === 'Features')?.click()")

            # Wait for Calculators card to render
            assert wait("Boolean([...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('Calculators')))")

            # 3. H5: Click Kill -> in-app modal opens -> Cancel -> Calculators MUST stay visible & NOT killed!
            ev(
                """(() => {
                  const card = [...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('calculators'));
                  const btn = [...(card?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === 'Kill');
                  btn?.click();
                })()"""
            )
            assert wait("Boolean(document.querySelector('[role=\"dialog\"][aria-label*=\"Emergency kill switch\"]'))")
            ev("Array.from(document.querySelectorAll('[role=\"dialog\"] button')).find(b => b.textContent.trim() === 'Cancel')?.click()")
            assert wait("!document.querySelector('[role=\"dialog\"][aria-label*=\"Emergency kill switch\"]')")
            time.sleep(0.3)
            assert ev("Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.trim() === 'Calculators')"), (
                "H5 regression: cancelling kill modal still killed Calculators!"
            )

            # 4. Click Kill again -> submit in-app modal -> Calculators disappears from sidebar INSTANTLY (no reload)!
            ev(
                """(() => {
                  const card = [...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('calculators'));
                  const btn = [...(card?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === 'Kill');
                  btn?.click();
                })()"""
            )
            assert wait("Boolean(document.querySelector('[role=\"dialog\"][aria-label*=\"Emergency kill switch\"]'))")
            ev(
                """(() => {
                  const btn = Array.from(document.querySelectorAll('[role="dialog"] button')).find(b => b.textContent.includes('Activate kill switch'));
                  btn?.click();
                })()"""
            )
            assert wait("!Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.trim() === 'Calculators')"), (
                "Calculators should vanish from sidebar instantaneously after kill switch"
            )

            # 5. Click Lift kill -> confirm in-app dialog -> Calculators reappears INSTANTLY!
            assert wait(
                """Boolean((() => {
                  const card = [...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('calculators'));
                  return [...(card?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === 'Lift kill');
                })())"""
            )
            ev(
                """(() => {
                  const card = [...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('calculators'));
                  const btn = [...(card?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === 'Lift kill');
                  btn?.click();
                })()"""
            )
            assert wait("Boolean(document.querySelector('[data-testid=\"conclave-confirm\"]'))")
            ev("Array.from(document.querySelectorAll('[data-testid=\"conclave-confirm\"] button')).find(b => b.textContent.includes('Lift kill switch'))?.click()")
            assert wait("Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.trim() === 'Calculators')"), (
                "Calculators should reappear in sidebar instantaneously after lifting kill switch"
            )
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        edge_srv.stop()
        shutil.rmtree(user_dir, ignore_errors=True)
        _sql("delete from feature_change_request")
        _sql("delete from feature_flag_rule")
        _sql(
            """update feature_flag
               set default_enabled = true, kill_switched = false, kill_reason = '', killed_by = null, killed_at = null,
                   private_room_policy = null"""
        )
        invalidate_feature_cache()
