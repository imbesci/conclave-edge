"""Edge feature flags: /api/me payload, route guards, baseline chat/files safety (C1/H1), M1/M2/H6 security, and live WS push."""

from __future__ import annotations

import json
import os
import time

import psycopg
import pytest

from .browser_driver import ChromeSession
from .conftest import Served
from .helpers import as_user, create_room

_DEFAULT_POLICY_SQL = (
    """update feature_flag
       set default_enabled = true, kill_switched = false, kill_reason = '', killed_by = null, killed_at = null,
           private_room_policy = null,
           owners = '[{"kind":"role","id":"platform_admin"}]'::jsonb,
           approval_policy = '{"enable_stages":[{"kind":"owner","label":"Feature owner"}],"disable_requires_approval":false,"allow_owner_self_approve":true,"reminder_hours":24,"ttl_hours":168}'::jsonb"""
)


def _sql(q: str, *args) -> None:
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(q, args)


def _default_private_room_policy() -> None:
    """The firm's private-room policy is one of core's platform settings, which are only ever added to: going back to
    the default is a new version of them."""
    from psycopg.rows import dict_row
    from session_svc.config_common import append_platform_config, latest_platform_config, lock_platform_config

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], row_factory=dict_row) as conn:
        lock_platform_config(conn)
        if latest_platform_config(conn)["feature_private_room_policy"] != "acting_user":
            append_platform_config(
                conn, {"feature_private_room_policy": "acting_user"}, changed_by="system", reason="test reset"
            )


def _reset_flags(*, full: bool = False) -> None:
    from edge_api.routes.features import invalidate_feature_cache

    _sql("delete from feature_change_request")
    _sql("delete from feature_flag_rule")
    _sql(_DEFAULT_POLICY_SQL)
    if full:
        _default_private_room_policy()
        _sql("delete from principal_role where principal_id = 'ff_super'")
    invalidate_feature_cache()


@pytest.fixture(scope="module")
def ff_users(stack):
    core, base = stack["core"], stack["session"]
    for g in ("ff_g1", "ff_g2"):
        core.post(f"{base}/v1/groups", json={"group_id": g, "display_name": g}).raise_for_status()
    for pid, groups in (
        ("ff_super", ["ff_g1"]),
        ("ff_plat", ["ff_g1"]),
        ("ff_owner", ["ff_g1"]),
        ("ff_user", ["ff_g1"]),
        ("ff_other", ["ff_g2"]),
    ):
        core.post(
            f"{base}/v1/principals", json={"principal_id": pid, "display_name": pid, "groups": groups}
        ).raise_for_status()
    for pid, role in (("ff_super", "super_admin"), ("ff_plat", "platform_admin")):
        core.post(f"{base}/v1/roles", json={"principal_id": pid, "role": role, "scope_id": "*"}).raise_for_status()
    yield stack
    _reset_flags(full=True)


def test_edge_me_route_guards_temporal_approval_and_live_ws_push(ff_users, client):
    h_user, h_other = as_user("ff_user"), as_user("ff_other")
    h_plat, h_super, h_owner = as_user("ff_plat"), as_user("ff_super"), as_user("ff_owner")

    # 1. /api/me carries resolved features (all ON by default) and scenarios route works
    me = client.get("/api/me", headers=h_user).json()
    assert me["features"]["calculators"] is True
    assert client.get("/api/scenarios", headers=h_user).status_code == 200

    # H6: Regular user cannot read full governance catalog
    assert client.get("/api/features/catalog", headers=h_user).status_code == 403

    # 2. Configure named owner for calculators with 4-eyes approval so re-enabling needs an approval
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
        assert ws.receive_json()["type"] == "changed"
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

    # 4. Request re-enable -> owner approves -> applied synchronously (M7)!
    req = client.post(
        "/api/feature-requests",
        headers=h_plat,
        json={"feature_key": "calculators", "action": "enable", "reason": "Ready for rollout"},
    )
    assert req.status_code == 201 and req.json()["applied"] is False, req.text
    rid = req.json()["request"]["request_id"]

    dec = client.post(
        f"/api/feature-requests/{rid}/decide",
        headers=h_owner,
        json={"allow": True, "reason": "Looks good"},
    )
    assert dec.status_code == 200 and dec.json()["applied"] is True, dec.text
    assert client.get("/api/scenarios", headers=h_user).status_code == 200

    # 5. C1 & H1 regression check: disabling document_review and data_rooms must NEVER break baseline chat or room files!
    sid = create_room(client, "ff_user", "Baseline Safety")

    # M2: Non-member cannot query GET /api/features?space_id=<private room>
    assert client.get(f"/api/features?space_id={sid}", headers=h_other).status_code == 404

    for key, reason in (("document_review", "Test C1"), ("data_rooms", "Test H1")):
        client.post(
            "/api/feature-requests",
            headers=h_plat,
            json={"feature_key": key, "action": "disable", "reason": reason},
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
    from edge_api.app import app as edge_app

    _reset_flags()
    has_calc_js = "Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.trim() === 'Calculators')"
    kill_dialog_js = 'Boolean(document.querySelector(\'[role="dialog"][aria-label*="Emergency kill switch"]\'))'

    def card_btn_js(label: str) -> str:
        return (
            "(() => {"
            "const card = [...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('calculators'));"
            f"return [...(card?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === {json.dumps(label)});"
            "})()"
        )

    try:
        with (
            Served(edge_app, "edge-ff-chrome") as edge_srv,
            ChromeSession(edge_srv.url, width=1280, height=860) as browser,
        ):
            # 1. Sign in as frank (platform_admin)
            browser.sign_in_dev("frank")

            # 2. Verify Calculators is initially shown in sidebar, then open Admin -> Platform -> Features
            browser.wait_for(has_calc_js, timeout=8.0)
            browser.wait_for(
                "Array.from(document.querySelectorAll('nav.nav button')).some(b => b.textContent.includes('Admin config'))",
                timeout=8.0,
            )
            browser.click_text("nav.nav button", "Admin config")
            browser.wait_for(
                "Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.trim() === 'Platform')",
                timeout=8.0,
            )
            browser.click_text(".page-tab", "Platform", exact=True)
            browser.wait_for(
                "Array.from(document.querySelectorAll('.admin-parts button')).some(b => b.textContent.trim() === 'Features')",
                timeout=8.0,
            )
            browser.click_text(".admin-parts button", "Features", exact=True)
            browser.wait_for(
                "Boolean([...document.querySelectorAll('.policy-card')].find(c => c.innerText.includes('Calculators')))",
                timeout=8.0,
            )

            # 3. H5: Click Kill -> in-app modal opens -> Cancel -> Calculators MUST stay visible & NOT killed!
            browser.eval(f"{card_btn_js('Kill')}?.click()")
            browser.wait_for(kill_dialog_js, timeout=8.0)
            browser.click_text('[role="dialog"] button', "Cancel", exact=True)
            browser.wait_for(f"!({kill_dialog_js})", timeout=8.0)
            time.sleep(0.3)
            assert browser.eval(has_calc_js), "H5 regression: cancelling kill modal still killed Calculators!"

            # 4. Click Kill again -> submit in-app modal -> Calculators disappears from sidebar INSTANTLY (no reload)!
            browser.eval(f"{card_btn_js('Kill')}?.click()")
            browser.wait_for(kill_dialog_js, timeout=8.0)
            browser.click_text('[role="dialog"] button', "Activate kill switch")
            browser.wait_for(
                f"!({has_calc_js})",
                timeout=8.0,
                desc="Calculators should vanish from sidebar instantaneously after kill switch",
            )

            # 5. Click Lift kill -> confirm in-app dialog -> Calculators reappears INSTANTLY!
            browser.wait_for(f"Boolean({card_btn_js('Lift kill')})", timeout=8.0)
            browser.eval(f"{card_btn_js('Lift kill')}?.click()")
            browser.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-confirm"]\'))', timeout=8.0)
            browser.click_text('[data-testid="conclave-confirm"] button', "Lift kill switch")
            browser.wait_for(
                has_calc_js,
                timeout=8.0,
                desc="Calculators should reappear in sidebar instantaneously after lifting kill switch",
            )
    finally:
        _reset_flags()


def test_edge_whole_feature_route_guards_comprehensive(ff_users, client):
    """Verify every newly added and consolidated whole-feature flag cleanly gates its edge-api routes."""
    h_user, h_plat = as_user("ff_user"), as_user("ff_plat")
    sid = create_room(client, "ff_user", "Edge Whole Flags Room")

    checks = [
        ("memory", "GET", "/api/memories"),
        ("office_deliverables", "GET", "/api/slide-packs"),
        ("redacted_releases", "GET", "/api/releases"),
        ("skills", "GET", "/api/skills"),
        ("monitors", "GET", "/api/monitors"),
        ("workflows", "GET", "/api/workflows"),
        ("microsoft_teams", "GET", "/api/channel-bindings"),
        ("sandbox_python", "POST", f"/api/spaces/{sid}/python-session/reset"),
    ]
    try:
        for flag_key, method, path in checks:
            r_kill = client.post(
                f"/api/features/{flag_key}/kill",
                headers=h_plat,
                json={"killed": True, "reason": f"Test {flag_key}"},
            )
            assert r_kill.status_code == 200, f"failed killing {flag_key}: {r_kill.text}"
            resp = client.request(method, path, headers=h_user)
            assert resp.status_code == 403, f"expected 403 on {method} {path} when {flag_key} killed, got {resp.status_code}"
            client.post(
                f"/api/features/{flag_key}/kill",
                headers=h_plat,
                json={"killed": False, "reason": f"Restore {flag_key}"},
            ).raise_for_status()
    finally:
        _reset_flags()
