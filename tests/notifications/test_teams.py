from __future__ import annotations

import asyncio
import json
import time

import httpx
import jwt
import pytest
from chat_adapter.app import create_app as create_chat_app
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from tests.conftest import Served
from tests.notifications.helpers import _env, _run_job_until_drained, as_


def _fanout_core() -> None:
    from session_svc.app import db

    _run_job_until_drained("notification-events")
    _run_job_until_drained("notification-fanout")
    with db.tx() as conn:
        conn.execute("update notification_delivery set next_attempt_at = now() where status = 'queued'")


def test_chat_adapter_is_off_without_credentials(stack):
    with _env(
        {
            "CONCLAVE_TEAMS_APP_ID": None,
            "CONCLAVE_TEAMS_APP_PASSWORD": None,
        }
    ):
        app = create_chat_app(session_url=stack["session"], start_loops=False)
        tc = TestClient(app)
        assert tc.get("/healthz").json() == {"ok": True, "teams": False}
        assert (
            tc.post("/slack/events", json={"type": "url_verification", "challenge": "x"}).status_code == 404
        )
        assert tc.post("/teams/messages", json={"type": "message"}).status_code == 404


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
            "conversation": {
                "id": "a:personal-chloe",
                "conversationType": "personal",
                "tenantId": "tenant-firm-1",
            },
            "from": {"id": "29:chloe", "aadObjectId": "aad-chloe", "name": "Chloe Teams"},
            "recipient": {"id": "28:bot"},
            "text": "hello",
        }

        assert tc.post("/teams/messages", json=base_act).status_code == 401
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt(aud="wrong-app")).status_code == 401
        assert (
            tc.post(
                "/teams/messages", json=base_act, headers=make_jwt(iss="https://evil.example")
            ).status_code
            == 401
        )
        assert tc.post("/teams/messages", json=base_act, headers=make_jwt(exp_delta=-600)).status_code == 401
        assert (
            tc.post(
                "/teams/messages",
                json=base_act,
                headers=make_jwt(serviceurl="https://smba.trafficmanager.net/amer"),
            ).status_code
            == 401
        )
        evil_act = {**base_act, "serviceUrl": "https://attacker.example"}
        assert (
            tc.post(
                "/teams/messages", json=evil_act, headers=make_jwt(serviceurl="https://attacker.example")
            ).status_code
            == 401
        )

        chan_act = {
            **base_act,
            "id": "t-chan-unlinked",
            "conversation": {
                "id": "19:desk@thread.tacv2;messageid=88",
                "conversationType": "channel",
                "tenantId": "tenant-firm-1",
            },
            "channelData": {"tenant": {"id": "tenant-firm-1"}, "channel": {"id": "19:desk@thread.tacv2"}},
            "text": "<at>Conclave</at> status?",
        }
        assert tc.post("/teams/messages", json=chan_act, headers=make_jwt()).status_code == 200
        assert "direct message" in teams_calls[-1][2]["text"]

        assert tc.post("/teams/messages", json=base_act, headers=make_jwt()).status_code == 200
        card_json = json.dumps(teams_calls[-1][2])
        assert "/connect/teams#" in card_json
        token = card_json.split("/connect/teams#")[1].split('"')[0]
        code = client.post("/api/chat-accounts/confirm", json={"token": token}, headers=as_("chloe")).json()[
            "code"
        ]
        code_act = {**base_act, "id": "t-act-2", "text": code}
        assert tc.post("/teams/messages", json=code_act, headers=make_jwt()).status_code == 200
        assert "Connected as Chloe Park" in teams_calls[-1][2]["text"]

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
            client.put(
                f"/api/approval-policies/{teams_pol_id}/outside", json={"allowed": True}, headers=as_("elena")
            ).status_code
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
            client.patch(
                "/api/notification-channels/teams", json={"allow_decisions": False}, headers=as_("frank")
            )


def test_teams_service_url_allowlist_jwt_serviceurl_claim_and_outbox_recheck():
    """Teams connector URLs must be exact Microsoft commercial/gov hosts on https:443, bound to a JWT serviceurl claim, and rechecked before sending."""
    from chat_adapter.teams.adapter import TeamsAdapter
    from chat_adapter.teams.service_urls import service_url_ok
    from fastapi import HTTPException

    for ok_url in (
        "https://smba.trafficmanager.net/amer/",
        "https://smba.trafficmanager.net:443/emea/",
        "https://smba.infra.gcc.teams.microsoft.com/teams/",
        "https://smba.infra.gov.teams.microsoft.us/teams/",
        "https://smba.infra.dod.teams.microsoft.us/teams/",
    ):
        assert service_url_ok(ok_url), ok_url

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
    entra_token = jwt.encode(
        {
            "iss": f"https://login.microsoftonline.com/{tenant}/v2.0",
            "aud": app_id,
            "exp": int(time.time()) + 300,
        },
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


def test_teams_adapter_rejects_foreign_tenant_events():
    """Teams rejects foreign/missing tenant activities before contacting core."""
    from chat_adapter.teams.adapter import TeamsAdapter
    from fastapi import HTTPException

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
        {
            "iss": "https://api.botframework.com",
            "aud": app_id,
            "exp": int(time.time()) + 300,
            "serviceurl": service_url,
        },
        priv,
        algorithm="RS256",
        headers={"kid": "k1"},
    )
    foreign_act = {
        "type": "message",
        "id": "msg-foreign",
        "serviceUrl": service_url,
        "conversation": {
            "id": "19:chan@thread.tacv2",
            "conversationType": "channel",
            "tenantId": foreign_tenant,
        },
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
            asyncio.run(
                teams.handle_activity_http(json.dumps(missing_tenant_act).encode(), f"Bearer {token}")
            )
        assert exc_m.value.status_code == 403
        assert not teams_core.events

        for chat in ("a:one", "a:two"):
            ours = {
                **foreign_act,
                "id": "1700000000001",
                "conversation": {"id": chat, "conversationType": "personal", "tenantId": firm_tenant},
                "channelData": {"tenant": {"id": firm_tenant}},
            }
            asyncio.run(teams.handle_activity_http(json.dumps(ours).encode(), f"Bearer {token}"))
    assert [e["event_id"] for _p, e in teams_core.events] == ["a:one:1700000000001", "a:two:1700000000001"]
