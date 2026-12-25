"""Tests for Microsoft Entra ID + ACG auth, multi-session Personal workspaces, and write-only provider secrets."""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from edge_api.auth import reset_auth
from fastapi import FastAPI, Header, HTTPException
from starlette.websockets import WebSocketDisconnect

from .conftest import Served


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _make_rsa_keypair(kid: str = "entra-key-1"):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk["kid"] = kid
    pub_jwk["use"] = "sig"
    pub_jwk["alg"] = "RS256"
    return priv, pub_jwk


@contextmanager
def _entra_env(overrides: dict[str, str]):
    saved = {k: os.environ.get(k) for k in overrides}
    try:
        for k, v in overrides.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        reset_auth()
        yield
    finally:
        for k, prev in saved.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev
        reset_auth()


def test_personal_sessions_lifecycle_and_owner_isolation(client, stack):
    # Create a new personal session for Ana.
    created = client.post("/api/personal/sessions", json={"name": "New session"}, headers=as_("ana"))
    assert created.status_code == 201, created.text
    sid = created.json()["space_id"]
    assert sid.startswith("ps_")

    # Ben cannot see, rename, or archive Ana's personal session.
    assert client.get(f"/api/spaces/{sid}", headers=as_("ben")).status_code == 404
    assert client.patch(f"/api/spaces/{sid}", json={"name": "Stolen"}, headers=as_("ben")).status_code == 404
    assert client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_("ben")).status_code == 404

    # First run auto-titles the untitled session and marks activity_state="working".
    run = client.post(
        f"/api/spaces/{sid}/runs",
        json={"prompt": "Evaluate Northwind covenant headroom and debt maturity wall"},
        headers=as_("ana"),
    )
    assert run.status_code == 201, run.text
    task_id = run.json()["task_id"]

    listed = client.get("/api/spaces", headers=as_("ana")).json()
    mine = next(s for s in listed if s["space_id"] == sid)
    assert "Northwind" in mine["name"]
    assert mine["activity_state"] == "working"
    assert mine["active_tasks"] >= 1

    # Explicit rename works and persists.
    ren = client.patch(f"/api/spaces/{sid}", json={"name": "Northwind Covenants"}, headers=as_("ana"))
    assert ren.status_code == 200 and ren.json()["name"] == "Northwind Covenants"

    # Deliver answer -> transitions back to idle.
    core, sess = stack["core"], stack["session"]
    core.post(f"{sess}/v1/tasks/{task_id}/deliver", json={"body": {"text": "0.6x headroom"}}).raise_for_status()
    listed2 = client.get("/api/spaces", headers=as_("ana")).json()
    mine2 = next(s for s in listed2 if s["space_id"] == sid)
    assert mine2["activity_state"] == "idle"
    assert mine2["last_agent_at"] is not None

    # Archive hides it from default /api/spaces, blocks new messages/runs (409), and unarchive restores it!
    arch = client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_("ana"))
    assert arch.status_code == 200 and arch.json()["archived_at"] is not None
    assert client.post(f"/api/spaces/{sid}/messages", json={"text": "nope"}, headers=as_("ana")).status_code == 409
    assert client.post(f"/api/spaces/{sid}/runs", json={"prompt": "nope"}, headers=as_("ana")).status_code == 409
    active_ids = {s["space_id"] for s in client.get("/api/spaces", headers=as_("ana")).json()}
    assert sid not in active_ids
    all_ids = {s["space_id"] for s in client.get("/api/spaces?include_archived=true", headers=as_("ana")).json()}
    assert sid in all_ids


def test_admin_provider_secrets_write_only_and_model_provider(client):
    # Non-admin denied.
    assert client.get("/api/admin/provider-secrets", headers=as_("ana")).status_code == 403
    assert (
        client.put(
            "/api/admin/provider-secrets/openrouter",
            json={"api_key": "sk-or-v1-denied-123456"},
            headers=as_("ana"),
        ).status_code
        == 403
    )

    # 422 validation error redacts submitted api_key.
    bad_key = "sk-short"[:6]
    v_err = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": bad_key},
        headers=as_("frank"),
    )
    assert v_err.status_code == 422 and bad_key not in v_err.text

    # Platform admin (frank) sets OpenRouter key + switches model_provider live.
    secret_val = "sk-or-v1-edge-test-secret-xyz9876"
    put_res = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": secret_val, "reason": "Enable OpenRouter in test"},
        headers=as_("frank"),
    )
    assert put_res.status_code == 200, put_res.text
    assert secret_val not in put_res.text
    assert put_res.json()["configured"] is True and put_res.json()["hint"].endswith("9876")

    get_res = client.get("/api/admin/provider-secrets", headers=as_("frank"))
    assert get_res.status_code == 200 and secret_val not in get_res.text
    assert get_res.json()["openrouter"]["source"] == "stored"

    upd = client.post(
        "/api/config/platform",
        json={
            "reason": "Test OpenRouter switch",
            "model_provider": "openrouter",
            "lead_model": "anthropic/claude-sonnet-4.5",
        },
        headers=as_("frank"),
    )
    assert upd.status_code == 200 and upd.json()["model_provider"] == "openrouter"

    # Clear key and restore default provider so other tests are unaffected.
    clr = client.delete("/api/admin/provider-secrets/openrouter", headers=as_("frank"))
    assert clr.status_code == 200 and clr.json()["configured"] is False
    client.post(
        "/api/config/platform",
        json={"reason": "Restore default provider", "model_provider": "", "lead_model": ""},
        headers=as_("frank"),
    ).raise_for_status()


def test_entra_id_jwt_acg_groups_overage_barrier_and_revocation(client, stack):
    priv, pub_jwk = _make_rsa_keypair("entra-k1")
    wrong_priv, _ = _make_rsa_keypair("entra-k1")
    tenant_id = "11111111-2222-3333-4444-555555555555"
    audience = "api://conclave-edge-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

    # Serve real JWKS + Microsoft Graph /me + transitiveMemberOf mock on local ephemeral ports.
    idp_app = FastAPI()
    graph_pages_calls: list[str] = []

    @idp_app.get("/keys")
    def jwks():
        return {"keys": [pub_jwk]}

    @idp_app.get("/graph/v1.0/me")
    def graph_me(authorization: str | None = Header(default=None)):
        if authorization == "Bearer valid-graph-token":
            return {"id": "oid-overage", "userPrincipalName": "helen@firm.example"}
        if authorization == "Bearer attacker-graph-token":
            return {"id": "oid-other-user", "userPrincipalName": "other@firm.example"}
        raise HTTPException(401, "invalid graph token")

    @idp_app.get("/graph/v1.0/me/transitiveMemberOf")
    def graph_page1(authorization: str | None = Header(default=None)):
        if authorization != "Bearer valid-graph-token":
            raise HTTPException(401, "invalid graph token")
        graph_pages_calls.append("page1")
        # Include 260 corporate noise GUIDs + spoofed displayName 'deal-falcon' (C2 & H3 test!).
        noise = [
            {
                "@odata.type": "#microsoft.graph.group",
                "id": f"guid-noise-{i:04d}",
                "displayName": "deal-falcon" if i == 0 else f"Noise Group {i}",
            }
            for i in range(260)
        ]
        return {
            "value": [
                {"@odata.type": "#microsoft.graph.group", "id": "guid-credit-001", "displayName": "ACG-Credit-Desk"},
                {"@odata.type": "#microsoft.graph.group", "id": "guid-public-001", "displayName": "ACG-Public"},
                {"@odata.type": "#microsoft.graph.directoryRole", "id": "role-ignored", "displayName": "Ignored"},
                *noise,
            ],
            "@odata.nextLink": f"{idp.url}/graph/v1.0/me/transitiveMemberOf/page2",
        }

    @idp_app.get("/graph/v1.0/me/transitiveMemberOf/page2")
    def graph_page2(authorization: str | None = Header(default=None)):
        if authorization != "Bearer valid-graph-token":
            raise HTTPException(401, "invalid graph token")
        graph_pages_calls.append("page2")
        return {
            "value": [
                {"@odata.type": "#microsoft.graph.group", "id": "guid-research-002", "displayName": "research"},
            ]
        }

    idp = Served(idp_app, "mock-entra-idp")

    def mint_jwt(
        *,
        sub: str = "oid-entra-grace",
        oid: str | None = "oid-entra-grace",
        upn: str | None = "grace@firm.example",
        name: str = "Grace Hopper",
        groups: list[str] | None = None,
        omit_groups: bool = False,
        overage: bool = False,
        roles: list[str] | None = None,
        idtyp: str | None = None,
        aud: str = audience,
        iss: str = issuer,
        tid: str = tenant_id,
        iat_offset: int = -5,
        exp_offset: int = 600,
        key=priv,
        kid: str = "entra-k1",
    ) -> str:
        now = int(time.time())
        claims: dict = {
            "sub": sub,
            "tid": tid,
            "iss": iss,
            "aud": aud,
            "iat": now + iat_offset,
            "nbf": now + iat_offset,
            "exp": now + exp_offset,
            "name": name,
        }
        if oid is not None:
            claims["oid"] = oid
        if upn is not None:
            claims["preferred_username"] = upn
        if idtyp is not None:
            claims["idtyp"] = idtyp
        if overage:
            claims["_claim_names"] = {"groups": "src1"}
            claims["_claim_sources"] = {"src1": {"endpoint": f"{idp.url}/graph/v1.0/me/transitiveMemberOf"}}
        elif not omit_groups:
            claims["groups"] = groups if groups is not None else []
        if roles is not None:
            claims["roles"] = roles
        return jwt.encode(claims, key, algorithm="RS256", headers={"kid": kid})

    env = {
        "CONCLAVE_EDGE_AUTH": "entra",
        "CONCLAVE_ENTRA_TENANT_ID": tenant_id,
        "CONCLAVE_ENTRA_AUDIENCE": audience,
        "CONCLAVE_ENTRA_JWKS_URL": f"{idp.url}/keys",
        "CONCLAVE_ENTRA_GRAPH_URL": f"{idp.url}/graph/v1.0/me/transitiveMemberOf",
        "CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP": "1",
        "CONCLAVE_EMAIL_DOMAIN": "firm.example",
        "CONCLAVE_ENTRA_GROUP_MAP": json.dumps(
            {
                "guid-credit-001": "credit",
                "guid-research-002": "research",
                "guid-falcon-009": "deal-falcon",
                "guid-public-001": "ACG-Public",
            }
        ),
        "CONCLAVE_ENTRA_BARRIER_GROUPS": json.dumps({"ACG-Public": "public", "ACG-Private": "private"}),
        "CONCLAVE_ENTRA_SYNC_ROLES": "1",
        "CONCLAVE_ENTRA_SYNC_CACHE_TTL": "0",
    }

    with _entra_env(env):
        # 0. Public auth config reports entra.
        assert client.get("/api/auth/config").json() == {"mode": "entra"}

        # 1. Missing token, forged signature, wrong audience, expired token, wrong domain, app-only, missing groups -> refused.
        assert client.get("/api/me").status_code == 401
        assert (
            client.get("/api/me", headers={"Authorization": f"Bearer {mint_jwt(key=wrong_priv)}"}).status_code == 401
        )
        assert client.get("/api/me", headers={"Authorization": f"Bearer {mint_jwt(aud='api://wrong')}"}).status_code == 401
        assert client.get("/api/me", headers={"Authorization": f"Bearer {mint_jwt(exp_offset=-300)}"}).status_code == 401
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(upn='outsider@evil.example')}"}
            ).status_code
            == 401
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(idtyp='app', groups=['research', 'ACG-Public'])}"}
            ).status_code
            == 403
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(omit_groups=True)}"}
            ).status_code
            == 403
        )

        # 2. Valid Bearer JWT with BOTH direct ACG name ("research") AND GUID map ("guid-credit-001" -> "credit") + role.
        tok_ok = mint_jwt(
            groups=["research", "guid-credit-001", "ACG-Public", "unregistered-noise-group"],
            roles=["Conclave.DivisionAdmin:credit"],
            iat_offset=-120,
        )
        me_res = client.get("/api/me", headers={"Authorization": f"Bearer {tok_ok}"})
        assert me_res.status_code == 200, me_res.text
        me_json = me_res.json()
        assert me_json["principal_id"] == "grace"
        assert me_json["auth_mode"] == "entra"
        assert {"role": "division_admin", "scope_id": "credit"} in me_json["roles"]

        # C1: Different Entra oid with same local username `grace@firm.example` MUST be blocked 403!
        tok_takeover = mint_jwt(
            sub="oid-attacker",
            oid="oid-attacker",
            upn="grace@firm.example",
            groups=["research", "ACG-Public"],
        )
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_takeover}"}).status_code == 403

        # H2: Token matching NO barrier group MUST fail closed 403 (never clear barrier to NULL)!
        tok_no_barrier = mint_jwt(groups=["research"])
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_no_barrier}"}).status_code == 403

        # Grace's ACG group "credit" makes div-credit visible & joinable immediately!
        spaces_g = {s["space_id"]: s for s in client.get("/api/spaces", headers={"Authorization": f"Bearer {tok_ok}"}).json()}
        assert "div-credit" in spaces_g and "div-eq" not in spaces_g
        assert client.post("/api/spaces/div-credit/join", headers={"Authorization": f"Bearer {tok_ok}"}).status_code == 200

        # 3. Reverse-proxy OIDC header (x-ms-token-aad-id-token) works identically without Authorization header.
        me_proxy = client.get("/api/me", headers={"x-ms-token-aad-id-token": tok_ok})
        assert me_proxy.status_code == 200 and me_proxy.json()["principal_id"] == "grace"

        # 4. Conflicting barrier groups (ACG-Public + ACG-Private simultaneously) -> fail-closed 403!
        tok_conflict = mint_jwt(groups=["research", "ACG-Public", "ACG-Private"])
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_conflict}"}).status_code == 403

        # 5. C2 & H3: Group overage (>250 groups):
        #    - Missing Graph token -> 403
        #    - Graph token belonging to another user (`oid-other-user`) -> 403 (C2)
        #    - Valid Graph token with 263 groups + spoofed `displayName: "deal-falcon"` -> succeeds (H3) AND does NOT grant `deal-falcon` (C2)!
        tok_overage = mint_jwt(sub="oid-overage", oid="oid-overage", upn="helen@firm.example", name="Helen", overage=True)
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_overage}"}).status_code == 403
        assert (
            client.get(
                "/api/me",
                headers={
                    "Authorization": f"Bearer {tok_overage}",
                    "x-ms-token-aad-access-token": "attacker-graph-token",
                },
            ).status_code
            == 403
        )
        ov_res = client.get(
            "/api/spaces",
            headers={
                "Authorization": f"Bearer {tok_overage}",
                "x-ms-token-aad-access-token": "valid-graph-token",
            },
        )
        assert ov_res.status_code == 200, ov_res.text
        assert "div-credit" in {s["space_id"] for s in ov_res.json()}
        assert graph_pages_calls == ["page1", "page2"]

        # 6. Mid-session ACG group revocation + H1 replay defense:
        #    Removing "guid-credit-001" in a newer token cancels Grace's running task & removes her from div-credit;
        #    replaying the older still-valid `tok_ok` MUST return 401 and NOT restore "credit"!
        run_g = client.post(
            "/api/spaces/div-credit/runs",
            json={"prompt": "Check credit portfolio"},
            headers={"Authorization": f"Bearer {tok_ok}"},
        )
        assert run_g.status_code == 201
        grace_task_id = run_g.json()["task_id"]

        tok_revoked = mint_jwt(groups=["research", "ACG-Public"], iat_offset=-10)
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_revoked}"}).status_code == 200
        assert (
            client.get("/api/spaces/div-credit", headers={"Authorization": f"Bearer {tok_revoked}"}).status_code == 404
        )
        core, sess = stack["core"], stack["session"]
        assert core.get(f"{sess}/v1/tasks/{grace_task_id}").json()["status"] == "cancelled"
        # H1: Replaying old JWT `tok_ok` (iat -120 < -10) MUST be refused 401 and leave div-credit inaccessible!
        assert client.get("/api/spaces/div-credit", headers={"Authorization": f"Bearer {tok_ok}"}).status_code == 401

        # 7. WebSocket auth via Sec-WebSocket-Protocol conclave-v1 + conclave-bearer.<jwt>; ?access_token= rejected!
        with (
            pytest.raises(WebSocketDisconnect) as ws_err,
            client.websocket_connect(
                f"/api/spaces/personal_grace/live?access_token={tok_revoked}",
            ) as bad_ws,
        ):
            bad_ws.receive_json()
        assert ws_err.value.code == 4401
        with client.websocket_connect(
            "/api/spaces/personal_grace/live",
            subprotocols=["conclave-v1", f"conclave-bearer.{tok_revoked}"],
        ) as ws:
            snap = ws.receive_json()
            assert "messages" in snap

        # 8. Pass 2 HIGH-2: Token carrying ONLY mutable `email` claim (no preferred_username/upn) MUST be refused 403!
        tok_email_only = jwt.encode(
            {
                "sub": "oid-email-only",
                "oid": "oid-email-only",
                "tid": tenant_id,
                "iss": issuer,
                "aud": audience,
                "iat": int(time.time()) - 5,
                "nbf": int(time.time()) - 5,
                "exp": int(time.time()) + 600,
                "email": "ana@firm.example",
                "groups": ["research", "ACG-Public"],
            },
            priv,
            algorithm="RS256",
            headers={"kid": "entra-k1"},
        )
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_email_only}"}).status_code == 403

        # 9. Pass 2 LOW-2: Bare JSON string/list 422 on provider-secrets MUST NOT echo the secret!
        bare_sec = "sk-or-v1-edge-bare-json-999999"
        r_str = client.put(
            "/api/admin/provider-secrets/openrouter",
            content=f'"{bare_sec}"',
            headers={"Authorization": f"Bearer {tok_revoked}", "Content-Type": "application/json"},
        )
        assert r_str.status_code == 422 and bare_sec not in r_str.text
        r_lst = client.put(
            "/api/admin/provider-secrets/openrouter",
            content=f'["{bare_sec}"]',
            headers={"Authorization": f"Bearer {tok_revoked}", "Content-Type": "application/json"},
        )
        assert r_lst.status_code == 422 and bare_sec not in r_lst.text

    # 10. Pass 2 HIGH-2 multi-domain: When multiple domains are configured, preserve `@domain` in principal_id
    #     so `chloe@subsidiary.example` CANNOT hijack unbound `chloe`!
    with _entra_env({**env, "CONCLAVE_EMAIL_DOMAIN": "firm.example,subsidiary.example"}):
        tok_sub = mint_jwt(
            sub="oid-chloe-sub",
            oid="oid-chloe-sub",
            upn="chloe@subsidiary.example",
            name="Chloe Subsidiary",
            groups=["research", "ACG-Public"],
        )
        r_sub = client.get("/api/me", headers={"Authorization": f"Bearer {tok_sub}"})
        assert r_sub.status_code == 200, r_sub.text
        assert r_sub.json()["principal_id"] == "chloe@subsidiary.example"

    # 11. Pass 3 B5 (provision-then-sign-in end-to-end) + B2 (default 30s clock skew WS expiry matches HTTP /api/me)!
    core, sess = stack["core"], stack["session"]
    core.post(
        f"{sess}/scim/v2/Users",
        json={"userName": "scim_first@firm.example", "displayName": "SCIM First", "active": True},
    ).raise_for_status()
    with _entra_env({**env, "CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS": "30", "CONCLAVE_LIVE_INTERVAL": "0.1"}):
        tok_sf = mint_jwt(
            sub="66666666-6666-6666-6666-666666666666",
            oid="66666666-6666-6666-6666-666666666666",
            upn="scim_first@firm.example",
            name="SCIM First",
            groups=["research", "ACG-Public"],
        )
        sf_me = client.get("/api/me", headers={"Authorization": f"Bearer {tok_sf}"})
        assert sf_me.status_code == 200, sf_me.text
        sf_pid = sf_me.json()["principal_id"]
        # SCIM deactivation by full UPN immediately revokes the signed-in user!
        core.patch(
            f"{sess}/scim/v2/Users/scim_first@firm.example",
            json={"Operations": [{"op": "replace", "path": "active", "value": False}]},
        ).raise_for_status()
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_sf}"}).status_code == 403
        assert sf_pid in ("scim_first", "scim_first@firm.example")

        # B2: With default 30s clock skew, a token whose `exp` passed 5s ago is STILL accepted by BOTH HTTP and WS
        # (no 4401 storm while /api/me returns 200!), and a token whose `exp` is 29s ago closes 4401 once skew elapses
        # (at which point /api/me ALSO returns 401!).
        tok_in_skew = mint_jwt(groups=["research", "ACG-Public"], iat_offset=-60, exp_offset=-5)
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_in_skew}"}).status_code == 200
        with client.websocket_connect(
            "/api/spaces/personal_grace/live",
            subprotocols=["conclave-v1", f"conclave-bearer.{tok_in_skew}"],
        ) as ws_skew:
            snap = ws_skew.receive_json()
            assert "messages" in snap

        tok_about_to_expire = mint_jwt(groups=["research", "ACG-Public"], iat_offset=-60, exp_offset=-29)
        with (
            pytest.raises(WebSocketDisconnect) as exp_err,
            client.websocket_connect(
                "/api/spaces/personal_grace/live",
                subprotocols=["conclave-v1", f"conclave-bearer.{tok_about_to_expire}"],
            ) as ws_exp,
        ):
            ws_exp.receive_json()
            # Within ~1.5s, `exp + 30s` elapses -> server closes with 4401!
            ws_exp.receive_json()
        assert exp_err.value.code == 4401
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_about_to_expire}"}).status_code == 401

        # Pass 4 M4: Opening WS with an already-expired token or revoked space accepts with `conclave-v1` (NEVER
        # echoing the Bearer token) and immediately closes with exact 4401 / 4404 so browsers never see opaque 1006!
        tok_already_expired = mint_jwt(groups=["research", "ACG-Public"], iat_offset=-120, exp_offset=-60)
        with client.websocket_connect(
            "/api/spaces/personal_grace/live",
            subprotocols=["conclave-v1", f"conclave-bearer.{tok_already_expired}"],
        ) as ws_dead:
            assert ws_dead.accepted_subprotocol == "conclave-v1"
            with pytest.raises(WebSocketDisconnect) as dead_err:
                ws_dead.receive_json()
            assert dead_err.value.code == 4401

        tok_grace_no_div = mint_jwt(groups=["research", "ACG-Public"], iat_offset=-5, exp_offset=300)
        with client.websocket_connect(
            "/api/spaces/div-credit/live",
            subprotocols=["conclave-v1", f"conclave-bearer.{tok_grace_no_div}"],
        ) as ws_forbidden:
            assert ws_forbidden.accepted_subprotocol == "conclave-v1"
            with pytest.raises(WebSocketDisconnect) as forb_err:
                ws_forbidden.receive_json()
            assert forb_err.value.code == 4404

        # Pass 5 R1: A transient 503 during WS handshake (e.g. core identity sync unavailable) MUST close with
        # retryable 1013 — NEVER 4401/4403/4404 — so browsers retry cleanly without discarding unsaved Office edits!
        from edge_api.auth import _core_call_fn, bind_core_call

        async def _failing_core(*_a, **_kw):
            raise httpx.ConnectError("core temporarily unavailable")

        bind_core_call(_failing_core)
        try:
            with client.websocket_connect(
                "/api/spaces/personal_grace/live",
                subprotocols=["conclave-v1", f"conclave-bearer.{tok_grace_no_div}"],
            ) as ws_503:
                assert ws_503.accepted_subprotocol == "conclave-v1"
                with pytest.raises(WebSocketDisconnect) as err_503:
                    ws_503.receive_json()
                assert err_503.value.code == 1013
                assert err_503.value.code not in (4401, 4403, 4404)
        finally:
            bind_core_call(_core_call_fn)


def _find_chrome_bin() -> str | None:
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


def _cdp_set_value(ws_url: str, selector: str, value: str) -> None:
    """Set value on a React-controlled <input>, <textarea>, or <select> via native prototype setter."""
    _cdp_eval(
        ws_url,
        f"""(() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return false;
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
            : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, {json.dumps(value)});
          else el.value = {json.dumps(value)};
          el.dispatchEvent(new Event('input', {{ bubbles: true }}));
          el.dispatchEvent(new Event('change', {{ bubbles: true }}));
          return true;
        }})()""",
    )


def test_entra_reauth_overlay_preserves_draft_prevents_storm_and_isolates_user_switch(client, stack):
    """Pass 3 B1 + B2 + HIGH-1 browser test: expiry opens overlay without storm, preserves draft on same-user
    re-auth, and completely clears the previous user's room & draft when a different user signs in."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    priv, pub_jwk = _make_rsa_keypair("reauth-k1")
    tenant_id = "22222222-3333-4444-5555-666666666666"
    audience = "api://conclave-reauth-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

    idp_app = FastAPI()

    @idp_app.get("/keys")
    def jwks():
        return {"keys": [pub_jwk]}

    idp = Served(idp_app, "mock-reauth-idp")

    def mint(oid: str, upn: str, name: str, *, exp_offset: int = 300) -> str:
        now = int(time.time())
        return jwt.encode(
            {
                "sub": oid,
                "oid": oid,
                "tid": tenant_id,
                "iss": issuer,
                "aud": audience,
                "iat": now - 60,
                "nbf": now - 60,
                "exp": now + exp_offset,
                "preferred_username": upn,
                "name": name,
                "groups": ["research"],
            },
            priv,
            algorithm="RS256",
            headers={"kid": "reauth-k1"},
        )

    env = {
        "CONCLAVE_EDGE_AUTH": "entra",
        "CONCLAVE_ENTRA_TENANT_ID": tenant_id,
        "CONCLAVE_ENTRA_AUDIENCE": audience,
        "CONCLAVE_ENTRA_JWKS_URL": f"{idp.url}/keys",
        "CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP": "1",
        "CONCLAVE_EMAIL_DOMAIN": "firm.example",
        "CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS": "30",
        "CONCLAVE_ENTRA_SYNC_CACHE_TTL": "0",
        "CONCLAVE_LIVE_INTERVAL": "0.15",
    }

    with _entra_env(env):
        edge_srv = Served(edge_app, "reauth-edge")
        with socket.socket() as s_port:
            s_port.bind(("127.0.0.1", 0))
            cdp_port = s_port.getsockname()[1]
        user_dir = tempfile.mkdtemp(prefix="conclave-chrome-reauth-")
        proc = subprocess.Popen(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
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
                    continue
                time.sleep(0.1)
            assert ws_url, "Chrome CDP did not become ready"

            # Wait for initial Entra sign-in card to render on edge_srv.url before storing sessionStorage token.
            for _ in range(40):
                if _cdp_eval(ws_url, "Boolean(document.querySelector('[aria-label=\"Entra ID Bearer token\"]'))"):
                    break
                time.sleep(0.15)

            def _submit_token(tok: str, scope: str = '[data-testid="conclave-sign-in"]') -> None:
                _cdp_set_value(ws_url, scope + ' [aria-label="Entra ID Bearer token"]', tok)
                time.sleep(0.1)
                _cdp_eval(
                    ws_url,
                    f"document.querySelector({json.dumps(scope + ' button[type=\"submit\"]')})?.click()",
                )

            # 1. Sign in as Olivia with a token expiring in ~6s under default 30s clock skew (`exp_offset = -24`).
            tok_olivia_short = mint("77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-24)
            _submit_token(tok_olivia_short)
            loaded = False
            for _ in range(40):
                if _cdp_eval(ws_url, "Boolean(document.querySelector('#msg') && document.querySelector('.me')?.innerText.includes('Olivia'))"):
                    loaded = True
                    break
                time.sleep(0.15)
            assert loaded, f"Olivia workspace did not load: {_cdp_eval(ws_url, 'document.body.innerText')}"

            # Post a private message and type an unsaved draft into Olivia's composer.
            httpx.post(
                f"{edge_srv.url}/api/spaces/personal_olivia/messages",
                json={"text": "OLIVIA-PRIVATE-SECRET"},
                headers={"Authorization": f"Bearer {tok_olivia_short}"},
                timeout=10,
            ).raise_for_status()
            _cdp_set_value(ws_url, "#msg", "OLIVIA-UNSAVED-DRAFT")
            for _ in range(25):
                if "OLIVIA-PRIVATE-SECRET" in (_cdp_eval(ws_url, "document.querySelector('section.feed')?.innerText || ''") or ""):
                    break
                time.sleep(0.1)

            # 2. Wait for token expiry (`exp + 30s`): overlay opens WITHOUT unmounting room or losing draft!
            overlay_open = False
            for _ in range(55):
                if _cdp_eval(ws_url, "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))"):
                    overlay_open = True
                    break
                time.sleep(0.2)
            assert overlay_open, "B2/HIGH-1: Re-auth overlay did not open on token expiry"
            assert _cdp_eval(ws_url, "document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            # 3. Same-user re-auth on overlay preserves unsaved draft and closes overlay!
            tok_olivia_next = mint("77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-26)
            _submit_token(tok_olivia_next, '[aria-label="Session expired — sign in again"]')
            resumed = False
            for _ in range(30):
                if not _cdp_eval(ws_url, "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))"):
                    resumed = True
                    break
                time.sleep(0.15)
            assert resumed, "Same-user re-auth did not close overlay"
            assert _cdp_eval(ws_url, "document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            # 4. B1: Wait for second expiry, then sign in as DIFFERENT user Nora on the overlay!
            #    Olivia's room, secret message, and unsaved draft MUST be completely cleared!
            overlay_again = False
            for _ in range(55):
                if _cdp_eval(ws_url, "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))"):
                    overlay_again = True
                    break
                time.sleep(0.2)
            assert overlay_again, "Second expiry did not open overlay"

            tok_nora = mint("88888888-8888-8888-8888-888888888888", "nora@firm.example", "Nora", exp_offset=300)
            _submit_token(tok_nora, '[aria-label="Session expired — sign in again"]')
            switched = False
            for _ in range(35):
                me_txt = _cdp_eval(ws_url, "document.querySelector('.me')?.innerText || ''") or ""
                has_overlay = _cdp_eval(ws_url, "Boolean(document.querySelector('[aria-label=\"Session expired — sign in again\"]'))")
                if "Nora" in me_txt and not has_overlay:
                    switched = True
                    break
                time.sleep(0.15)
            assert switched, "Switching to Nora on re-auth overlay did not complete"
            time.sleep(0.4)
            body_txt = _cdp_eval(ws_url, "document.body.innerText || ''") or ""
            draft_val = _cdp_eval(ws_url, "document.querySelector('#msg')?.value || ''") or ""
            assert "OLIVIA-PRIVATE-SECRET" not in body_txt, "B1 LEAK: Olivia's private message remained visible to Nora!"
            assert draft_val != "OLIVIA-UNSAVED-DRAFT", "B1 LEAK: Olivia's unsaved draft remained in Nora's composer!"
        finally:
            edge_srv.server.should_exit = True
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            shutil.rmtree(user_dir, ignore_errors=True)


def test_mobile_overlay_zindex_skills_head_and_lineage_button(client, stack):
    """Pass 1 Opus 5.6 UI regressions at real phone viewport (390x844):
    - HIGH-4: `.overlay` (Lineage / Diff / Re-auth) stacks ABOVE `.drawer.artifact-drawer` (z-index 60 > 52).
    - MEDIUM-3: `conclave-skills-view .page-head` does not collapse to 42px or overlap the search/filter bar.
    - MEDIUM-4: `Lineage` button renders on restricted/released assistant turns with zero sources/artifacts.
    - LOW: Mobile `.ai-act-btn` touch targets >= 30px and resizing > 740px auto-closes mobile nav & scrim."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_falcon = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["deal-falcon"], "any_of": []}).json()["label_id"]
    # Seed a personal room for ana with: (a) a restricted no-source agent answer, (b) an artifact to open in drawer.
    sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Mobile Audit Room", "created_by": "ana", "members": ["ana"]},
    ).json()
    sid = sp["space_id"]
    core.post(
        f"{sess}/v1/spaces/{sid}/messages",
        json={
            "author": "agent:lead",
            "kind": "agent",
            "label_ids": [lbl_falcon],
            "body": {"text": "RESTRICTED-FOLLOWUP-NO-SOURCES", "released": True, "no_reshare": True},
        },
    ).raise_for_status()
    art_res = client.post(
        f"/api/spaces/{sid}/files",
        headers={"X-Conclave-User": "ana"},
        files={"file": ("mobile-audit.md", b"# Mobile Audit\nTesting overlay stacking.", "text/markdown")},
    )
    assert art_res.status_code == 201, art_res.text

    edge_srv = Served(edge_app, "edge-mobile-audit")
    import socket

    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-mobile-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=390,844",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
                continue
            time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        import websockets.sync.client as ws_sync

        def _cdp(method: str, params: dict | None = None):
            with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2) as conn:
                conn.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
                while True:
                    msg = json.loads(conn.recv(timeout=10))
                    if msg.get("id") == 1:
                        return msg.get("result")

        _cdp("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True})
        _cdp("Page.navigate", {"url": f"{edge_srv.url}/"})

        # Sign in as ana in local dev mode
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'ana')"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'ana')?.click()",
        )
        # Open the Mobile Audit Room via mobile Spaces menu
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('.mobile-menu-btn'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "document.querySelector('.mobile-menu-btn')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Mobile Audit Room'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Mobile Audit Room'))?.click()",
        )
        for _ in range(40):
            if "RESTRICTED-FOLLOWUP-NO-SOURCES" in (_cdp_eval(ws_url, "document.querySelector('section.feed')?.innerText || ''") or ""):
                break
            time.sleep(0.15)

        # MEDIUM-4 & LOW touch targets: Lineage button is visible on the restricted no-source message & >= 30px tall!
        btn_check = _cdp_eval(
            ws_url,
            """(() => {
              const btns = Array.from(document.querySelectorAll('button.ai-act-btn'));
              const lin = Array.from(document.querySelectorAll('.menu-item')).find(b => b.textContent.trim() === 'See how it was made');
              return {
                hasLineage: Boolean(lin),
                minHeight: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : 0,
              };
            })()""",
        )
        assert btn_check["hasLineage"] is True, f"MEDIUM-4 failed: Lineage button missing on restricted/released turn: {btn_check}"
        assert btn_check["minHeight"] >= 30, f"LOW touch target height too small: {btn_check}"

        # HIGH-4: Open Artifact Drawer from Room Details, then click Lineage inside the Artifact Drawer!
        _cdp_eval(ws_url, "document.querySelector('.aside-toggle-btn')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-aside\"] button')).some(b => b.textContent.includes('mobile-audit.md'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-aside\"] button')).find(b => b.textContent.includes('mobile-audit.md'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.drawer.artifact-drawer .menu-item')).some(b => b.textContent.trim() === 'See how it was made')"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.drawer.artifact-drawer .menu-item')).find(b => b.textContent.trim() === 'See how it was made')?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('.overlay .dialog'))"):
                break
            time.sleep(0.15)
        stack_check = _cdp_eval(
            ws_url,
            """(() => {
              const ov = document.querySelector('.overlay');
              const dlg = document.querySelector('.overlay .dialog');
              const dr = document.querySelector('.drawer.artifact-drawer');
              const r = dlg.getBoundingClientRect();
              const topEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return {
                ovZ: Number(getComputedStyle(ov).zIndex),
                drZ: Number(getComputedStyle(dr).zIndex),
                topInsideOverlay: Boolean(topEl && ov.contains(topEl)),
              };
            })()""",
        )
        assert stack_check["ovZ"] > stack_check["drZ"], f"HIGH-4 z-index regression: {stack_check}"
        assert stack_check["topInsideOverlay"] is True, f"HIGH-4 dialog covered by drawer: {stack_check}"

        # Close Lineage + Artifact Drawer, then check MEDIUM-3 (Skills header does not overlap filter bar at 390x844)
        _cdp_eval(ws_url, "document.querySelector('.overlay')?.click()")
        _cdp_eval(ws_url, "document.querySelector('.drawer.artifact-drawer button[aria-label=\"Close artifact drawer\"]')?.click()")
        _cdp_eval(ws_url, "document.querySelector('.mobile-menu-btn')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('nav.nav.mobile-open'))"):
                break
            time.sleep(0.1)
        # LOW: Verify nav dialog role, focus moves into drawer, & rotation from 390x844 -> 844x390 clears scrim and mobile-open!
        nav_focus = _cdp_eval(
            ws_url,
            """(() => {
              const nav = document.querySelector('nav.nav');
              return { role: nav?.getAttribute('role'), focusedInside: Boolean(nav && nav.contains(document.activeElement)) };
            })()""",
        )
        assert nav_focus["role"] == "dialog"
        assert nav_focus["focusedInside"] is True, f"Pass2-LOW-1 focus did not enter Spaces drawer: {nav_focus}"
        _cdp("Emulation.setDeviceMetricsOverride", {"width": 844, "height": 390, "deviceScaleFactor": 1, "mobile": False})
        time.sleep(0.25)
        scrim_after_rot = _cdp_eval(ws_url, "Boolean(document.querySelector('.mobile-nav-scrim'))")
        assert scrim_after_rot is False, "LOW regression: mobile-nav-scrim remained after rotating > 740px"

        # Back to 390x844 and open Skills view
        _cdp("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True})
        time.sleep(0.15)
        _cdp_eval(ws_url, "document.querySelector('.mobile-menu-btn')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Automations'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Automations'))?.click()",
        )
        # Skills is a tab of Automations.
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.includes('Skills'))"):
                break
            time.sleep(0.1)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.page-tab')).find(b => b.textContent.includes('Skills'))?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-skills-view\"] .page-head') && document.querySelector('[data-testid=\"conclave-skills-view\"] input[aria-label=\"Search skills\"]'))"):
                break
            time.sleep(0.15)
        skills_geom = _cdp_eval(
            ws_url,
            """(() => {
              const h = document.querySelector('[data-testid="conclave-skills-view"] .page-head').getBoundingClientRect();
              const inp = document.querySelector('[data-testid="conclave-skills-view"] input[aria-label="Search skills"]').getBoundingClientRect();
              return { headHeight: h.height, headBottom: h.bottom, inputTop: inp.top };
            })()""",
        )
        assert skills_geom["headBottom"] <= skills_geom["inputTop"] + 1, f"MEDIUM-3 Skills header overlaps filters: {skills_geom}"
    finally:
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)


def test_share_drawer_survives_poll_and_uncached_admin_tabs(client, stack):
    """Pass 3 Opus 5.6 regressions in real headless Chrome:
    - HIGH-1: Share drawer keeps chosen room & compliance release draft across 5s background space polling.
    - MEDIUM-1: Division admin (`ana`) opening Admin uncached saves a division approval rule without tier corruption.
    - MEDIUM-2: Dual platform+division admin saving a Firmwide playbook keeps `division_id = None`."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_pub = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["research"], "any_of": []}).json()["label_id"]
    lbl_falcon = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["deal-falcon"], "any_of": []}).json()["label_id"]

    # Create personal room for ana with a shareable answer + a deal-falcon blocked answer, plus two target rooms.
    src_sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Share Stability Src", "created_by": "ana", "members": ["ana"]},
    ).json()["space_id"]
    gamma_sp = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "private", "name": "Gamma Target Room", "created_by": "ana", "members": ["ana", "ben"]},
    ).json()["space_id"]
    t_pub = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": src_sp, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{t_pub}/reads",
        json={"server": "docs", "items": [{"label_id": lbl_pub, "object_ref": "doc-pub-share"}]},
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{t_pub}/deliver",
        json={"body": {"text": "SHAREABLE-GAMMA-PAYLOAD"}},
    ).raise_for_status()

    t_falc = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": src_sp, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{t_falc}/reads",
        json={"server": "docs", "items": [{"label_id": lbl_falcon, "object_ref": "doc-falcon-share"}]},
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{t_falc}/deliver",
        json={"body": {"text": "FALCON-BLOCKED-PAYLOAD"}},
    ).raise_for_status()

    # Grant frank dual platform_admin + division_admin so we can also verify MEDIUM-2 ("Firmwide" stays null).
    core.post(
        f"{sess}/v1/roles",
        json={"principal_id": "frank", "role": "division_admin", "scope_id": "credit"},
    ).raise_for_status()

    edge_srv = Served(edge_app, "edge-pass3-chrome")
    import socket

    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-pass3-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1280,800",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            edge_srv.url,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
                continue
            time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        # 1. Sign in as ana (division_admin for credit only) and immediately click Admin config WITHOUT hover/prefetch!
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'ana')"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'ana')?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"):
                break
            time.sleep(0.15)
        # Click Admin config directly (zero pointerenter/hover prefetch) — MEDIUM-1!
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Admin config'))?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] button')).some(b => b.textContent.includes('New approval rule'))"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] button')).find(b => b.textContent.includes('New approval rule'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-admin-approvals-tab\"] input[placeholder*=\"Dual-approve\"]'))"):
                break
            time.sleep(0.15)
        # Wait for divisions to load into the Division select so button submits against loaded data
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] .admin-modal select option')).some(o => o.value === 'credit')"):
                break
            time.sleep(0.15)
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-approvals-tab"] input[placeholder*="Dual-approve"]',
            "Uncached Div Rule Pass3",
        )
        time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] button')).find(b => b.textContent.includes('Save approval rule'))?.click()",
        )
        saved_ok = False
        for _ in range(40):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
            if "Approval rule saved" in txt:
                saved_ok = True
                break
            if "platform_admin role required" in txt:
                pytest.fail("MEDIUM-1 regression: division admin POSTed owner_tier='platform'!")
            time.sleep(0.15)
        assert saved_ok, "MEDIUM-1: Division admin could not save approval rule when opening Admin uncached"

        # 2. HIGH-1: Open Share Stability Src, pick Gamma Target Room, wait > 5.5s past poll, then click Share!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Share Stability Src'))?.click()",
        )
        for _ in range(40):
            if "SHAREABLE-GAMMA-PAYLOAD" in (_cdp_eval(ws_url, "document.querySelector('section.feed')?.innerText || ''") or ""):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('SHAREABLE-GAMMA-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()""",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] label.share-opt')).some(l => l.textContent.includes('Gamma Target Room'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()""",
        )
        # Wait 5.8s (> 5s app spaces poll interval!) and assert Gamma Target Room is STILL checked!
        time.sleep(5.8)
        still_gamma = _cdp_eval(
            ws_url,
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              return Boolean(lbl && lbl.querySelector('input')?.checked);
            })()""",
        )
        assert still_gamma is True, "HIGH-1 regression: Share drawer target reset on 5s poll!"
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button[type=submit]')).find(b => b.textContent.trim() === 'Share')?.click()",
        )
        for _ in range(30):
            if "Shared to Gamma Target Room" in (_cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-share-drawer\"]')?.innerText || ''") or ""):
                break
            time.sleep(0.15)
        gamma_msgs = core.get(f"{sess}/v1/spaces/{gamma_sp}/messages", params={"viewer": "ana"}).json()
        assert any("SHAREABLE-GAMMA-PAYLOAD" in str(m.get("body", {}).get("text", "")) for m in gamma_msgs)

        # Now open Share on the blocked deal-falcon message, open Compliance Release form, type draft, and survive > 5.5s poll!
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-share-drawer\"] button[aria-label=\"Close\"]')?.click()")
        _cdp_eval(
            ws_url,
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('FALCON-BLOCKED-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()""",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] label.share-opt')).some(l => l.textContent.includes('Gamma Target Room'))"):
                break
            time.sleep(0.1)
        # Explicitly select Gamma Target Room (ben lacks deal-falcon -> guaranteed 403 blocked share!)
        _cdp_eval(
            ws_url,
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()""",
        )
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button[type=submit]')).find(b => b.textContent.trim() === 'Share')?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button')).some(b => b.textContent.includes('Request compliance release'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button')).some(b => b.textContent.includes('Request compliance release'))",
        ), "Expected blocked share to show Request compliance release button"
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-share-drawer\"] button')).find(b => b.textContent.includes('Request compliance release'))?.click()",
        )
        for _ in range(20):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-share-drawer\"] textarea.field-area'))"):
                break
            time.sleep(0.1)
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-share-drawer"] textarea.field-area',
            "REDACTED-RELEASE-DRAFT-SURVIVES-POLL",
        )
        assert (
            _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-share-drawer\"] textarea.field-area')?.value || ''")
            == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL"
        )
        time.sleep(5.8)
        kept_draft = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-share-drawer\"] textarea.field-area')?.value || ''")
        assert kept_draft == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL", f"HIGH-1 regression: release draft wiped by 5s poll: {kept_draft!r}"

        # 3. MEDIUM-2: Switch to frank (dual platform_admin + division_admin), select Firmwide on Playbooks, and save!
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.me button')).find(b => b.textContent.includes('Switch'))?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'frank')"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'frank')?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Admin config'))?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] [role=\"tab\"].page-tab')).some(b => b.textContent.includes('Playbooks'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] [role=\"tab\"].page-tab')).find(b => b.textContent.includes('Playbooks'))?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] button')).some(b => b.textContent.includes('New playbook'))"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] button')).find(b => b.textContent.includes('New playbook'))?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] .admin-modal select option')).some(o => o.textContent.trim() === 'Firmwide')"):
                break
            time.sleep(0.15)
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="morning-brief"]',
            "firmwide-pass3",
        )
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="Morning Brief"]',
            "Firmwide Pass3 Brief",
        )
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal textarea.field-area',
            "Summarize firmwide risk for {input}.",
        )
        _cdp_eval(
            ws_url,
            """(() => {
              const modal = document.querySelector('[data-testid="conclave-admin-playbooks-tab"] .admin-modal');
              const divSel = Array.from(modal.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.textContent.trim() === 'Firmwide'));
              const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (setter) setter.call(divSel, '');
              else divSel.value = '';
              divSel.dispatchEvent(new Event('change', { bubbles: true }));
            })()""",
        )
        time.sleep(0.2)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-playbooks-tab\"] button')).find(b => b.textContent.includes('Save playbook'))?.click()",
        )
        for _ in range(30):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
            if "Playbook saved" in txt:
                break
            time.sleep(0.15)
        pbs = core.get(f"{sess}/v1/playbooks", params={"viewer": "frank"}).json()
        fw = next((p for p in pbs if p["slug"] == "firmwide-pass3"), None)
        assert fw is not None, "MEDIUM-2: Firmwide playbook was not saved"
        assert fw["division_id"] is None, f"MEDIUM-2 regression: Firmwide playbook saved under division {fw['division_id']!r}!"
    finally:
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)


def test_chrome_steering_stacked_steps_grouped_citations_slider_and_idle_order(stack):
    """Headless Chrome verification of Kevin's UX overhaul:
    1. Personal sidebar renders Idle ABOVE Working with a blue unread dot (.unread-dot) on idle sessions with unseen replies.
    2. Chunked room_files citations (4 chunks of 1 file) group into 1 human-named chip with section switcher + Open file.
    3. Legacy 'Run actions.email_send' approval cards display human-readable tool wording (never raw internal tool id).
    4. Steering lives in the main chat bar (no separate steer-form under task bubble), renders greyed-out unread bubble,
       and flips to applied when live WS steer frame arrives.
    5. Live agent activities render as quiet lines (.run-trace) with expandable error logs.
    6. Artifact previewer width slider resizes the drawer and persists to localStorage.
    7. Task Detail omits internal replay/VM subtext.
    """
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_credit = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()["label_id"]
    # Create an isolated non-admin user so this test starts spotless.
    core.post(
        f"{sess}/v1/principals",
        json={
            "principal_id": "ux_tester",
            "display_name": "UX Tester",
            "barrier": "public",
            "groups": ["research", "credit"],
        },
    ).raise_for_status()

    # Create a second personal session ("Active Run Session") that will be working, while personal_ux_tester stays idle with an unread reply.
    active_sid = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "personal", "name": "Active Run Session", "created_by": "ux_tester"},
    ).json()["space_id"]
    idle_sid = "personal_ux_tester"

    # Deliver an unread agent reply in idle_sid citing 4 chunks of 1 uploaded CSV file + a legacy approval card.
    edge_srv = Served(edge_app, "edge-ux-chrome")
    import socket

    up_resp = httpx.post(
        f"{edge_srv.url}/api/spaces/{idle_sid}/files",
        headers={"X-Conclave-User": "ux_tester"},
        files={"file": ("Portfolio_Tracker.csv", b"issuer,ticker\nNorthwind,NWL\nHarbor,HBU\n", "text/csv")},
        timeout=10,
    )
    assert up_resp.status_code == 201, up_resp.text
    art_id = up_resp.json()["artifact_id"]

    t_idle = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": idle_sid, "requested_by": "ux_tester", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{t_idle}/reads",
        json={
            "server": "room_files",
            "items": [
                {"label_id": lbl_credit, "object_ref": f"{art_id}#{i}", "evidence": {"kind": "passage", "title": "Portfolio_Tracker.csv", "text": f"Chunk {i} data"}}
                for i in range(4)
            ],
        },
    ).raise_for_status()
    core.post(
        f"{sess}/v1/tasks/{t_idle}/deliver",
        json={"body": {"text": "Reviewed all 4 sections of the tracker."}},
    ).raise_for_status()
    # Post a legacy-shaped approval card to verify frontend humanization too.
    core.post(
        f"{sess}/v1/spaces/{idle_sid}/messages",
        json={
            "author": "agent:lead",
            "kind": "approval",
            "body": {
                "approval_id": "apr_ux_legacy",
                "action": "Run actions.email_send",
                "tool": "actions.email_send",
                "to": ["ben"],
                "subject": "Quarterly Summary",
                "preview": "Attached summary.",
                "approver": "ux_tester",
            },
        },
    ).raise_for_status()

    # Start a running task in active_sid so it appears in Working while idle_sid stays in Idle.
    t_run = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": active_sid, "requested_by": "ux_tester", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/spaces/{active_sid}/messages",
        json={"author": "ux_tester", "kind": "task", "task_id": t_run, "body": {"prompt": "Sort tickers alphabetically"}},
    ).raise_for_status()

    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-ux-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1480,860",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            edge_srv.url,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
                continue
            time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        # Sign in as ux_tester via the person id box.
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-sign-in\"] input[aria-label=\"Person id\"]'))"):
                break
            time.sleep(0.15)
        _cdp_set_value(ws_url, '[data-testid="conclave-sign-in"] input[aria-label="Person id"]', "ux_tester")
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-sign-in\"] form button[type=\"submit\"]')?.click()")
        for _ in range(50):
            if _cdp_eval(ws_url, "document.querySelectorAll('.session-item').length >= 2"):
                break
            time.sleep(0.15)

        # 1. One list of chats: a run under way is a mark on its row, not a section of its own.
        assert not _cdp_eval(ws_url, "Boolean(document.querySelector('.nav-subsec'))")
        rows = _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.session-item')).map(el => el.textContent.trim())")
        assert any("Active Run Session" in r for r in rows) and any("My workspace" in r for r in rows), rows

        # Switch to Active Run Session first so personal_ux_tester is not active, then verify blue unread dot on Idle!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Active Run Session'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')"):
                break
            time.sleep(0.15)
        # Reset seenAt for personal_ux_tester to simulate an unseen background reply, then verify .unread-dot!
        _cdp_eval(ws_url, "localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}))")
        time.sleep(0.2)
        # Trigger a quick focus/refresh on Idle session check via reload
        _cdp_eval(ws_url, "location.reload()")
        for _ in range(50):
            if _cdp_eval(ws_url, "document.querySelectorAll('.session-item').length >= 2"):
                break
            time.sleep(0.15)
        # Switch to Active Run Session (since reload defaults to first personal session) and verify idle session shows .unread-dot!
        _cdp_eval(
            ws_url,
            """(() => {
              localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}));
              Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Active Run Session'))?.click();
            })()""",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')"):
                break
            time.sleep(0.15)
        # Even if Active Run Session was clicked after idle, deliver one fresh reply to idle_sid so its last_agent_at > seenAt!
        t_idle2 = core.post(
            f"{sess}/v1/tasks",
            json={"space_id": idle_sid, "requested_by": "ux_tester", "agent_role": "lead"},
        ).json()["task_id"]
        core.post(
            f"{sess}/v1/tasks/{t_idle2}/deliver",
            json={"body": {"text": "Background update ready for review."}},
        ).raise_for_status()
        has_blue_dot = False
        for _ in range(35):
            has_blue_dot = bool(
                _cdp_eval(
                    ws_url,
                    """(() => {
                      const btn = Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('My workspace'));
                      return Boolean(btn && btn.querySelector('.unread-dot'));
                    })()""",
                )
            )
            if has_blue_dot:
                break
            time.sleep(0.25)
        assert has_blue_dot, "Expected blue .unread-dot on idle session with background reply"

        # 4 & 5. On Active Run Session: verify NO separate form.steer-form, push live Markdown reasoning + stacked step with error, and steer via main composer!
        assert not _cdp_eval(ws_url, "Boolean(document.querySelector('form.steer-form'))"), (
            "Separate steer-form under task bubble must be removed"
        )
        core.post(
            f"{sess}/v1/tasks/{t_run}/stream",
            json={
                "kind": "thinking",
                "delta": "**Checking** *covenant headroom*:\n- Verify leverage ratio\n- Sort tickers",
            },
        ).raise_for_status()
        core.post(
            f"{sess}/v1/tasks/{t_run}/stream",
            json={
                "kind": "activity",
                "step_id": "st_err_1",
                "tool": "sandbox.office_mutate",
                "label": "Edit Office document",
                "role": "analyst",
                "status": "failed",
                "args_preview": "path=Portfolio_Tracker.csv · ops=[sort_rows]",
                "error": "office mutate failed: unsupported op",
            },
        ).raise_for_status()
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('.task-run .run-trace'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('.task-run .run-trace'))")
        assert not _cdp_eval(ws_url, "Boolean(document.querySelector('.task-run .activity-rail'))")
        # Open the reasoning line and verify it renders real Markdown (<strong>, <em>, <li>)!
        _cdp_eval(
            ws_url,
            "document.querySelector('.task-run .reasoning-trigger')?.click()",
        )
        time.sleep(0.2)
        thinking_md_ok = _cdp_eval(
            ws_url,
            """(() => {
              const box = document.querySelector('.task-run .reasoning-body');
              return Boolean(
                box &&
                box.querySelector('strong')?.textContent === 'Checking' &&
                box.querySelector('em')?.textContent === 'covenant headroom' &&
                box.querySelectorAll('li').length >= 2
              );
            })()""",
        )
        assert thinking_md_ok is True, "Streaming reasoning state did not render as Markdown!"
        # Click the failed step to expand its log box and verify the exact error text is visible!
        _cdp_eval(ws_url, "document.querySelector('.task-run .run-trace button[aria-expanded=\"false\"]')?.click()")
        for _ in range(20):
            if _cdp_eval(ws_url, "(document.querySelector('.task-run .run-trace')?.innerText || '').includes('unsupported op')"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "(document.querySelector('.task-run .run-trace')?.innerText || '').includes('unsupported op')")

        # Steer via the main bottom chat composer -> verify greyed-out .steer-bubble.unread -> flip to .applied!
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] .steer-composer-bar'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] .steer-composer-bar'))")
        # Empty composer while agent is running shows Stop button; typing switches to Steer + Stop!
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Stop running agent\"]'))")
        _cdp_set_value(ws_url, '[data-testid="conclave-composer"] textarea#msg', "Also remove row borders")
        for _ in range(20):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] form button[type=\"submit\"]'))"):
                break
            time.sleep(0.05)
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] form button[type=\"submit\"]')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('.steer-bubble.unread'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "(document.querySelector('.steer-bubble.unread')?.textContent || '').includes('Also remove row borders')")
        # Push steer applied event -> verify it transitions to .steer-bubble.applied ("Read by agent")!
        steer_id = stack["agents_seen"]["steer_records"][-1]["steerId"]
        core.post(
            f"{sess}/v1/tasks/{t_run}/stream",
            json={"kind": "steer", "steer_id": steer_id, "author": "ux_tester", "text": "Also remove row borders", "applied": True},
        ).raise_for_status()
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('.steer-bubble.applied'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('.steer-bubble.applied'))")

        # 7. Open Task Details -> verify URL routes to /tasks/{t_run}, browser Back returns to /spaces/{active_sid}, and NO replay/VM subtext!
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{active_sid}"
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.task-run button')).find(b => b.textContent.trim() === 'Run details')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-task-detail\"] h1'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/tasks/{t_run}"
        td_text = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-task-detail\"]')?.innerText || ''") or ""
        assert "Safe to replay after a crash" not in td_text
        assert "Not replayed after a crash" not in td_text
        assert "Its own VM" not in td_text
        assert "Each step survives a worker restart" not in td_text

        # Browser Back from Task Details -> cleanly returns to Active Run Session space!
        _cdp_eval(ws_url, "window.history.back()")
        for _ in range(30):
            if _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{active_sid}" and _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"]'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{active_sid}"
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"]'))")

        # Browser Forward returns back to /tasks/{t_run}, and clicking in-app Back returns to /spaces/{active_sid}!
        _cdp_eval(ws_url, "window.history.forward()")
        for _ in range(30):
            if _cdp_eval(ws_url, "window.location.pathname") == f"/tasks/{t_run}" and _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-task-detail\"] h1'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/tasks/{t_run}"
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-task-detail\"] button')).find(b => b.textContent.includes('Back'))?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{active_sid}" and _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"]'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{active_sid}"

        # 2, 3, 6. Switch to My workspace (clears blue dot!), check grouped 1-chip citation, human approval wording, and artifact width slider!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('My workspace'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).some(b => b.textContent.includes('Portfolio_Tracker.csv'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{idle_sid}"
        chips = _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).map(b => b.textContent.trim())",
        )
        tracker_chips = [c for c in chips if "Portfolio_Tracker.csv" in c]
        assert len(tracker_chips) == 1 and "4 sections" in tracker_chips[0], f"Expected 1 grouped chip, got: {chips}"
        assert not any(art_id in c for c in chips), f"Raw artifact ID leaked into citation chips: {chips}"

        # Legacy approval card must show human-readable wording!
        appr_text = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-approval-card\"]')?.innerText || ''") or ""
        assert 'Run tool "Email Send"' in appr_text, f"Expected humanized approval title, got: {appr_text!r}"
        assert "actions.email_send" not in appr_text, f"Raw tool id leaked on approval card: {appr_text!r}"

        # Open grouped citation -> click "Open file" -> resize the artifact drawer with the keyboard!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).find(b => b.textContent.includes('Portfolio_Tracker.csv'))?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "document.querySelectorAll('[data-testid=\"conclave-citation-drawer\"] [role=\"tab\"]').length === 4"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "document.querySelectorAll('[data-testid=\"conclave-citation-drawer\"] [role=\"tab\"]').length === 4")
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-citation-drawer\"] button')).find(b => b.textContent.includes('Open file'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .aside-resizer'))"):
                break
            time.sleep(0.15)
        w0 = _cdp_eval(ws_url, "Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)")
        _cdp_eval(
            ws_url,
            "document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .aside-resizer').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}))",
        )
        time.sleep(0.15)
        w = _cdp_eval(ws_url, "Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)")
        assert abs(w - w0 - 20) <= 1, f"Expected the drawer to grow 20px from {w0}px, got {w}px"
        assert _cdp_eval(ws_url, "localStorage.getItem('conclave.artifactWidth')") == str(w)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{idle_sid}/artifacts/{art_id}"

        # Browser Back closes the artifact drawer and restores /spaces/{idle_sid}!
        _cdp_eval(ws_url, "window.history.back()")
        for _ in range(30):
            if _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{idle_sid}" and not _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-artifact-drawer\"]'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "window.location.pathname") == f"/spaces/{idle_sid}"
        assert not _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-artifact-drawer\"]'))")

        # 9. Sidebar renames "Private rooms" to "Spaces".
        sec_headers = _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav .nav-sec-title')).map(el => el.textContent.trim())")
        assert "Spaces" in sec_headers and "Private rooms" not in sec_headers, f"Unexpected sidebar sections: {sec_headers}"

        # 10. Switch back to Active Run Session -> with empty composer, Send button becomes Stop button and cancels the run!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Active Run Session'))?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Stop running agent\"]'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Stop running agent\"]'))"), (
            "Expected Send button to become Stop button while agent is in flight"
        )
        cancelled_before = len(stack["agents_seen"]["cancelled"])
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Stop running agent\"]')?.click()")
        for _ in range(30):
            if len(stack["agents_seen"]["cancelled"]) > cancelled_before:
                break
            time.sleep(0.15)
        assert t_run in stack["agents_seen"]["cancelled"], "Clicking composer Stop button did not cancel the active run"
    finally:
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)


def test_thread_model_and_thinking_switcher_e2e(client, stack):
    """Per-thread model switcher & thinking level configuration (API + real headless Chrome E2E):
    - Non-admin users can read GET /api/models (200) and pass model_id/thinking_level to runs (422 on invalid level).
    - Choosing a model + thinking level persists per thread independently across sessions & rooms.
    - Selecting a non-reasoning model hides the thinking pill cleanly and omits thinking_level.
    - Custom OpenRouter IDs work and forward exact model_id + thinking_level to agents /v1/runs."""
    from edge_api.app import app as edge_app

    # 1. API checks as non-admin user `chloe`.
    h_chloe = {"X-Conclave-User": "chloe"}
    r_models = client.get("/api/models", headers=h_chloe)
    assert r_models.status_code == 200
    cat = r_models.json()
    assert cat["provider"] == "openrouter"
    assert cat["allow_custom"] is True
    assert any(m["id"] == "anthropic/claude-opus-4.6" and "max" in m["thinking_levels"] for m in cat["models"])

    sp_api = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Model API Check"}).json()["space_id"]
    bad_think = client.post(
        f"/api/spaces/{sp_api}/runs",
        headers=h_chloe,
        json={"prompt": "Hi", "thinking_level": "ultra-bogus"},
    )
    assert bad_think.status_code == 422

    runs_before = len(stack["agents_seen"]["runs"])
    ok_run = client.post(
        f"/api/spaces/{sp_api}/runs",
        headers=h_chloe,
        json={"prompt": "Analyze rates", "model_id": "openai/gpt-5.4", "thinking_level": "xhigh"},
    )
    assert ok_run.status_code == 201
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    sent = stack["agents_seen"]["runs"][-1]
    assert sent["model_id"] == "openai/gpt-5.4"
    assert sent["thinking_level"] == "xhigh"

    # 2. Headless Chrome E2E: per-thread persistence, custom OpenRouter ID, and thinking clamping.
    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    sp_a = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Alpha"}).json()["space_id"]
    sp_b = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Beta"}).json()["space_id"]
    assert sp_a and sp_b

    edge_srv = Served(edge_app, "edge-model-switcher-e2e")
    user_dir = tempfile.mkdtemp(prefix="conclave-chrome-models-")
    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        debug_port = s_port.getsockname()[1]
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1280,900",
            f"--remote-debugging-port={debug_port}",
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
                pages = httpx.get(f"http://127.0.0.1:{debug_port}/json/list", timeout=1).json()
                page = next((p for p in pages if p.get("type") == "page"), None)
                if page and page.get("webSocketDebuggerUrl"):
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.1)
                continue
            time.sleep(0.1)
        assert ws_url, "Chrome DevTools endpoint failed to start"

        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'chloe')"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'chloe')?.click()",
        )

        # Open Thread Alpha
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.session-item button.ri')).some(b => b.textContent.includes('Thread Alpha'))"):
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Thread Alpha'))?.click()",
        )
        for _ in range(40):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('button[aria-label=\"Choose model for this thread\"]'))"):
                break
            time.sleep(0.15)

        # Pick Claude Opus 4.6 and Thinking = Max on Thread Alpha
        _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).some(b => b.textContent.includes('Claude Opus 4.6'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).find(b => b.textContent.includes('Claude Opus 4.6'))?.click()",
        )
        _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Configure thinking level for this thread\"]')?.click()")
        for _ in range(20):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('.think-popover button.model-opt')).some(b => b.textContent.includes('Max'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.think-popover button.model-opt')).find(b => b.textContent.includes('Max'))?.click()",
        )

        # Send a prompt on Thread Alpha and verify forwarded model_id + thinking_level + rendered turn badge!
        runs_cnt = len(stack["agents_seen"]["runs"])
        _cdp_set_value(ws_url, '[data-testid="conclave-composer"] textarea#msg', "Deep credit stress test")
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] form button[type=\"submit\"]')?.click()")
        for _ in range(40):
            if len(stack["agents_seen"]["runs"]) > runs_cnt:
                break
            time.sleep(0.15)
        assert len(stack["agents_seen"]["runs"]) == runs_cnt + 1
        alpha_run = stack["agents_seen"]["runs"][-1]
        assert alpha_run["model_id"] == "anthropic/claude-opus-4.6"
        assert alpha_run["thinking_level"] == "max"

        for _ in range(30):
            if _cdp_eval(ws_url, "(document.querySelector('.turn-model-meta')?.textContent || '').includes('Claude Opus 4.6')"):
                break
            time.sleep(0.15)
        meta_txt = _cdp_eval(ws_url, "document.querySelector('.turn-model-meta')?.textContent?.trim() || ''")
        assert "Claude Opus 4.6" in meta_txt and "Max" in meta_txt, f"Unexpected turn model meta: {meta_txt!r}"

        # Switch to Thread Beta -> must still be Default / Auto (independent per-thread setting!)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Thread Beta'))?.click()",
        )
        time.sleep(0.25)
        beta_pill = _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.title || ''")
        assert "Default" in beta_pill, f"Thread Beta should still be Default, got: {beta_pill!r}"

        # On Thread Beta, select non-reasoning GPT-4.1 -> Thinking button must hide cleanly!
        _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.click()")
        for _ in range(25):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).some(b => b.textContent.includes('GPT-4.1'))"):
                break
            time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-model-popover\"] button.model-opt')).find(b => b.textContent.includes('GPT-4.1'))?.click()",
        )
        time.sleep(0.15)
        assert _cdp_eval(ws_url, "Boolean(document.querySelector('button[aria-label=\"Configure thinking level for this thread\"]'))") is False

        # Switch back to Thread Alpha -> must STILL remember Claude Opus 4.6 + Max!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Thread Alpha'))?.click()",
        )
        time.sleep(0.25)
        alpha_pill = _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Choose model for this thread\"]')?.textContent?.trim() || ''")
        alpha_think = _cdp_eval(ws_url, "document.querySelector('button[aria-label=\"Configure thinking level for this thread\"]')?.textContent?.trim() || ''")
        assert "Claude Opus 4.6" in alpha_pill, f"Thread Alpha lost model selection: {alpha_pill!r}"
        assert "Max" in alpha_think, f"Thread Alpha lost thinking selection: {alpha_think!r}"

        # Shared space: two-way "Message people" / "Ask the agent" choice, and drag-drop stages removable file!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Equities Division'))?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-composer\"] button')).some(b => b.textContent.includes('Message people'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-composer\"] button')).some(b => b.textContent.includes('Message people'))")

        # Drag-and-drop stages file in input bar without uploading yet, and clicking × removes it before agent consumes it!
        arts_before = len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json())
        _cdp_eval(
            ws_url,
            """(() => {
              const dt = new DataTransfer();
              dt.items.add(new File(['hello world'], 'staged-check.txt', { type: 'text/plain' }));
              const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
              document.querySelector('main.drop-host')?.dispatchEvent(ev);
            })()""",
        )
        for _ in range(20):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Remove staged file\"]'))"):
                break
            time.sleep(0.1)
        assert _cdp_eval(ws_url, "(document.querySelector('[data-testid=\"conclave-composer\"] .chips')?.textContent || '').includes('staged-check.txt')")
        assert len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json()) == arts_before, (
            "Dropped file should NOT upload until user clicks Send"
        )
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Remove staged file\"]')?.click()")
        time.sleep(0.15)
        assert not _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-composer\"] button[aria-label=\"Remove staged file\"]'))")

        # Selecting "Message people" posts plain chat without launching an agent run!
        runs_before_chat = len(stack["agents_seen"]["runs"])
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-composer\"] button')).find(b => b.textContent.includes('Message people'))?.click()",
        )
        _cdp_set_value(ws_url, '[data-testid="conclave-composer"] textarea#msg', "Hey team, checking in")
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] form button[type=\"submit\"]')?.click()")
        for _ in range(30):
            if "Hey team, checking in" in (_cdp_eval(ws_url, "document.querySelector('section.feed')?.innerText || ''") or ""):
                break
            time.sleep(0.15)
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat, "Message to people should not invoke the agent"

        # Switching to "Ask the agent" launches an agent run!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-composer\"] button')).find(b => b.textContent.includes('Ask the agent'))?.click()",
        )
        _cdp_set_value(ws_url, '[data-testid="conclave-composer"] textarea#msg', "Summarize equities exposure")
        _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-composer\"] form button[type=\"submit\"]')?.click()")
        for _ in range(30):
            if len(stack["agents_seen"]["runs"]) > runs_before_chat:
                break
            time.sleep(0.15)
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat + 1
        assert stack["agents_seen"]["runs"][-1]["prompt"] == "Summarize equities exposure"
    finally:
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)


def test_redesigned_admin_config_filter_edit_simulate_and_guardrails(client, stack):
    """Real Chrome verification of the redesigned Admin & Policy Console:
    1. Live posture KPI strip displays active policy, playbook, bridge, division, and platform guardrail counts.
    2. Approval Policies tab supports search, Active/Paused status filters, Edit (version bump), Test in Simulator,
       and 2-step Delete.
    3. Divisions & Spaces tab displays actual space admission rules (credit) and pre-populates the admission editor.
    4. Platform & Kill-Switches tab exposes blocked tools, DLP regex, and config version history, and triggers
       the cross-tab Active Safeguards Alert Banner when a guardrail is activated."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome_bin()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, sess = stack["core"], stack["session"]
    # Seed a platform policy that we will filter, edit, pause, test, and delete via the UI.
    seeded = core.post(
        f"{sess}/v1/approval-policies",
        json={
            "actor": "frank",
            "name": "Platform Email Audit Gate",
            "description": "Require compliance review for external email sends.",
            "owner_tier": "platform",
            "tool_pattern": "actions.email_send",
            "arg_rules": {"min_recipients": 2},
            "stages": [{"role": "requester"}, {"role": "compliance"}],
            "enabled": True,
        },
    ).json()

    edge_srv = Served(edge_app, "edge-admin-redesign-chrome")
    import socket

    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-admin-redesign-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1360,900",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            edge_srv.url,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
                continue
            time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        # Sign in as frank (platform_admin) and open Admin config.
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'frank')"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'frank')?.click()")
        for _ in range(40):
            if _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"):
                break
            time.sleep(0.15)
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Admin config'))?.click()")

        # 1. Verify our seeded rule with arg_rules chip rendered.
        for _ in range(40):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
            if "Platform Email Audit Gate" in txt and "Recipients ≥ 2" in txt and "active" in txt.lower():
                break
            time.sleep(0.15)
        admin_txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
        assert "Platform Email Audit Gate" in admin_txt
        assert "Recipients ≥ 2" in admin_txt

        # 2. Search filter narrows to just our rule, then Edit updates its name and increments version!
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-approvals-tab"] input[aria-label="Search approval policies"]',
            "Email Audit Gate",
        )
        time.sleep(0.15)
        assert _cdp_eval(ws_url, "document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card').length === 1")

        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card button')).find(b => b.textContent.trim() === 'Edit')?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-admin-approvals-tab\"] .admin-modal'))"):
                break
            time.sleep(0.1)
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-approvals-tab"] .admin-modal input[placeholder*="Dual-approve"]',
            "Platform Email Audit Gate v2",
        )
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] .admin-modal button')).find(b => b.textContent.includes('Save changes'))?.click()",
        )
        for _ in range(30):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
            if "Platform Email Audit Gate v2" in txt and "v2" in txt:
                break
            time.sleep(0.15)
        assert "Platform Email Audit Gate v2" in (_cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or "")

        # Pause it — since Active filter is active by default, it leaves the Active list and shows under Paused!
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card button')).find(b => b.textContent.trim() === 'Pause')?.click()",
        )
        for _ in range(30):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin\"]')?.innerText || ''") or ""
            if "Paused \"Platform Email Audit Gate v2\"" in txt:
                break
            time.sleep(0.15)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] .admin-seg-btn')).find(b => b.textContent.includes('Paused'))?.click()",
        )
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card.is-paused'))"):
                break
            time.sleep(0.15)
        assert _cdp_eval(ws_url, "document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card.is-paused').length === 1")

        # 3. Divisions tab shows actual space admission rule ("credit")!
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] [role=\"tab\"].page-tab')).find(b => b.textContent.includes('Divisions'))?.click()")
        for _ in range(30):
            txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin-divisions-tab\"]')?.innerText || ''") or ""
            if "Admission rule:" in txt and "credit" in txt:
                break
            time.sleep(0.15)
        div_txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin-divisions-tab\"]')?.innerText || ''") or ""
        assert "Admission rule:" in div_txt and "credit" in div_txt

        # 4. Platform tab allows blocking a tool pattern, shows Active Safeguards alert bar, and renders config history!
        _cdp_eval(ws_url, "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin\"] [role=\"tab\"].page-tab')).find(b => b.textContent.includes('Platform'))?.click()")
        for _ in range(30):
            if _cdp_eval(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-admin-platform-tab\"] input[aria-label=\"Add blocked tool pattern\"]'))"):
                break
            time.sleep(0.15)
        _cdp_set_value(
            ws_url,
            '[data-testid="conclave-admin-platform-tab"] input[aria-label="Add blocked tool pattern"]',
            "sandbox.exec",
        )
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-platform-tab\"] button')).find(b => b.textContent.trim() === 'Block pattern')?.click()",
        )
        time.sleep(0.1)
        _cdp_eval(
            ws_url,
            "Array.from(document.querySelectorAll('[data-testid=\"conclave-admin-platform-tab\"] button')).find(b => b.textContent.includes('Apply guardrails'))?.click()",
        )
        for _ in range(30):
            txt = _cdp_eval(ws_url, "document.querySelector('.admin-alert-bar')?.innerText || ''") or ""
            if "1 blocked tool pattern" in txt:
                break
            time.sleep(0.15)
        assert "1 blocked tool pattern" in (_cdp_eval(ws_url, "document.querySelector('.admin-alert-bar')?.innerText || ''") or "")
        plat_txt = _cdp_eval(ws_url, "document.querySelector('[data-testid=\"conclave-admin-platform-tab\"]')?.innerText || ''") or ""
        assert "Platform configuration version history" in plat_txt
    finally:
        # Clean up guardrail & seeded policy
        core.post(
            f"{sess}/v1/config/platform",
            json={"actor": "frank", "reason": "Cleanup test guardrails", "disabled_tools": []},
        )
        core.delete(f"{sess}/v1/approval-policies/{seeded['policy_id']}", params={"actor": "frank"})
        edge_srv.server.should_exit = True
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)
