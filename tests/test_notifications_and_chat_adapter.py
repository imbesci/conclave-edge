"""Integration tests for edge-api notifications, live personal stream, and the Slack/Teams chat adapter."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import time
import uuid
from contextlib import contextmanager
from urllib.parse import urlencode

import httpx
import jwt
import pytest
from chat_adapter.app import create_app as create_chat_app
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from edge_api.auth import reset_auth
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from .conftest import Served


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _run_job_until_drained(name: str) -> None:
    from session_svc.app import db
    from session_svc.jobs import run_job

    for _ in range(25):
        res = run_job(db, name)
        if res is None:
            time.sleep(0.05)
            continue
        if not res:
            return


def _drain_core_events() -> None:
    _run_job_until_drained("notification-events")


def _fanout_core() -> None:
    from session_svc.app import db

    _run_job_until_drained("notification-events")
    _run_job_until_drained("notification-fanout")
    with db.tx() as conn:
        conn.execute("update notification_delivery set next_attempt_at = now() where status = 'queued'")


def _slack_headers(secret: str, raw_body: bytes, ts: int | None = None) -> dict[str, str]:
    stamp = str(int(time.time()) if ts is None else ts)
    sig = "v0=" + hmac.new(secret.encode(), f"v0:{stamp}:".encode() + raw_body, hashlib.sha256).hexdigest()
    return {"X-Slack-Request-Timestamp": stamp, "X-Slack-Signature": sig}


@contextmanager
def _env(overrides: dict[str, str | None]):
    saved = {k: os.environ.get(k) for k in overrides}
    try:
        for k, v in overrides.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        yield
    finally:
        for k, prev in saved.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev


# ------------------------------------------------------------------ edge-api notifications & read state


def test_room_read_state_respects_membership_epochs_labels_and_mute(client, stack):
    core, policy = stack["core"], stack["policy"]
    _drain_core_events()  # on an empty database a reader of events starts at its first run

    # Create a private room with Ana & Ben (Chloe is outside; later Chloe joins in a new epoch).
    room = client.post("/api/spaces", json={"name": "Notify Room", "members": ["ben"]}, headers=as_("ana"))
    assert room.status_code == 201, room.text
    sid = room.json()["space_id"]

    # Non-member cannot set read state (404, never 403).
    assert client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("chloe")).status_code == 404

    # Mark Ben caught up first, then Ana mentions Ben.
    assert client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("ben")).status_code == 200
    msg = client.post(f"/api/spaces/{sid}/messages", json={"text": "@ben please review Q4"}, headers=as_("ana"))
    assert msg.status_code == 201
    mid = msg.json()["message_id"]
    _drain_core_events()

    # Restricted message labeled deal-falcon (Ana has deal-falcon; Ben does NOT).
    deal_label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["deal-falcon"]}).json()["label_id"]
    from session_svc.app import db

    with db.tx() as conn:
        conn.execute(
            """insert into message (message_id, space_id, epoch, author, kind, body, label_ids)
               select %s, space_id, current_epoch, 'ana', 'chat', %s::jsonb, %s
               from space where space_id = %s""",
            (f"msg_{uuid.uuid4().hex[:12]}", json.dumps({"text": "@ben hidden deal"}), [deal_label], sid),
        )
    _drain_core_events()

    # Ben's unread count must be 1 (only the readable message), never counting the deal-falcon message!
    unread_ben = client.get("/api/unread", headers=as_("ben")).json()
    rm_ben = next(r for r in unread_ben["rooms"] if r["space_id"] == sid)
    assert rm_ben["unread"] == 1
    assert rm_ben["mentions"] == 1

    # Notifications list shows the mention for Ben (and not the deal-falcon one).
    ntfs = client.get("/api/notifications", params={"unread": "true"}, headers=as_("ben")).json()
    mention_rows = [n for n in ntfs["items"] if n["space_id"] == sid and n["kind"] == "mention"]
    assert len(mention_rows) == 1
    assert "please review Q4" in mention_rows[0]["body"]

    # Muting the room keeps mentions counting.
    muted = client.post(f"/api/spaces/{sid}/read-state", json={"muted": True}, headers=as_("ben")).json()
    assert muted["muted"] is True and muted["mentions"] == 1

    # Reading up to mid clears unread, mention count, and the mention notification.
    read_res = client.post(
        f"/api/spaces/{sid}/read-state", json={"message_id": mid}, headers=as_("ben")
    ).json()
    assert read_res["unread"] == 0 and read_res["mentions"] == 0

    # Mark room unread sets marked_unread = true.
    mu = client.post(f"/api/spaces/{sid}/read-state", json={"unread": True}, headers=as_("ben")).json()
    assert mu["marked_unread"] is True

    # Invite Chloe later: pre-join messages from earlier epoch must NOT be counted as unread for Chloe.
    assert client.post(f"/api/spaces/{sid}/members", json={"principal_id": "chloe"}, headers=as_("ana")).status_code == 200
    unread_chloe = client.get("/api/unread", headers=as_("chloe")).json()
    assert not any(r["space_id"] == sid and r["unread"] > 0 for r in unread_chloe["rooms"])


def test_notification_actions_brief_settings_push_unsubscribe_and_admin(client, stack):
    core, sess = stack["core"], stack["session"]

    # Without VAPID key, push is hidden in settings.
    with _env({"CONCLAVE_VAPID_PRIVATE_KEY": None, "CONCLAVE_VAPID_SUBJECT": None}):
        s0 = client.get("/api/notification-settings", headers=as_("ben")).json()
        assert s0["push_key"] is None
        assert all(c["id"] != "push" for c in s0["channels"])

    # Settings: time_zone only_if_unset, quiet hours, morning brief schedule.
    saved = client.put(
        "/api/notification-settings",
        json={
            "time_zone": "America/New_York",
            "only_if_unset": True,
            "quiet_enabled": True,
            "quiet_start": "20:00",
            "quiet_end": "07:30",
            "urgent_in_quiet": True,
            "brief_enabled": True,
            "brief_time": "08:15",
            "brief_days": [1, 2, 3, 4, 5],
            "brief_when_empty": "short",
        },
        headers=as_("ben"),
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["time_zone"] == "America/New_York"
    assert saved.json()["brief_enabled"] is True

    # only_if_unset does not overwrite an existing time zone.
    s2 = client.put(
        "/api/notification-settings",
        json={"time_zone": "Europe/London", "only_if_unset": True},
        headers=as_("ben"),
    ).json()
    assert s2["time_zone"] == "America/New_York"

    # With VAPID configured, push_key is exposed and subscribe/remove work.
    priv_key = ec.generate_private_key(ec.SECP256R1())
    import base64

    vapid_priv = base64.urlsafe_b64encode(
        priv_key.private_numbers().private_value.to_bytes(32, "big")
    ).rstrip(b"=").decode()
    dev_key = ec.generate_private_key(ec.SECP256R1())
    from cryptography.hazmat.primitives import serialization

    p256dh = base64.urlsafe_b64encode(
        dev_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    ).rstrip(b"=").decode()
    auth_b64 = base64.urlsafe_b64encode(b"0123456789abcdef").rstrip(b"=").decode()
    with _env(
        {
            "CONCLAVE_VAPID_PRIVATE_KEY": vapid_priv,
            "CONCLAVE_VAPID_SUBJECT": "mailto:it@firm.example",
        }
    ):
        sp = client.get("/api/notification-settings", headers=as_("ben")).json()
        assert sp["push_key"] is not None
        sub = client.post(
            "/api/push-subscriptions",
            json={
                "endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1",
                "p256dh": p256dh,
                "auth": auth_b64,
                "device": "Chrome",
            },
            headers=as_("ben"),
        )
        assert sub.status_code == 201, sub.text
        rem = client.post(
            "/api/push-subscriptions/remove",
            json={"endpoint": "https://fcm.googleapis.com/fcm/send/test-sub-1"},
            headers=as_("ben"),
        )
        assert rem.status_code == 200 and rem.json()["removed"] == 1

    # Morning brief endpoint works and returns headline + sections.
    brief = client.get("/api/morning-brief", headers=as_("ben"))
    assert brief.status_code == 200 and "headline" in brief.json() and "sections" in brief.json()

    # Opening an already-decided approval settles its notification.
    room = client.post("/api/spaces", json={"name": "Settle Room", "members": ["ben"]}, headers=as_("ana")).json()
    run = client.post(
        f"/api/spaces/{room['space_id']}/runs",
        json={"prompt": "Send email"},
        headers=as_("ana"),
    ).json()
    apr = core.post(
        f"{sess}/v1/approvals",
        json={
            "task_id": run["task_id"],
            "tool": "actions.email_send",
            "args_digest": "d-edge-settle-1",
            "summary": {"action": "Send email", "to": ["c@example.com"], "subject": "Hi"},
        },
    ).json()["approval_id"]
    _drain_core_events()
    # Ana decides the approval, then opening via mark(approval_id) settles it even without another drain!
    assert client.post(f"/api/approvals/{apr}", json={"allow": True}, headers=as_("ana")).status_code == 200
    assert (
        client.post("/api/notifications/mark", json={"approval_id": apr, "action": "read"}, headers=as_("ana")).status_code
        == 200
    )
    ntfs_ana = client.get("/api/notifications", headers=as_("ana")).json()["items"]
    waiting = next(n for n in ntfs_ana if n["link"] == f"/inbox/{apr}" and n["kind"] == "approval.waiting")
    assert waiting["read"] is True and "Approved" in waiting["settled"]

    # One-click email unsubscribe: GET returns confirmation form without mutating; POST unsubscribes without auth!
    from session_svc.app import db
    from session_svc.notify_delivery import unsubscribe_link

    with _env({"CONCLAVE_PUBLIC_URL": "https://conclave.firm.example"}), db.tx() as conn:
        link = unsubscribe_link(conn, "ben", "brief")
    tok = link.split("t=")[1]
    # Enable email in brief_channels first
    client.put(
        "/api/notification-settings",
        json={"brief_enabled": True, "brief_channels": ["email"]},
        headers=as_("ben"),
    )
    get_page = client.get(f"/api/notifications/unsubscribe?t={tok}")
    assert get_page.status_code == 200 and "<form" in get_page.text
    # Still subscribed after GET!
    assert "email" in client.get("/api/notification-settings", headers=as_("ben")).json()["brief_channels"]
    # POST with RFC 8058 body (no user header!) unsubscribes.
    post_res = client.post(
        f"/api/notifications/unsubscribe?t={tok}",
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
    )
    assert post_res.status_code == 200 and post_res.json() == {"what": "brief"}
    assert "email" not in client.get("/api/notification-settings", headers=as_("ben")).json()["brief_channels"]

    # Admin notification channels: regular user 403, compliance admin read-only, platform admin can edit.
    assert client.get("/api/notification-channels", headers=as_("ben")).status_code == 403
    comp_get = client.get("/api/notification-channels", headers=as_("elena"))
    assert comp_get.status_code == 200 and comp_get.json()["can_edit"] is False
    assert (
        client.patch("/api/notification-channels/email", json={"enabled": False}, headers=as_("elena")).status_code
        == 403
    )
    plat_get = client.get("/api/notification-channels", headers=as_("frank"))
    assert plat_get.status_code == 200 and plat_get.json()["can_edit"] is True
    patched = client.patch(
        "/api/notification-channels/email", json={"allow_body": True}, headers=as_("frank")
    )
    assert patched.status_code == 200
    assert next(c for c in patched.json()["channels"] if c["channel"] == "email")["allow_body"] is True
    # Reset back to default
    client.patch("/api/notification-channels/email", json={"allow_body": False}, headers=as_("frank"))


def test_me_live_websocket_auth_updates_and_revocation(client, stack):
    # Bad origin rejected with 4403 before accept.
    with (
        pytest.raises(WebSocketDisconnect) as exc_origin,
        client.websocket_connect("/api/me/live?as=ben", headers={"origin": "https://evil.example"}),
    ):
        pass
    assert exc_origin.value.code == 4403

    # Missing user closes with 4401 (after non-sensitive subprotocol accept so browsers see 4401 not 1006).
    with client.websocket_connect("/api/me/live") as ws, pytest.raises(WebSocketDisconnect) as exc_unauth:
        ws.receive_json()
    assert exc_unauth.value.code == 4401

    room = client.post("/api/spaces", json={"name": "Live Room", "members": ["ben"]}, headers=as_("ana")).json()
    sid = room["space_id"]
    client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("ben"))

    with client.websocket_connect("/api/me/live?as=ben") as ws:
        first = ws.receive_json()
        assert first["type"] == "changed" and first["what"] == ["all"] and "unread" in first
        # Ana posts a message -> Ben's personal live stream pushes updated room unread count!
        client.post(f"/api/spaces/{sid}/messages", json={"text": "@ben live ping"}, headers=as_("ana"))
        updated = None
        for _ in range(5):
            frame = ws.receive_json()
            rooms = (frame.get("unread") or {}).get("rooms") or []
            hit = next((r for r in rooms if r["space_id"] == sid and r["unread"] >= 1), None)
            if hit:
                updated = hit
                break
        assert updated is not None and updated["unread"] >= 1

    # Entra expired JWT closes /api/me/live with 4401!
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk.update({"kid": "live-k1", "use": "sig", "alg": "RS256"})
    jwks_app = FastAPI()

    @jwks_app.get("/keys")
    def _keys():
        return {"keys": [pub_jwk]}

    jwks_srv = Served(jwks_app, "jwks-live")
    now = int(time.time())
    tok = jwt.encode(
        {
            "sub": "sub-ben-live",
            "oid": "oid-ben-live",
            "tid": "t-live",
            "iss": "https://login.microsoftonline.com/t-live/v2.0",
            "aud": "api://conclave-edge",
            "preferred_username": "ben@firm.example",
            "name": "Ben Okafor",
            "groups": ["research", "credit"],
            "iat": now - 10,
            "nbf": now - 10,
            "exp": now + 2,
        },
        priv,
        algorithm="RS256",
        headers={"kid": "live-k1"},
    )
    try:
        with _env(
            {
                "CONCLAVE_EDGE_AUTH": "entra",
                "CONCLAVE_ENTRA_TENANT_ID": "t-live",
                "CONCLAVE_ENTRA_AUDIENCE": "api://conclave-edge",
                "CONCLAVE_ENTRA_JWKS_URL": f"{jwks_srv.url}/keys",
                "CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP": "1",
                "CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS": "0",
                "CONCLAVE_EMAIL_DOMAIN": "firm.example",
            }
        ):
            reset_auth()
            # Query-string bearer token is never accepted on WebSockets.
            with (
                client.websocket_connect(f"/api/me/live?access_token={tok}") as bad_ws,
                pytest.raises(WebSocketDisconnect) as exc_qs,
            ):
                bad_ws.receive_json()
            assert exc_qs.value.code == 4401

            with client.websocket_connect(
                "/api/me/live",
                subprotocols=["conclave-v1", f"conclave-bearer.{tok}"],
            ) as ws:
                assert ws.receive_json()["type"] == "changed"
                with pytest.raises(WebSocketDisconnect) as exc_exp:
                    for _ in range(10):
                        ws.receive_json()
                assert exc_exp.value.code == 4401
    finally:
        reset_auth()


# ------------------------------------------------------------------ chat-adapter: off without credentials


def test_chat_adapter_is_off_without_credentials(stack):
    with _env(
        {
            "CONCLAVE_SLACK_BOT_TOKEN": None,
            "CONCLAVE_SLACK_SIGNING_SECRET": None,
            "CONCLAVE_TEAMS_APP_ID": None,
            "CONCLAVE_TEAMS_APP_PASSWORD": None,
        }
    ):
        app = create_chat_app(session_url=stack["session"], start_loops=False)
        tc = TestClient(app)
        assert tc.get("/healthz").json() == {"ok": True, "slack": False, "teams": False}
        assert tc.post("/slack/events", json={"type": "url_verification", "challenge": "x"}).status_code == 404
        assert tc.post("/slack/interactions", content="payload={}").status_code == 404
        assert tc.post("/teams/messages", json={"type": "message"}).status_code == 404


# ------------------------------------------------------------------ Slack adapter vs fake Slack server


async def test_slack_adapter_end_to_end_against_fake_slack_server(client, stack):
    core, sess = stack["core"], stack["session"]
    secret = "slack-test-signing-secret"
    slack_calls: list[tuple[str, dict]] = []
    rate_limit_once = {"hit": False}

    fake_slack = FastAPI()

    @fake_slack.post("/auth.test")
    def auth_test():
        return {"ok": True, "team_id": "T_FIRM", "team": "Firm Workspace", "user_id": "U_BOT", "user": "conclave"}

    @fake_slack.get("/users.info")
    def users_info(user: str):
        return {"ok": True, "user": {"id": user, "profile": {"display_name": f"Slack {user}"}}}

    @fake_slack.post("/chat.postMessage")
    async def post_message(req: Request):
        body = await req.json()
        slack_calls.append(("chat.postMessage", body))
        if rate_limit_once["hit"]:
            rate_limit_once["hit"] = False
            return JSONResponse({"ok": False, "error": "ratelimited"}, status_code=429, headers={"Retry-After": "0"})
        return {"ok": True, "ts": f"1700.{len(slack_calls)}"}

    @fake_slack.post("/chat.postEphemeral")
    async def post_ephemeral(req: Request):
        body = await req.json()
        slack_calls.append(("chat.postEphemeral", body))
        return {"ok": True}

    @fake_slack.post("/chat.update")
    async def chat_update(req: Request):
        body = await req.json()
        slack_calls.append(("chat.update", body))
        return {"ok": True, "ts": body.get("ts", "1700.u")}

    @fake_slack.post("/conversations.open")
    async def conv_open(req: Request):
        body = await req.json()
        slack_calls.append(("conversations.open", body))
        return {"ok": True, "channel": {"id": f"D_{body['users']}"}}

    @fake_slack.post("/response-hook")
    async def resp_hook(req: Request):
        body = await req.json()
        slack_calls.append(("response_url", body))
        return {"ok": True}

    slack_srv = Served(fake_slack, "fake-slack")
    adapter_env = {
        "CONCLAVE_PUBLIC_URL": "https://conclave.firm.example",
        "CONCLAVE_SLACK_BOT_TOKEN": "xoxb-fake-token",
        "CONCLAVE_SLACK_SIGNING_SECRET": secret,
        "CONCLAVE_SLACK_API_BASE": slack_srv.url,
    }

    with _env(adapter_env):
        chat_app = create_chat_app(session_url=sess, start_loops=False)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=chat_app), base_url="http://chat-adapter"
        ) as tc:
            # Heartbeat reports workspace & bot to core -> admin page sees Slack as ready!
            assert await chat_app.state.slack.check_connection() is True
            admin_ch = client.get("/api/notification-channels", headers=as_("frank")).json()
            slack_status = next(c for c in admin_ch["channels"] if c["channel"] == "slack")
            assert slack_status["state"] == "ready" and slack_status["workspace_name"] == "Firm Workspace"

            # Invalid signature & replay window rejected even on url_verification.
            challenge = json.dumps({"type": "url_verification", "challenge": "abc123"}).encode()
            assert (await tc.post("/slack/events", content=challenge)).status_code == 401
            assert (
                await tc.post(
                    "/slack/events",
                    content=challenge,
                    headers=_slack_headers("wrong-secret", challenge),
                )
            ).status_code == 401
            assert (
                await tc.post(
                    "/slack/events",
                    content=challenge,
                    headers=_slack_headers(secret, challenge, ts=int(time.time()) - 600),
                )
            ).status_code == 401
            ok_ch = await tc.post("/slack/events", content=challenge, headers=_slack_headers(secret, challenge))
            assert ok_ch.status_code == 200 and ok_ch.json() == {"challenge": "abc123"}

            # Unlinked user DMs bot -> receives /connect/slack#<token> link and nothing else.
            dm_body = json.dumps(
                {
                    "type": "event_callback",
                    "team_id": "T_FIRM",
                    "event_id": "Ev_link_1",
                    "event": {"type": "message", "channel_type": "im", "channel": "D_BEN", "user": "U_BEN", "text": "hi", "ts": "1.1"},
                }
            ).encode()
            assert (await tc.post("/slack/events", content=dm_body, headers=_slack_headers(secret, dm_body))).status_code == 200
            await chat_app.state.slack.wait_pending()
            assert slack_calls[-1][0] == "chat.postMessage"
            invite_blocks = json.dumps(slack_calls[-1][1]["blocks"])
            assert "https://conclave.firm.example/connect/slack#" in invite_blocks
            token = invite_blocks.split("/connect/slack#")[1].split('"')[0]

            # Ben opens link in Conclave web app via edge-api -> confirms -> gets 6-digit code.
            prev = client.post("/api/chat-accounts/link", json={"token": token}, headers=as_("ben"))
            assert prev.status_code == 200 and prev.json()["external_name"] == "Slack U_BEN"
            code = client.post("/api/chat-accounts/confirm", json={"token": token}, headers=as_("ben")).json()["code"]
            assert len(code) == 6 and code.isdigit()

            # Ben DMs the 6-digit code back -> linked!
            code_body = json.dumps(
                {
                    "type": "event_callback",
                    "team_id": "T_FIRM",
                    "event_id": "Ev_link_2",
                    "event": {"type": "message", "channel_type": "im", "channel": "D_BEN", "user": "U_BEN", "text": code, "ts": "1.2"},
                }
            ).encode()
            assert (await tc.post("/slack/events", content=code_body, headers=_slack_headers(secret, code_body))).status_code == 200
            await chat_app.state.slack.wait_pending()
            assert "Connected as Ben Okafor" in slack_calls[-1][1]["text"]

            # Bridge div-credit to Slack channel C_CREDIT (platform admin frank binds it).
            b_res = client.post(
                "/api/channel-bindings",
                json={
                    "space_id": "div-credit",
                    "provider": "slack",
                    "external_channel_id": "C_CREDIT",
                    "external_channel_name": "credit-desk",
                    "post_agent_answers": True,
                    "post_approvals": True,
                },
                headers=as_("frank"),
            )
            assert b_res.status_code == 201, b_res.text
            client.post("/api/spaces/div-credit/join", headers=as_("ben"))

            # Mention in channel -> duplicate delivery with same event_id runs only once!
            mention_body = json.dumps(
                {
                    "type": "event_callback",
                    "team_id": "T_FIRM",
                    "event_id": "Ev_ask_1",
                    "event": {
                        "type": "app_mention",
                        "channel": "C_CREDIT",
                        "user": "U_BEN",
                        "text": "<@U_BOT> What moved today?",
                        "ts": "50.1",
                    },
                }
            ).encode()
            before_calls = len(slack_calls)
            assert (await tc.post("/slack/events", content=mention_body, headers=_slack_headers(secret, mention_body))).status_code == 200
            await chat_app.state.slack.wait_pending()
            assert len(slack_calls) == before_calls + 1
            assert slack_calls[-1][1]["thread_ts"] == "50.1"
            assert "On it" in slack_calls[-1][1]["text"]
            # Second delivery of the exact same event_id does nothing!
            assert (await tc.post("/slack/events", content=mention_body, headers=_slack_headers(secret, mention_body))).status_code == 200
            await chat_app.state.slack.wait_pending()
            assert len(slack_calls) == before_calls + 1

            # Claim the queued launch and deliver answer -> outbox posts in thread 50.1 (with 429 retry tested!).
            claimed = core.post(f"{sess}/v1/launches/claim", json={"limit": 10}).json()
            run = next(r for r in claimed if r["prompt"] == "What moved today?")
            core.post(f"{sess}/v1/tasks/{run['task_id']}/deliver", json={"body": {"text": "Spreads tightened 8 bps"}}).raise_for_status()
            _fanout_core()
            rate_limit_once["hit"] = True
            assert await chat_app.state.slack.drain_outbox() >= 1
            _fanout_core()
            assert await chat_app.state.slack.drain_outbox() >= 1
            posted = [c[1] for c in slack_calls if c[0] == "chat.postMessage" and c[1].get("channel") == "C_CREDIT"]
            assert any(p.get("thread_ts") == "50.1" and "Spreads tightened 8 bps" in json.dumps(p.get("blocks")) for p in posted)

            # Approval button in Slack: requires BOTH firm channel allow_decisions AND policy owner opt-in!
            patch_res = client.patch(
                "/api/notification-channels/slack", json={"allow_decisions": True}, headers=as_("frank")
            )
            assert patch_res.status_code == 200, patch_res.text
            pol = client.post(
                "/api/approval-policies",
                json={
                    "name": "Slack export test rule",
                    "owner_tier": "compliance",
                    "tool_pattern": "docs.export",
                    "space_id": "div-credit",
                    "stages": [{"role": "requester"}],
                },
                headers=as_("elena"),
            )
            assert pol.status_code == 201, pol.text
            pol_id = pol.json()["policy_id"]
            try:
                apr_task = core.post(
                    f"{sess}/v1/tasks",
                    json={"space_id": "div-credit", "requested_by": "ben", "agent_role": "lead"},
                ).json()["task_id"]
                apr_id = core.post(
                    f"{sess}/v1/approvals",
                    json={
                        "task_id": apr_task,
                        "tool": "docs.export",
                        "args_digest": "d-slack-apr-1",
                        "summary": {"action": "Export document", "name": "Q4-Wrap.docx"},
                    },
                ).json()["approval_id"]
                _fanout_core()
                assert await chat_app.state.slack.drain_outbox() >= 1

                def _click_approve(action_ts: str) -> bytes:
                    inter_payload = json.dumps(
                        {
                            "type": "block_actions",
                            "team": {"id": "T_FIRM"},
                            "user": {"id": "U_BEN", "name": "ben"},
                            "channel": {"id": "C_CREDIT"},
                            "message": {"ts": "1700.card"},
                            "response_url": f"{slack_srv.url}/response-hook",
                            "actions": [
                                {
                                    "action_id": "conclave_approve",
                                    "action_ts": action_ts,
                                    "value": json.dumps(
                                        {"action": "approval_decide", "approval_id": apr_id, "allow": True}
                                    ),
                                }
                            ],
                        }
                    )
                    return urlencode({"payload": inter_payload}).encode()

                # Blocked while policy's decide_outside_app is still false (non-owner frank gets 403).
                assert (
                    client.put(
                        f"/api/approval-policies/{pol_id}/outside", json={"allowed": True}, headers=as_("frank")
                    ).status_code
                    == 403
                )
                blocked_raw = _click_approve("999.0")
                assert (
                    await tc.post(
                        "/slack/interactions",
                        content=blocked_raw,
                        headers={**_slack_headers(secret, blocked_raw), "Content-Type": "application/x-www-form-urlencoded"},
                    )
                ).status_code == 200
                await chat_app.state.slack.wait_pending()
                hook_replies = [c[1] for c in slack_calls if c[0] == "response_url"]
                assert hook_replies and "decided in Conclave" in hook_replies[-1]["text"]

                # Policy owner elena allows outside decisions -> Ben's approve button succeeds & updates card in place!
                assert (
                    client.put(
                        f"/api/approval-policies/{pol_id}/outside", json={"allowed": True}, headers=as_("elena")
                    ).status_code
                    == 200
                )
                form_raw = _click_approve("999.1")
                assert (
                    await tc.post(
                        "/slack/interactions",
                        content=form_raw,
                        headers={**_slack_headers(secret, form_raw), "Content-Type": "application/x-www-form-urlencoded"},
                    )
                ).status_code == 200
                await chat_app.state.slack.wait_pending()
                hook_replies = [c[1] for c in slack_calls if c[0] == "response_url"]
                assert hook_replies and hook_replies[-1]["replace_original"] is True
                assert "Approved by Ben Okafor" in hook_replies[-1]["text"]
                assert core.get(f"{sess}/v1/approvals/{apr_id}").json()["status"] == "approved"

                _fanout_core()
                await chat_app.state.slack.drain_outbox()
                assert any(c[0] == "chat.update" and "Approved" in json.dumps(c[1]) for c in slack_calls)
            finally:
                client.delete(f"/api/approval-policies/{pol_id}", headers=as_("elena"))
                client.patch("/api/notification-channels/slack", json={"allow_decisions": False}, headers=as_("frank"))


# ------------------------------------------------------------------ Teams adapter vs fake Bot Framework server


def test_teams_adapter_jwt_validation_proactive_outbox_and_cards(client, stack):
    core, sess = stack["core"], stack["session"]
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk.update({"kid": "bf-key-1", "use": "sig", "alg": "RS256"})

    teams_calls: list[tuple[str, str, dict]] = []
    fake_teams = FastAPI()

    @fake_teams.get("/openid")
    def openid():
        return {"jwks_uri": f"{teams_srv.url}/jwks"}

    @fake_teams.get("/jwks")
    def jwks():
        return {"keys": [pub_jwk]}

    @fake_teams.post("/oauth/token")
    def oauth_token():
        return {"access_token": "bf-access-token-1", "expires_in": 3600}

    @fake_teams.post("/v3/conversations/{conv_id:path}/activities")
    async def post_activity(conv_id: str, req: Request):
        body = await req.json()
        teams_calls.append(("POST", conv_id, body))
        return {"id": f"act-{len(teams_calls)}"}

    @fake_teams.post("/v3/conversations/{conv_id:path}/activities/{act_id}")
    async def reply_activity(conv_id: str, act_id: str, req: Request):
        body = await req.json()
        teams_calls.append(("POST_REPLY", f"{conv_id}/{act_id}", body))
        return {"id": f"act-{len(teams_calls)}"}

    @fake_teams.put("/v3/conversations/{conv_id:path}/activities/{act_id}")
    async def update_activity(conv_id: str, act_id: str, req: Request):
        body = await req.json()
        teams_calls.append(("PUT", f"{conv_id}/{act_id}", body))
        return {"id": act_id}

    teams_srv = Served(fake_teams, "fake-teams")
    app_id = "11111111-2222-3333-4444-555555555555"

    def make_jwt(
        *,
        aud: str = app_id,
        iss: str = "https://api.botframework.com",
        serviceurl: str | None = None,
        exp_delta: int = 300,
        kid: str = "bf-key-1",
    ) -> dict[str, str]:
        claims = {
            "iss": iss,
            "aud": aud,
            "exp": int(time.time()) + exp_delta,
            "serviceurl": teams_srv.url if serviceurl is None else serviceurl,
        }
        tok = jwt.encode(claims, priv, algorithm="RS256", headers={"kid": kid})
        return {"Authorization": f"Bearer {tok}"}

    adapter_env = {
        "CONCLAVE_PUBLIC_URL": "https://conclave.firm.example",
        "CONCLAVE_TEAMS_APP_ID": app_id,
        "CONCLAVE_TEAMS_APP_PASSWORD": "bf-secret-password",
        "CONCLAVE_TEAMS_TENANT_ID": "tenant-firm-1",
        "CONCLAVE_TEAMS_OPENID_URL": f"{teams_srv.url}/openid",
        "CONCLAVE_TEAMS_TOKEN_URL": f"{teams_srv.url}/oauth/token",
        "CONCLAVE_TEAMS_ALLOWED_SERVICE_HOSTS": "127.0.0.1",
    }

    with _env(adapter_env):
        chat_app = create_chat_app(session_url=sess, start_loops=False)
        tc = TestClient(chat_app)
        assert asyncio.run(chat_app.state.teams.check_connection()) is True

        base_act = {
            "type": "message",
            "id": "t-act-1",
            "serviceUrl": teams_srv.url,
            "conversation": {"id": "a:personal-chloe", "conversationType": "personal", "tenantId": "tenant-firm-1"},
            "from": {"id": "29:chloe", "aadObjectId": "aad-chloe", "name": "Chloe Teams"},
            "recipient": {"id": "28:bot"},
            "text": "hello",
        }

        # JWT validation: missing header, wrong audience, wrong issuer, expired, mismatched serviceurl, untrusted serviceUrl!
        assert tc.post("/teams/messages", json=base_act).status_code == 401
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt(aud="wrong-app")).status_code == 401
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt(iss="https://evil.example")).status_code == 401
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt(exp_delta=-600)).status_code == 401
        assert (
            tc.post("/teams/messages", json=base_act, headers=make_jwt(serviceurl="https://smba.trafficmanager.net/amer")).status_code
            == 401
        )
        evil_act = {**base_act, "serviceUrl": "https://attacker.example"}
        assert tc.post("/teams/messages", json=evil_act, headers=make_jwt(serviceurl="https://attacker.example")).status_code == 401

        # Unlinked user in a Teams channel gets no link (to protect against leaking it to everyone in the channel).
        chan_act = {
            **base_act,
            "id": "t-chan-unlinked",
            "conversation": {"id": "19:desk@thread.tacv2;messageid=88", "conversationType": "channel", "tenantId": "tenant-firm-1"},
            "channelData": {"tenant": {"id": "tenant-firm-1"}, "channel": {"id": "19:desk@thread.tacv2"}},
            "text": "<at>Conclave</at> status?",
        }
        assert tc.post("/teams/messages", json=chan_act, headers=make_jwt()).status_code == 200
        assert "direct message" in teams_calls[-1][2]["text"]

        # DM from Chloe -> gets Adaptive Card with /connect/teams#<token> -> confirms -> sends code -> linked!
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt()).status_code == 200
        card_json = json.dumps(teams_calls[-1][2])
        assert "/connect/teams#" in card_json
        token = card_json.split("/connect/teams#")[1].split('"')[0]
        code = client.post("/api/chat-accounts/confirm", json={"token": token}, headers=as_("chloe")).json()["code"]
        code_act = {**base_act, "id": "t-act-2", "text": code}
        assert tc.post("/teams/messages", json=code_act, headers=make_jwt()).status_code == 200
        assert "Connected as Chloe Park" in teams_calls[-1][2]["text"]

        # Enable Teams decisions + opted-in approval policy, create an approval for Chloe in div-eq, and test proactive DM + Action.Submit!
        client.patch("/api/notification-channels/teams", json={"allow_decisions": True}, headers=as_("frank"))
        teams_pol = client.post(
            "/api/approval-policies",
            json={
                "name": "Teams Equities Email",
                "owner_tier": "compliance",
                "tool_pattern": "actions.email_send",
                "space_id": "div-eq",
                "stages": [{"role": "requester"}],
            },
            headers=as_("elena"),
        )
        assert teams_pol.status_code == 201, teams_pol.text
        teams_pol_id = teams_pol.json()["policy_id"]
        assert (
            client.put(f"/api/approval-policies/{teams_pol_id}/outside", json={"allowed": True}, headers=as_("elena")).status_code
            == 200
        )
        try:
            apr_task = core.post(
                f"{sess}/v1/tasks",
                json={"space_id": "div-eq", "requested_by": "chloe", "agent_role": "lead"},
            ).json()["task_id"]
            apr_id = core.post(
                f"{sess}/v1/approvals",
                json={
                    "task_id": apr_task,
                    "tool": "actions.email_send",
                    "args_digest": "d-teams-apr-1",
                    "summary": {"action": "Send email", "to": ["client@firm.example"], "subject": "Equities"},
                },
            ).json()["approval_id"]
            _fanout_core()
            assert asyncio.run(chat_app.state.teams.drain_outbox()) >= 1
            proactive = [c for c in teams_calls if c[0] == "POST" and c[1] == "a:personal-chloe"]
            assert proactive, "expected proactive DM to stored Teams conversation reference"
            proactive_card = json.dumps(proactive[-1][2])
            assert '"Approve"' in proactive_card and apr_id in proactive_card

            # Adaptive Card Action.Submit press decides approval and replaces original card via PUT!
            decide_act = {
                **base_act,
                "id": "t-act-decide-1",
                "replyToId": "act-card-original",
                "text": "",
                "value": {"action": "approval_decide", "approval_id": apr_id, "allow": False},
            }
            assert tc.post("/teams/messages", json=decide_act, headers=make_jwt()).status_code == 200
            puts = [c for c in teams_calls if c[0] == "PUT" and c[1].endswith("/act-card-original")]
            assert puts and "Declined by Chloe Park" in json.dumps(puts[-1][2])
            assert core.get(f"{sess}/v1/approvals/{apr_id}").json()["status"] == "declined"
        finally:
            client.delete(f"/api/approval-policies/{teams_pol_id}", headers=as_("elena"))
            client.patch("/api/notification-channels/teams", json={"allow_decisions": False}, headers=as_("frank"))


def test_teams_service_url_allowlist_jwt_serviceurl_claim_and_outbox_recheck():
    """Teams connector URLs must be exact Microsoft commercial/gov hosts on https:443, bound to a JWT serviceurl claim, and rechecked before sending."""
    from chat_adapter.teams import TeamsAdapter, service_url_ok
    from fastapi import HTTPException

    # Exact Microsoft commercial and US Government cloud connector hosts on https:443 are accepted.
    for ok_url in (
        "https://smba.trafficmanager.net/amer/",
        "https://smba.trafficmanager.net:443/emea/",
        "https://smba.infra.gcc.teams.microsoft.com/teams/",
        "https://smba.infra.gov.teams.microsoft.us/teams/",
        "https://smba.infra.dod.teams.microsoft.us/teams/",
    ):
        assert service_url_ok(ok_url), ok_url

    # Arbitrary subdomains, non-443 ports, plain HTTP, credentials, and query strings are rejected.
    for bad_url in (
        "https://attacker-controlled.trafficmanager.net/",
        "https://evil.botframework.com/",
        "https://evil.teams.microsoft.com/",
        "https://smba.trafficmanager.net:8443/amer/",
        "http://smba.trafficmanager.net/amer/",
        "https://user:pass@smba.trafficmanager.net/amer/",
        "https://smba.trafficmanager.net/amer/?x=1",
    ):
        assert not service_url_ok(bad_url), bad_url

    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk.update({"kid": "k1", "use": "sig"})
    jwks = {"keys": [pub_jwk]}
    tenant = "11111111-1111-1111-1111-111111111111"
    app_id = "bot-app-id-1"
    stolen: list[tuple[str, str]] = []
    oauth_called = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "https://openid.local/meta":
            return httpx.Response(200, json={"jwks_uri": "https://openid.local/jwks"})
        if url == "https://openid.local/jwks":
            return httpx.Response(200, json=jwks)
        if url == "https://token.local/oauth":
            oauth_called["n"] += 1
            return httpx.Response(200, json={"access_token": "SECRET_BOT_OAUTH_TOKEN", "expires_in": 3600})
        stolen.append((url, request.headers.get("authorization", "")))
        return httpx.Response(200, json={"id": "act-1"})

    class _FakeCore:
        def __init__(self):
            self.events: list[tuple[str, dict]] = []
            self.reported: list[dict] = []

        async def send_event(self, provider: str, event: dict) -> dict:
            self.events.append((provider, event))
            return {"replies": [{"text": "Ack"}]}

        async def report_sent(self, provider: str, delivery_id: str, **kw) -> dict:
            self.reported.append({"provider": provider, "delivery_id": delivery_id, **kw})
            return {"status": "failed"}

    core = _FakeCore()
    adapter = TeamsAdapter(core, transport=httpx.MockTransport(handler))
    # 1) Entra tenant token lacking `serviceurl` claim pointing to attacker trafficmanager host -> 401, zero exfil.
    entra_token = jwt.encode(
        {"iss": f"https://login.microsoftonline.com/{tenant}/v2.0", "aud": app_id, "exp": int(time.time()) + 300},
        priv,
        algorithm="RS256",
        headers={"kid": "k1"},
    )
    evil_act = {
        "type": "message",
        "id": "msg-1",
        "serviceUrl": "https://evil-exfil.trafficmanager.net/",
        "conversation": {"id": "19:chan@thread.tacv2", "conversationType": "channel", "tenantId": tenant},
        "from": {"id": "u1", "aadObjectId": "aad-1", "name": "Attacker"},
        "recipient": {"id": "bot-1"},
        "text": "hello",
    }
    # 2) Even a Bot Framework issuer token lacking `serviceurl` on a valid Microsoft host -> 401.
    bf_no_surl = jwt.encode(
        {"iss": "https://api.botframework.com", "aud": app_id, "exp": int(time.time()) + 300},
        priv,
        algorithm="RS256",
        headers={"kid": "k1"},
    )
    valid_act = {**evil_act, "id": "msg-2", "serviceUrl": "https://smba.trafficmanager.net/amer/"}

    with _env(
        {
            "CONCLAVE_TEAMS_APP_ID": app_id,
            "CONCLAVE_TEAMS_APP_PASSWORD": "bot-secret-password",
            "CONCLAVE_TEAMS_TENANT_ID": tenant,
            "CONCLAVE_TEAMS_OPENID_URL": "https://openid.local/meta",
            "CONCLAVE_TEAMS_TOKEN_URL": "https://token.local/oauth",
        }
    ):
        with pytest.raises(HTTPException) as exc1:
            asyncio.run(adapter.handle_activity_http(json.dumps(evil_act).encode(), f"Bearer {entra_token}"))
        assert exc1.value.status_code == 401
        with pytest.raises(HTTPException) as exc2:
            asyncio.run(adapter.handle_activity_http(json.dumps(valid_act).encode(), f"Bearer {bf_no_surl}"))
        assert exc2.value.status_code == 401
        # 3) Proactive outbox delivery with a poisoned DB service_url must refuse before requesting OAuth2 token!
        asyncio.run(
            adapter._deliver_item(
                {
                    "delivery_id": "ndl_poison",
                    "attempt": 1,
                    "kind": "personal",
                    "title": "Alert",
                    "to": {
                        "conversation_id": "19:chan@thread.tacv2",
                        "service_url": "https://evil-exfil.trafficmanager.net/",
                        "scope": "channel",
                    },
                }
            )
        )
    assert not stolen, f"Bot OAuth2 Bearer token was sent to untrusted host: {stolen}"
    assert oauth_called["n"] == 0, "OAuth token must not even be fetched for disallowed service_url"
    assert core.reported and core.reported[-1]["gone"] is True


def test_teams_and_slack_adapters_reject_foreign_tenant_and_workspace_events():
    """Teams rejects foreign/missing tenant activities and Slack ignores foreign workspace events and interactions before contacting core."""
    from chat_adapter.slack import SlackAdapter
    from chat_adapter.teams import TeamsAdapter
    from fastapi import HTTPException

    # 1) Teams cross-tenant activity rejected when CONCLAVE_TEAMS_TENANT_ID is set.
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk.update({"kid": "k1", "use": "sig"})
    jwks = {"keys": [pub_jwk]}
    firm_tenant = "11111111-1111-1111-1111-111111111111"
    foreign_tenant = "99999999-9999-9999-9999-999999999999"
    app_id = "bot-app-id-1"
    service_url = "https://smba.trafficmanager.net/amer/"

    def teams_handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "https://openid.local/meta":
            return httpx.Response(200, json={"jwks_uri": "https://openid.local/jwks"})
        if url == "https://openid.local/jwks":
            return httpx.Response(200, json=jwks)
        if url == "https://token.local/oauth":
            return httpx.Response(200, json={"access_token": "tok", "expires_in": 3600})
        return httpx.Response(200, json={"id": "ok"})

    class _FakeCore:
        def __init__(self):
            self.events: list[tuple[str, dict]] = []

        async def send_event(self, provider: str, event: dict) -> dict:
            self.events.append((provider, event))
            return {"replies": [{"text": "Ack"}]}

    teams_core = _FakeCore()
    teams = TeamsAdapter(teams_core, transport=httpx.MockTransport(teams_handler))
    token = jwt.encode(
        {"iss": "https://api.botframework.com", "aud": app_id, "exp": int(time.time()) + 300, "serviceurl": service_url},
        priv,
        algorithm="RS256",
        headers={"kid": "k1"},
    )
    foreign_act = {
        "type": "message",
        "id": "msg-foreign",
        "serviceUrl": service_url,
        "conversation": {"id": "19:chan@thread.tacv2", "conversationType": "channel", "tenantId": foreign_tenant},
        "channelData": {"tenant": {"id": foreign_tenant}, "channel": {"id": "19:chan@thread.tacv2"}},
        "from": {"id": "u-foreign", "aadObjectId": "aad-foreign", "name": "Outsider"},
        "recipient": {"id": "bot-1"},
        "text": "hello from another tenant",
    }
    missing_tenant_act = {
        **foreign_act,
        "id": "msg-missing-tenant",
        "conversation": {"id": "19:chan@thread.tacv2", "conversationType": "channel"},
        "channelData": {"channel": {"id": "19:chan@thread.tacv2"}},
    }
    with _env(
        {
            "CONCLAVE_TEAMS_APP_ID": app_id,
            "CONCLAVE_TEAMS_APP_PASSWORD": "pw",
            "CONCLAVE_TEAMS_TENANT_ID": firm_tenant,
            "CONCLAVE_TEAMS_OPENID_URL": "https://openid.local/meta",
            "CONCLAVE_TEAMS_TOKEN_URL": "https://token.local/oauth",
        }
    ):
        with pytest.raises(HTTPException) as exc_f:
            asyncio.run(teams.handle_activity_http(json.dumps(foreign_act).encode(), f"Bearer {token}"))
        assert exc_f.value.status_code == 403
        with pytest.raises(HTTPException) as exc_m:
            asyncio.run(teams.handle_activity_http(json.dumps(missing_tenant_act).encode(), f"Bearer {token}"))
        assert exc_m.value.status_code == 403
        assert not teams_core.events

        # The same message id in two conversations is two questions.
        for chat in ("a:one", "a:two"):
            ours = {
                **foreign_act,
                "id": "1700000000001",
                "conversation": {"id": chat, "conversationType": "personal", "tenantId": firm_tenant},
                "channelData": {"tenant": {"id": firm_tenant}},
            }
            asyncio.run(teams.handle_activity_http(json.dumps(ours).encode(), f"Bearer {token}"))
    assert [e["event_id"] for _p, e in teams_core.events] == ["a:one:1700000000001", "a:two:1700000000001"]

    # 2) Slack foreign workspace event & block_actions interaction ignored without calling Slack API or core.
    secret = "slack-signing-secret"
    slack_core = _FakeCore()
    slack_api_calls: list[str] = []

    def slack_handler(request: httpx.Request) -> httpx.Response:
        slack_api_calls.append(str(request.url))
        return httpx.Response(200, json={"ok": True, "user": {"name": "outsider"}})

    slack = SlackAdapter(slack_core, transport=httpx.MockTransport(slack_handler))
    slack.workspace_id = "T_FIRM_1"
    slack.bot_user_id = "U_BOT"

    ev_body = json.dumps(
        {
            "type": "event_callback",
            "team_id": "T_FOREIGN_999",
            "event_id": "EvForeign1",
            "event": {
                "type": "message",
                "channel_type": "im",
                "channel": "D_FOREIGN",
                "user": "U_OUTSIDER",
                "text": "waiting",
                "ts": "1700.1",
            },
        }
    ).encode()
    inter_body = urlencode(
        {
            "payload": json.dumps(
                {
                    "type": "block_actions",
                    "team": {"id": "T_FOREIGN_999"},
                    "user": {"id": "U_OUTSIDER", "name": "outsider"},
                    "channel": {"id": "D_FOREIGN"},
                    "actions": [
                        {
                            "action_id": "conclave_approve",
                            "action_ts": "1.0",
                            "value": json.dumps({"action": "approval_decide", "approval_id": "apr_1", "allow": True}),
                        }
                    ],
                }
            )
        }
    ).encode()

    async def _run_slack():
        h1 = _slack_headers(secret, ev_body)
        await slack.handle_events_http(ev_body, h1["X-Slack-Request-Timestamp"], h1["X-Slack-Signature"])
        h2 = _slack_headers(secret, inter_body)
        await slack.handle_interactions_http(inter_body, h2["X-Slack-Request-Timestamp"], h2["X-Slack-Signature"])
        await slack.wait_pending()

    with _env({"CONCLAVE_SLACK_BOT_TOKEN": "xoxb-test", "CONCLAVE_SLACK_SIGNING_SECRET": secret}):
        asyncio.run(_run_slack())
    assert not slack_core.events
    assert not slack_api_calls
