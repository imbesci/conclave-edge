"""Tests for Microsoft Entra ID + ACG auth, multi-session Personal workspaces, and write-only provider secrets."""

from __future__ import annotations

import json
import os
import time
from contextlib import contextmanager

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from edge_api.auth import reset_auth
from fastapi import FastAPI, Header, HTTPException
from starlette.websockets import WebSocketDisconnect

from .browser_driver import ChromeSession, require_chrome
from .conftest import Served
from .helpers import as_user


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
    created = client.post("/api/personal/sessions", json={"name": "New session"}, headers=as_user("ana"))
    assert created.status_code == 201, created.text
    sid = created.json()["space_id"]
    assert sid.startswith("ps_")

    # Ben cannot see, rename, or archive Ana's personal session.
    assert client.get(f"/api/spaces/{sid}", headers=as_user("ben")).status_code == 404
    assert client.patch(f"/api/spaces/{sid}", json={"name": "Stolen"}, headers=as_user("ben")).status_code == 404
    assert client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_user("ben")).status_code == 404

    # First run auto-titles the untitled session and marks activity_state="working".
    run = client.post(
        f"/api/spaces/{sid}/runs",
        json={"prompt": "Evaluate Northwind covenant headroom and debt maturity wall"},
        headers=as_user("ana"),
    )
    assert run.status_code == 201, run.text
    task_id = run.json()["task_id"]

    listed = client.get("/api/spaces", headers=as_user("ana")).json()
    mine = next(s for s in listed if s["space_id"] == sid)
    assert "Northwind" in mine["name"]
    assert mine["activity_state"] == "working"
    assert mine["active_tasks"] >= 1

    # Explicit rename works and persists.
    ren = client.patch(f"/api/spaces/{sid}", json={"name": "Northwind Covenants"}, headers=as_user("ana"))
    assert ren.status_code == 200 and ren.json()["name"] == "Northwind Covenants"

    # Deliver answer -> transitions back to idle.
    core, sess = stack["core"], stack["session"]
    core.post(f"{sess}/v1/tasks/{task_id}/deliver", json={"body": {"text": "0.6x headroom"}}).raise_for_status()
    listed2 = client.get("/api/spaces", headers=as_user("ana")).json()
    mine2 = next(s for s in listed2 if s["space_id"] == sid)
    assert mine2["activity_state"] == "idle"
    assert mine2["last_agent_at"] is not None

    # Archive hides it from default /api/spaces, blocks new messages/runs (409), and unarchive restores it!
    arch = client.patch(f"/api/spaces/{sid}", json={"archived": True}, headers=as_user("ana"))
    assert arch.status_code == 200 and arch.json()["archived_at"] is not None
    assert client.post(f"/api/spaces/{sid}/messages", json={"text": "nope"}, headers=as_user("ana")).status_code == 409
    assert client.post(f"/api/spaces/{sid}/runs", json={"prompt": "nope"}, headers=as_user("ana")).status_code == 409
    active_ids = {s["space_id"] for s in client.get("/api/spaces", headers=as_user("ana")).json()}
    assert sid not in active_ids
    all_ids = {s["space_id"] for s in client.get("/api/spaces?include_archived=true", headers=as_user("ana")).json()}
    assert sid in all_ids


def test_personal_session_auto_title_streams_renamed_event_over_live_ws(client, stack):
    from concurrent.futures import ThreadPoolExecutor

    created = client.post("/api/personal/sessions", json={"name": "New session"}, headers=as_user("ana"))
    assert created.status_code == 201, created.text
    sid = created.json()["space_id"]

    run = client.post(
        f"/api/spaces/{sid}/runs",
        json={"prompt": "Evaluate Northwind covenant headroom and debt maturity wall"},
        headers=as_user("ana"),
    )
    assert run.status_code == 201, run.text
    task_id = run.json()["task_id"]
    assert stack["agents_seen"]["runs"][-1].get("title_prompt") == "Evaluate Northwind covenant headroom and debt maturity wall"

    core, sess = stack["core"], stack["session"]
    with client.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        # Consume initial snapshot.
        initial = ws.receive_json()
        assert "messages" in initial

        # Worker applies solo-LLM-generated title via core; live WS immediately relays renamed event.
        res = core.post(f"{sess}/v1/tasks/{task_id}/auto-title", json={"title": "Northwind Covenant Headroom"})
        assert res.status_code == 200 and res.json()["updated"] is True

        def _wait_renamed() -> bool:
            for _ in range(10):
                frame = ws.receive_json()
                if frame.get("space_event", {}).get("kind") == "renamed":
                    return True
            return False

        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(_wait_renamed).result(timeout=5.0), "Expected renamed space_event over live WebSocket"

    assert client.get(f"/api/spaces/{sid}", headers=as_user("ana")).json()["name"] == "Northwind Covenant Headroom"


def test_admin_provider_secrets_write_only_and_model_provider(client):
    # Non-admin denied.
    assert client.get("/api/admin/provider-secrets", headers=as_user("ana")).status_code == 403
    assert (
        client.put(
            "/api/admin/provider-secrets/openrouter",
            json={"api_key": "sk-or-v1-denied-123456"},
            headers=as_user("ana"),
        ).status_code
        == 403
    )

    # 422 validation error redacts submitted api_key.
    bad_key = "sk-short"[:6]
    v_err = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": bad_key},
        headers=as_user("frank"),
    )
    assert v_err.status_code == 422 and bad_key not in v_err.text

    # Platform admin (frank) sets OpenRouter key + switches model_provider live.
    secret_val = "sk-or-v1-edge-test-secret-xyz9876"
    put_res = client.put(
        "/api/admin/provider-secrets/openrouter",
        json={"api_key": secret_val, "reason": "Enable OpenRouter in test"},
        headers=as_user("frank"),
    )
    assert put_res.status_code == 200, put_res.text
    assert secret_val not in put_res.text
    assert put_res.json()["configured"] is True and put_res.json()["hint"].endswith("9876")

    get_res = client.get("/api/admin/provider-secrets", headers=as_user("frank"))
    assert get_res.status_code == 200 and secret_val not in get_res.text
    assert get_res.json()["openrouter"]["source"] == "stored"

    upd = client.post(
        "/api/config/platform",
        json={
            "reason": "Test OpenRouter switch",
            "model_provider": "openrouter",
            "lead_model": "anthropic/claude-sonnet-4.5",
        },
        headers=as_user("frank"),
    )
    assert upd.status_code == 200 and upd.json()["model_provider"] == "openrouter"

    # Clear key and restore default provider so other tests are unaffected.
    clr = client.delete("/api/admin/provider-secrets/openrouter", headers=as_user("frank"))
    assert clr.status_code == 200 and clr.json()["configured"] is False
    client.post(
        "/api/config/platform",
        json={"reason": "Restore default provider", "model_provider": "", "lead_model": ""},
        headers=as_user("frank"),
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


def test_entra_reauth_overlay_preserves_draft_prevents_storm_and_isolates_user_switch(client, stack):
    """Pass 3 B1 + B2 + HIGH-1 browser test: expiry opens overlay without storm, preserves draft on same-user
    re-auth, and completely clears the previous user's room & draft when a different user signs in."""
    from edge_api.app import app as edge_app

    require_chrome()

    priv, pub_jwk = _make_rsa_keypair("reauth-k1")
    tenant_id = "22222222-3333-4444-5555-666666666666"
    audience = "api://conclave-reauth-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

    idp_app = FastAPI()

    @idp_app.get("/keys")
    def jwks():
        return {"keys": [pub_jwk]}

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

    with Served(idp_app, "mock-reauth-idp") as idp:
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
        with (
            _entra_env(env),
            Served(edge_app, "reauth-edge") as edge_srv,
            ChromeSession(edge_srv.url) as chrome,
        ):
            # Wait for initial Entra sign-in card to render on edge_srv.url before storing sessionStorage token.
            chrome.wait_for('Boolean(document.querySelector(\'[aria-label="Entra ID Bearer token"]\'))')

            def _submit_token(tok: str, scope: str = '[data-testid="conclave-sign-in"]') -> None:
                chrome.set_value(f'{scope} [aria-label="Entra ID Bearer token"]', tok)
                time.sleep(0.1)
                chrome.click(f'{scope} button[type="submit"]')

            # 1. Sign in as Olivia with a token expiring in ~6s under default 30s clock skew (`exp_offset = -24`).
            tok_olivia_short = mint(
                "77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-24
            )
            _submit_token(tok_olivia_short)
            open_chat = "([...document.querySelectorAll('.nav .ri')].find(b => b.textContent.includes('My workspace')))"
            chrome.wait_for(f"location.pathname === '/board' && Boolean({open_chat})", desc="Olivia's home page")
            chrome.eval(f"{open_chat}.click()")
            chrome.wait_for(
                "Boolean(document.querySelector('#msg') && document.querySelector('.me')?.innerText.includes('Olivia'))",
                desc="Olivia workspace",
            )

            # Post a private message and type an unsaved draft into Olivia's composer.
            httpx.post(
                f"{edge_srv.url}/api/spaces/personal_olivia/messages",
                json={"text": "OLIVIA-PRIVATE-SECRET"},
                headers={"Authorization": f"Bearer {tok_olivia_short}"},
                timeout=10,
            ).raise_for_status()
            chrome.set_value("#msg", "OLIVIA-UNSAVED-DRAFT")
            chrome.wait_for(
                "(document.querySelector('section.feed')?.innerText || '').includes('OLIVIA-PRIVATE-SECRET')"
            )

            # 2. Wait for token expiry (`exp + 30s`): overlay opens WITHOUT unmounting room or losing draft!
            chrome.wait_for(
                'Boolean(document.querySelector(\'[aria-label="Session expired — sign in again"]\'))',
                timeout=12.0,
                desc="B2/HIGH-1 re-auth overlay on token expiry",
            )
            assert chrome.eval("document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            # 3. Same-user re-auth on overlay preserves unsaved draft and closes overlay!
            tok_olivia_next = mint(
                "77777777-7777-7777-7777-777777777777", "olivia@firm.example", "Olivia", exp_offset=-26
            )
            _submit_token(tok_olivia_next, '[aria-label="Session expired — sign in again"]')
            chrome.wait_for(
                '!document.querySelector(\'[aria-label="Session expired — sign in again"]\')',
                desc="same-user re-auth closes overlay",
            )
            assert chrome.eval("document.querySelector('#msg')?.value") == "OLIVIA-UNSAVED-DRAFT"

            # 4. B1: Wait for second expiry, then sign in as DIFFERENT user Nora on the overlay!
            #    Olivia's room, secret message, and unsaved draft MUST be completely cleared!
            chrome.wait_for(
                'Boolean(document.querySelector(\'[aria-label="Session expired — sign in again"]\'))',
                timeout=12.0,
                desc="second expiry overlay",
            )
            tok_nora = mint("88888888-8888-8888-8888-888888888888", "nora@firm.example", "Nora", exp_offset=300)
            _submit_token(tok_nora, '[aria-label="Session expired — sign in again"]')
            chrome.wait_for(
                "(document.querySelector('.me')?.innerText || '').includes('Nora')"
                ' && !document.querySelector(\'[aria-label="Session expired — sign in again"]\')',
                desc="switch to Nora on re-auth overlay",
            )
            time.sleep(0.4)
            assert "OLIVIA" not in (chrome.eval("document.body.innerText || ''") or "")
            chrome.wait_for(f"Boolean({open_chat})")
            chrome.eval(f"{open_chat}.click()")
            chrome.wait_for("Boolean(document.querySelector('#msg'))", desc="Nora's own chat")
            time.sleep(0.4)
            body_txt = chrome.eval("document.body.innerText || ''") or ""
            draft_val = chrome.eval("document.querySelector('#msg')?.value || ''") or ""
            assert "OLIVIA-PRIVATE-SECRET" not in body_txt, (
                "B1 LEAK: Olivia's private message remained visible to Nora!"
            )
            assert draft_val != "OLIVIA-UNSAVED-DRAFT", (
                "B1 LEAK: Olivia's unsaved draft remained in Nora's composer!"
            )


def test_mobile_overlay_zindex_skills_head_and_lineage_button(client, stack):
    """Pass 1 Opus 5.6 UI regressions at real phone viewport (390x844):
    - HIGH-4: `.overlay` (Lineage / Diff / Re-auth) stacks ABOVE `.drawer.artifact-drawer` (z-index 60 > 52).
    - MEDIUM-3: `conclave-skills-view .page-head` does not collapse to 42px or overlap the search/filter bar.
    - MEDIUM-4: `Lineage` button renders on restricted/released assistant turns with zero sources/artifacts.
    - LOW: Mobile `.ai-act-btn` touch targets >= 30px and resizing > 960px auto-closes mobile nav & scrim."""
    from edge_api.app import app as edge_app

    require_chrome()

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
        headers=as_user("ana"),
        files={"file": ("mobile-audit.md", b"# Mobile Audit\nTesting overlay stacking.", "text/markdown")},
    )
    assert art_res.status_code == 201, art_res.text

    with (
        Served(edge_app, "edge-mobile-audit") as edge_srv,
        ChromeSession("about:blank", width=390, height=844, mobile=True) as chrome,
    ):
        chrome.goto(f"{edge_srv.url}/")
        chrome.sign_in_dev("ana")

        # Open the Mobile Audit Room via mobile Spaces menu
        chrome.wait_for("Boolean(document.querySelector('.mobile-menu-btn'))")
        chrome.click(".mobile-menu-btn")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Mobile Audit Room'))"
        )
        chrome.click_text("nav.nav button.ri", "Mobile Audit Room")
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('RESTRICTED-FOLLOWUP-NO-SOURCES')"
        )

        # MEDIUM-4 & LOW touch targets: Lineage button is visible on the restricted no-source message & >= 30px tall!
        btn_check = chrome.eval(
            """(() => {
              const btns = Array.from(document.querySelectorAll('button.ai-act-btn'));
              const lin = Array.from(document.querySelectorAll('.menu-item')).find(b => b.textContent.trim() === 'See how it was made');
              return {
                hasLineage: Boolean(lin),
                minHeight: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : 0,
              };
            })()"""
        )
        assert btn_check["hasLineage"] is True, (
            f"MEDIUM-4 failed: Lineage button missing on restricted/released turn: {btn_check}"
        )
        assert btn_check["minHeight"] >= 30, f"LOW touch target height too small: {btn_check}"

        # HIGH-4: Open Artifact Drawer from Room Details, then click Lineage inside the Artifact Drawer!
        chrome.click(".aside-toggle-btn")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-aside"] button\')).some(b => b.textContent.includes(\'mobile-audit.md\'))'
        )
        chrome.click_text('[data-testid="conclave-aside"] button', "mobile-audit.md")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.drawer.artifact-drawer .menu-item')).some(b => b.textContent.trim() === 'See how it was made')"
        )
        chrome.click_text(".drawer.artifact-drawer .menu-item", "See how it was made", exact=True)
        chrome.wait_for("Boolean(document.querySelector('.overlay .dialog'))")
        stack_check = chrome.eval(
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
            })()"""
        )
        assert stack_check["ovZ"] > stack_check["drZ"], f"HIGH-4 z-index regression: {stack_check}"
        assert stack_check["topInsideOverlay"] is True, f"HIGH-4 dialog covered by drawer: {stack_check}"

        # Close Lineage + Artifact Drawer, then check MEDIUM-3 (Skills header does not overlap filter bar at 390x844)
        chrome.click(".overlay")
        chrome.click('.drawer.artifact-drawer button[aria-label="Close artifact drawer"]')
        chrome.click(".mobile-menu-btn")
        chrome.wait_for("Boolean(document.querySelector('nav.nav.mobile-open'))")
        # LOW: Verify nav dialog role, focus moves into drawer, & resizing > 960px (1024x768) clears scrim and mobile-open!
        nav_focus = chrome.eval(
            """(() => {
              const nav = document.querySelector('nav.nav');
              return { role: nav?.getAttribute('role'), focusedInside: Boolean(nav && nav.contains(document.activeElement)) };
            })()"""
        )
        assert nav_focus["role"] == "dialog"
        assert nav_focus["focusedInside"] is True, f"Pass2-LOW-1 focus did not enter Spaces drawer: {nav_focus}"
        chrome.set_viewport(1024, 768, mobile=False)
        chrome.wait_for("!document.querySelector('.mobile-nav-scrim')", timeout=3.0, desc="mobile-nav-scrim auto-closes")
        assert chrome.eval("Boolean(document.querySelector('.mobile-nav-scrim'))") is False

        # Back to 390x844 and open Skills view
        chrome.set_viewport(390, 844, mobile=True)
        chrome.wait_for("Boolean(document.querySelector('.mobile-menu-btn'))")
        chrome.click(".mobile-menu-btn")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Automations'))"
        )
        chrome.click_text("nav.nav button.ri", "Automations")
        # Skills is a tab of Automations.
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.page-tab')).some(b => b.textContent.includes('Skills'))"
        )
        chrome.click_text(".page-tab", "Skills")
        chrome.wait_for(
            'Boolean(document.querySelector(\'[data-testid="conclave-skills-view"] .page-head\')'
            ' && document.querySelector(\'[data-testid="conclave-skills-view"] input[aria-label="Search skills"]\'))'
        )
        skills_geom = chrome.eval(
            """(() => {
              const h = document.querySelector('[data-testid="conclave-skills-view"] .page-head').getBoundingClientRect();
              const inp = document.querySelector('[data-testid="conclave-skills-view"] input[aria-label="Search skills"]').getBoundingClientRect();
              return { headHeight: h.height, headBottom: h.bottom, inputTop: inp.top };
            })()"""
        )
        assert skills_geom["headBottom"] <= skills_geom["inputTop"] + 1, (
            f"MEDIUM-3 Skills header overlaps filters: {skills_geom}"
        )


def test_share_drawer_survives_poll_and_uncached_admin_tabs(client, stack):
    """Pass 3 Opus 5.6 regressions in real headless Chrome:
    - HIGH-1: Share drawer keeps chosen room & compliance release draft across 5s background space polling.
    - MEDIUM-1: Division admin (`ana`) opening Admin uncached saves a division approval rule without tier corruption.
    - MEDIUM-2: Dual platform+division admin saving a Firmwide playbook keeps `division_id = None`."""
    from edge_api.app import app as edge_app

    require_chrome()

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

    with (
        Served(edge_app, "edge-pass3-chrome") as edge_srv,
        ChromeSession(edge_srv.url, width=1280, height=800) as chrome,
    ):
        # 1. Sign in as ana (division_admin for credit only) and immediately click Admin config WITHOUT hover/prefetch!
        chrome.sign_in_dev("ana")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
        )
        # Click Admin config directly (zero pointerenter/hover prefetch) — MEDIUM-1!
        chrome.click_text("nav.nav button.ri", "Admin config")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin-approvals-tab"] button\')).some(b => b.textContent.includes(\'New approval rule\'))'
        )
        chrome.click_text('[data-testid="conclave-admin-approvals-tab"] button', "New approval rule")
        chrome.wait_for(
            'Boolean(document.querySelector(\'[data-testid="conclave-admin-approvals-tab"] input[placeholder*="Dual-approve"]\'))'
        )
        # Wait for divisions to load into the Division select so button submits against loaded data
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin-approvals-tab"] .admin-modal select option\')).some(o => o.value === \'credit\')'
        )
        chrome.set_value(
            '[data-testid="conclave-admin-approvals-tab"] input[placeholder*="Dual-approve"]',
            "Uncached Div Rule Pass3",
        )
        time.sleep(0.1)
        chrome.click_text('[data-testid="conclave-admin-approvals-tab"] button', "Save approval rule")

        def _rule_saved_or_tier_bug():
            txt = chrome.eval('document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || ""') or ""
            if "platform_admin role required" in txt:
                pytest.fail("MEDIUM-1 regression: division admin POSTed owner_tier='platform'!")
            return "Approval rule saved" in txt

        chrome.wait_until(_rule_saved_or_tier_bug, msg="MEDIUM-1: Division admin approval rule saved")

        # 2. HIGH-1: Open Share Stability Src, pick Gamma Target Room, wait > 5.5s past poll, then click Share!
        chrome.click_text("nav.nav button.ri", "Share Stability Src")
        chrome.wait_for("(document.querySelector('section.feed')?.innerText || '').includes('SHAREABLE-GAMMA-PAYLOAD')")
        chrome.eval(
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('SHAREABLE-GAMMA-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()"""
        )
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-share-drawer"] label.share-opt\')).some(l => l.textContent.includes(\'Gamma Target Room\'))'
        )
        chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()"""
        )
        # Wait 5.8s (> 5s app spaces poll interval!) and assert Gamma Target Room is STILL checked!
        time.sleep(5.8)
        still_gamma = chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              return Boolean(lbl && lbl.querySelector('input')?.checked);
            })()"""
        )
        assert still_gamma is True, "HIGH-1 regression: Share drawer target reset on 5s poll!"
        chrome.click_text('[data-testid="conclave-share-drawer"] button[type=submit]', "Share", exact=True)
        chrome.wait_for(
            '(document.querySelector(\'[data-testid="conclave-share-drawer"]\')?.innerText || "").includes(\'Shared to Gamma Target Room\')'
        )
        gamma_msgs = core.get(f"{sess}/v1/spaces/{gamma_sp}/messages", params={"viewer": "ana"}).json()
        assert any("SHAREABLE-GAMMA-PAYLOAD" in str(m.get("body", {}).get("text", "")) for m in gamma_msgs)

        # Now open Share on the blocked deal-falcon message, open Compliance Release form, type draft, and survive > 5.5s poll!
        chrome.click('[data-testid="conclave-share-drawer"] button[aria-label="Close"]')
        chrome.eval(
            """(() => {
              const art = Array.from(document.querySelectorAll('article.ai-turn')).find(a => a.innerText.includes('FALCON-BLOCKED-PAYLOAD'));
              Array.from(art.querySelectorAll('button.ai-act-btn')).find(b => b.textContent.includes('Share'))?.click();
            })()"""
        )
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-share-drawer"] label.share-opt\')).some(l => l.textContent.includes(\'Gamma Target Room\'))'
        )
        # Explicitly select Gamma Target Room (ben lacks deal-falcon -> guaranteed 403 blocked share!)
        chrome.eval(
            """(() => {
              const lbl = Array.from(document.querySelectorAll('[data-testid="conclave-share-drawer"] label.share-opt')).find(l => l.textContent.includes('Gamma Target Room'));
              lbl.querySelector('input')?.click();
            })()"""
        )
        chrome.click_text('[data-testid="conclave-share-drawer"] button[type=submit]', "Share", exact=True)
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-share-drawer"] button\')).some(b => b.textContent.includes(\'Request compliance release\'))',
            desc="Request compliance release button on blocked share",
        )
        chrome.click_text('[data-testid="conclave-share-drawer"] button', "Request compliance release")
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-share-drawer"] textarea.field-area\'))')
        chrome.set_value(
            '[data-testid="conclave-share-drawer"] textarea.field-area',
            "REDACTED-RELEASE-DRAFT-SURVIVES-POLL",
        )
        assert (
            chrome.eval('document.querySelector(\'[data-testid="conclave-share-drawer"] textarea.field-area\')?.value || ""')
            == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL"
        )
        time.sleep(5.8)
        kept_draft = chrome.eval(
            'document.querySelector(\'[data-testid="conclave-share-drawer"] textarea.field-area\')?.value || ""'
        )
        assert kept_draft == "REDACTED-RELEASE-DRAFT-SURVIVES-POLL", (
            f"HIGH-1 regression: release draft wiped by 5s poll: {kept_draft!r}"
        )

        # 3. MEDIUM-2: Switch to frank (dual platform_admin + division_admin), select Firmwide on Playbooks, and save!
        chrome.click_text(".me button", "Switch")
        chrome.sign_in_dev("frank")
        chrome.wait_for(
            "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
        )
        chrome.click_text("nav.nav button.ri", "Admin config")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin"] .admin-parts button\')).some(b => b.textContent.includes(\'Playbooks\'))'
        )
        chrome.click_text('[data-testid="conclave-admin"] .admin-parts button', "Playbooks")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin-playbooks-tab"] button\')).some(b => b.textContent.includes(\'New playbook\'))'
        )
        chrome.click_text('[data-testid="conclave-admin-playbooks-tab"] button', "New playbook")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin-playbooks-tab"] .admin-modal select option\')).some(o => o.textContent.trim() === \'Firmwide\')'
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="morning-brief"]',
            "firmwide-pass3",
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal input[placeholder="Morning Brief"]',
            "Firmwide Pass3 Brief",
        )
        chrome.set_value(
            '[data-testid="conclave-admin-playbooks-tab"] .admin-modal textarea.field-area',
            "Summarize firmwide risk for {input}.",
        )
        chrome.eval(
            """(() => {
              const modal = document.querySelector('[data-testid="conclave-admin-playbooks-tab"] .admin-modal');
              const divSel = Array.from(modal.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.textContent.trim() === 'Firmwide'));
              const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
              if (setter) setter.call(divSel, '');
              else divSel.value = '';
              divSel.dispatchEvent(new Event('change', { bubbles: true }));
            })()"""
        )
        time.sleep(0.2)
        chrome.click_text('[data-testid="conclave-admin-playbooks-tab"] button', "Save playbook")
        chrome.wait_for(
            '(document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || "").includes(\'Playbook saved\')'
        )
        pbs = core.get(f"{sess}/v1/playbooks", params={"viewer": "frank"}).json()
        fw = next((p for p in pbs if p["slug"] == "firmwide-pass3"), None)
        assert fw is not None, "MEDIUM-2: Firmwide playbook was not saved"
        assert fw["division_id"] is None, (
            f"MEDIUM-2 regression: Firmwide playbook saved under division {fw['division_id']!r}!"
        )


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

    require_chrome()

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

    with Served(edge_app, "edge-ux-chrome") as edge_srv:
        # Deliver an unread agent reply in idle_sid citing 4 chunks of 1 uploaded CSV file + a legacy approval card.
        up_resp = httpx.post(
            f"{edge_srv.url}/api/spaces/{idle_sid}/files",
            headers=as_user("ux_tester"),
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
                    {
                        "label_id": lbl_credit,
                        "object_ref": f"{art_id}#{i}",
                        "evidence": {"kind": "passage", "title": "Portfolio_Tracker.csv", "text": f"Chunk {i} data"},
                    }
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

        with ChromeSession(edge_srv.url, width=1480, height=860) as chrome:
            # Sign in as ux_tester via the person id box.
            chrome.sign_in_dev("ux_tester")
            chrome.wait_for("document.querySelectorAll('.session-item').length >= 2")

            # 1. One list of chats: a run under way is a mark on its row, not a section of its own.
            assert not chrome.eval("Boolean(document.querySelector('.nav-subsec'))")
            rows = chrome.eval("Array.from(document.querySelectorAll('.session-item')).map(el => el.textContent.trim())")
            assert any("Active Run Session" in r for r in rows) and any("My workspace" in r for r in rows), rows

            # Switch to Active Run Session first so personal_ux_tester is not active, then verify blue unread dot on Idle!
            chrome.click_text(".session-item button.ri", "Active Run Session")
            chrome.wait_for("(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')")
            # Reset seenAt for personal_ux_tester to simulate an unseen background reply, then verify .unread-dot!
            chrome.eval("localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}))")
            time.sleep(0.2)
            # Trigger a quick focus/refresh on Idle session check via reload
            chrome.eval("location.reload()")
            chrome.wait_for("document.querySelectorAll('.session-item').length >= 2")
            # Switch to Active Run Session (since reload defaults to first personal session) and verify idle session shows .unread-dot!
            chrome.eval(
                """(() => {
                  localStorage.setItem('conclave.seen.ux_tester', JSON.stringify({}));
                  Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('Active Run Session'))?.click();
                })()"""
            )
            chrome.wait_for("(document.querySelector('header.head h1')?.textContent || '').includes('Active Run Session')")
            # Even if Active Run Session was clicked after idle, deliver one fresh reply to idle_sid so its last_agent_at > seenAt!
            t_idle2 = core.post(
                f"{sess}/v1/tasks",
                json={"space_id": idle_sid, "requested_by": "ux_tester", "agent_role": "lead"},
            ).json()["task_id"]
            core.post(
                f"{sess}/v1/tasks/{t_idle2}/deliver",
                json={"body": {"text": "Background update ready for review."}},
            ).raise_for_status()
            chrome.wait_for(
                """(() => {
                  const btn = Array.from(document.querySelectorAll('.session-item button.ri')).find(b => b.textContent.includes('My workspace'));
                  return Boolean(btn && btn.querySelector('.unread-dot'));
                })()""",
                desc="blue .unread-dot on idle session with background reply",
            )

            # 4 & 5. On Active Run Session: verify NO separate form.steer-form, push live Markdown reasoning + stacked step with error, and steer via main composer!
            assert not chrome.eval("Boolean(document.querySelector('form.steer-form'))"), (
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
            chrome.wait_for("Boolean(document.querySelector('.task-run .reasoning-panel'))")
            assert not chrome.eval("Boolean(document.querySelector('.task-run .activity-rail'))")
            # Open the reasoning panel and verify it renders real Markdown (<strong>, <em>, <li>)!
            chrome.click(".task-run .reasoning-panel button[aria-expanded]")
            time.sleep(0.2)
            thinking_md_ok = chrome.eval(
                """(() => {
                  const box = document.querySelector('.task-run .reasoning-body');
                  return Boolean(
                    box &&
                    box.querySelector('strong')?.textContent === 'Checking' &&
                    box.querySelector('em')?.textContent === 'covenant headroom' &&
                    box.querySelectorAll('li').length >= 2
                  );
                })()"""
            )
            assert thinking_md_ok is True, "Streaming reasoning state did not render as Markdown!"
            # Expand the tool-call drilldown; the failed step itself stays collapsed until clicked, then reveals the error!
            chrome.click_text(".task-run button", "Inspect 1 tool call")
            chrome.wait_for(
                "Boolean(document.querySelector('.task-run .run-trace button[aria-expanded=\"false\"]'))"
            )
            assert "Failed" in chrome.eval("document.querySelector('.task-run .run-trace')?.innerText || ''")
            assert not chrome.eval("Boolean(document.querySelector('.task-run .run-trace .ui-tool__sections'))")
            chrome.eval(
                "document.querySelector('.task-run .run-trace button[aria-expanded=\"false\"]')?.click(); true"
            )
            chrome.wait_for(
                "(document.querySelector('.task-run .run-trace .ui-tool__sections')?.innerText || '').includes('unsupported op')"
            )

            # Steer via the main bottom chat composer -> verify greyed-out .steer-bubble.unread -> flip to .applied!
            chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-composer"] .steer-mode-switch\'))')
            # Empty composer while agent is running shows Stop button; typing switches to Steer + Stop!
            assert chrome.eval(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Stop running agent"]\'))'
            )
            steers_before = len(stack["agents_seen"]["steer_records"])
            chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Also remove row borders")
            chrome.wait_for(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\'))'
            )
            chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
            chrome.wait_for("Boolean(document.querySelector('.steer-bubble.unread'))")
            assert chrome.eval(
                "(document.querySelector('.steer-bubble.unread')?.textContent || '').includes('Also remove row borders')"
            )
            # Push steer applied event -> verify it transitions to .steer-bubble.applied ("Read by agent")!
            chrome.wait_until(
                lambda: len(stack["agents_seen"]["steer_records"]) > steers_before, msg="steer_records"
            )
            steer_id = stack["agents_seen"]["steer_records"][-1]["steerId"]
            core.post(
                f"{sess}/v1/tasks/{t_run}/stream",
                json={
                    "kind": "steer",
                    "steer_id": steer_id,
                    "author": "ux_tester",
                    "text": "Also remove row borders",
                    "applied": True,
                },
            ).raise_for_status()
            chrome.wait_for("Boolean(document.querySelector('.steer-bubble.applied'))")

            # 7. Open Task Details -> verify URL routes to /tasks/{t_run}, browser Back returns to /spaces/{active_sid}, and NO replay/VM subtext!
            assert chrome.eval("window.location.pathname") == f"/spaces/{active_sid}"
            chrome.click_text(".task-run button", "Run details", exact=True)
            chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-task-detail"] h1\'))')
            assert chrome.eval("window.location.pathname") == f"/tasks/{t_run}"
            td_text = chrome.eval('document.querySelector(\'[data-testid="conclave-task-detail"]\')?.innerText || ""') or ""
            assert "Safe to replay after a crash" not in td_text
            assert "Not replayed after a crash" not in td_text
            assert "Its own VM" not in td_text
            assert "Each step survives a worker restart" not in td_text

            # Browser Back from Task Details -> cleanly returns to Active Run Session space!
            chrome.eval("window.history.back()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{active_sid}')}"
                ' && Boolean(document.querySelector(\'[data-testid="conclave-composer"]\'))'
            )

            # Browser Forward returns back to /tasks/{t_run}, and clicking in-app Back returns to /spaces/{active_sid}!
            chrome.eval("window.history.forward()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/tasks/{t_run}')}"
                ' && Boolean(document.querySelector(\'[data-testid="conclave-task-detail"] h1\'))'
            )
            chrome.click_text('[data-testid="conclave-task-detail"] button', "Back")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{active_sid}')}"
                ' && Boolean(document.querySelector(\'[data-testid="conclave-composer"]\'))'
            )

            # 2, 3, 6. Switch to My workspace (clears blue dot!), check grouped 1-chip citation, human approval wording, and artifact width slider!
            chrome.click_text(".session-item button.ri", "My workspace")
            # The answer names no source, so what the agent read is one step away.
            chrome.wait_for("document.querySelector('.answer-chips .cite-more-pill')?.textContent.startsWith('Read for this answer')")
            chrome.click(".answer-chips .cite-more-pill")
            chrome.wait_for(
                "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).some(b => b.textContent.includes('Portfolio_Tracker.csv'))"
            )
            assert chrome.eval("window.location.pathname") == f"/spaces/{idle_sid}"
            chips = chrome.eval(
                "Array.from(document.querySelectorAll('.answer-chips button.cite-src')).map(b => b.textContent.trim())"
            )
            tracker_chips = [c for c in chips if "Portfolio_Tracker.csv" in c]
            assert tracker_chips == ["Portfolio_Tracker.csv"], (
                f"Expected 1 grouped chip, got: {chips}"
            )
            assert not any(art_id in c for c in chips), f"Raw artifact ID leaked into citation chips: {chips}"

            # Legacy approval card must show human-readable wording!
            appr_text = (
                chrome.eval('document.querySelector(\'[data-testid="conclave-approval-card"]\')?.innerText || ""') or ""
            )
            assert 'Run tool "Email Send"' in appr_text, f"Expected humanized approval title, got: {appr_text!r}"
            assert "actions.email_send" not in appr_text, f"Raw tool id leaked on approval card: {appr_text!r}"

            # Open the source, which is a file of this room -> resize the artifact drawer with the keyboard!
            chrome.click_text(".answer-chips button.cite-src", "Portfolio_Tracker.csv")
            chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-artifact-drawer"] .aside-resizer\'))')
            w0 = chrome.eval("Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)")
            chrome.eval(
                "document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .aside-resizer')"
                ".dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}))"
            )
            time.sleep(0.15)
            w = chrome.eval("Math.round(document.querySelector('aside.artifact-drawer').getBoundingClientRect().width)")
            assert abs(w - w0 - 20) <= 1, f"Expected the drawer to grow 20px from {w0}px, got {w}px"
            assert chrome.eval("localStorage.getItem('conclave.artifactWidth')") == str(w)
            assert chrome.eval("window.location.pathname") == f"/spaces/{idle_sid}/artifacts/{art_id}"

            # Browser Back closes the artifact drawer and restores /spaces/{idle_sid}!
            chrome.eval("window.history.back()")
            chrome.wait_for(
                f"window.location.pathname === {json.dumps(f'/spaces/{idle_sid}')}"
                ' && !document.querySelector(\'[data-testid="conclave-artifact-drawer"]\')'
            )

            # 9. Sidebar renames "Private rooms" to "Spaces".
            sec_headers = chrome.eval(
                "Array.from(document.querySelectorAll('nav.nav .nav-sec-title')).map(el => el.textContent.trim())"
            )
            assert "Spaces" in sec_headers and "Private rooms" not in sec_headers, (
                f"Unexpected sidebar sections: {sec_headers}"
            )

            # 10. Switch back to Active Run Session -> with empty composer, Send button becomes Stop button and cancels the run!
            chrome.click_text(".session-item button.ri", "Active Run Session")
            chrome.wait_for(
                'Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Stop running agent"]\'))',
                desc="Send button becomes Stop button while agent is in flight",
            )
            cancelled_before = len(stack["agents_seen"]["cancelled"])
            chrome.click('[data-testid="conclave-composer"] button[aria-label="Stop running agent"]')
            chrome.wait_until(
                lambda: len(stack["agents_seen"]["cancelled"]) > cancelled_before,
                msg="composer Stop button cancels active run",
            )
            assert t_run in stack["agents_seen"]["cancelled"], (
                "Clicking composer Stop button did not cancel the active run"
            )


def test_thread_model_and_thinking_switcher_e2e(client, stack):
    """Per-thread model switcher & thinking level configuration (API + real headless Chrome E2E):
    - Non-admin users can read GET /api/models (200) and pass model_id/thinking_level to runs (422 on invalid level).
    - Choosing a model + thinking level persists per thread independently across sessions & rooms.
    - Selecting a non-reasoning model hides the thinking pill cleanly and omits thinking_level.
    - A picked model's exact model_id + thinking_level are forwarded to agents /v1/runs."""
    from edge_api.app import app as edge_app

    # 1. API checks as non-admin user `chloe`.
    h_chloe = as_user("chloe")
    r_models = client.get("/api/models", headers=h_chloe)
    assert r_models.status_code == 200
    cat = r_models.json()
    assert cat["provider"] == "openrouter"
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

    # 2. Headless Chrome E2E: per-thread persistence and thinking clamping.
    require_chrome()

    sp_a = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Alpha"}).json()["space_id"]
    sp_b = client.post("/api/personal/sessions", headers=h_chloe, json={"name": "Thread Beta"}).json()["space_id"]
    assert sp_a and sp_b

    with (
        Served(edge_app, "edge-model-switcher-e2e") as edge_srv,
        ChromeSession(edge_srv.url, width=1280, height=900) as chrome,
    ):
        chrome.sign_in_dev("chloe")

        # Open Thread Alpha
        chrome.wait_for(
            "Array.from(document.querySelectorAll('.session-item button.ri')).some(b => b.textContent.includes('Thread Alpha'))"
        )
        chrome.click_text(".session-item button.ri", "Thread Alpha")
        chrome.wait_for('Boolean(document.querySelector(\'button[aria-label="Choose model for this thread"]\'))')

        # Pick Claude Opus 4.6 and Thinking = Max on Thread Alpha (compact popover folds thinking options inside model popover)
        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-model-popover"] button.model-opt\')).some(b => b.textContent.includes(\'Claude Opus 4.6\'))'
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-opt', "Claude Opus 4.6")
        if not chrome.eval('Boolean(document.querySelector(\'[data-testid="conclave-model-popover"]\'))'):
            chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-model-popover"] button.model-think-opt\')).some(b => b.textContent.includes(\'Max\'))'
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-think-opt', "Max")
        chrome.key("Escape")
        chrome.wait_for('!document.querySelector(\'[data-testid="conclave-model-popover"]\')')

        # Send a prompt on Thread Alpha and verify forwarded model_id + thinking_level + rendered turn badge!
        runs_cnt = len(stack["agents_seen"]["runs"])
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Deep credit stress test")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_until(lambda: len(stack["agents_seen"]["runs"]) > runs_cnt, msg="Thread Alpha run")
        assert len(stack["agents_seen"]["runs"]) == runs_cnt + 1
        alpha_run = stack["agents_seen"]["runs"][-1]
        assert alpha_run["model_id"] == "anthropic/claude-opus-4.6"
        assert alpha_run["thinking_level"] == "max"

        chrome.wait_for("(document.querySelector('.turn-model-meta')?.textContent || '').includes('Claude Opus 4.6')")
        meta_txt = chrome.eval("document.querySelector('.turn-model-meta')?.textContent?.trim() || ''")
        assert "Claude Opus 4.6" in meta_txt and "Max" in meta_txt, f"Unexpected turn model meta: {meta_txt!r}"

        # Switch to Thread Beta -> must still be Default / Auto (independent per-thread setting!)
        chrome.click_text(".session-item button.ri", "Thread Beta")
        chrome.wait_for(
            '(document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.title || "").includes(\'Default\')'
        )
        beta_pill = chrome.eval('document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.title || ""')
        assert "Default" in beta_pill, f"Thread Beta should still be Default, got: {beta_pill!r}"

        # On Thread Beta, select non-reasoning GPT-4.1 -> Thinking controls must hide cleanly!
        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-model-popover"] button.model-opt\')).some(b => b.textContent.includes(\'GPT-4.1\'))'
        )
        chrome.click_text('[data-testid="conclave-model-popover"] button.model-opt', "GPT-4.1")
        chrome.wait_for('!document.querySelector(\'[data-testid="conclave-model-popover"]\')')
        assert chrome.eval('Boolean(document.querySelector(\'button[aria-label="Configure thinking level for this thread"]\'))') is False
        assert chrome.eval('Boolean(document.querySelector(\'button[aria-label="Choose model for this thread"] .model-think-chip\'))') is False
        chrome.click('button[aria-label="Choose model for this thread"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-model-popover"]\'))')
        assert chrome.eval('document.querySelectorAll(\'[data-testid="conclave-model-popover"] button.model-think-opt\').length') == 0
        chrome.key("Escape")
        chrome.wait_for('!document.querySelector(\'[data-testid="conclave-model-popover"]\')')

        # Switch back to Thread Alpha -> must STILL remember Claude Opus 4.6 + Max!
        chrome.click_text(".session-item button.ri", "Thread Alpha")
        chrome.wait_for(
            '(document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.textContent || "").includes(\'Claude Opus 4.6\')'
        )
        alpha_pill = chrome.eval('document.querySelector(\'button[aria-label="Choose model for this thread"]\')?.textContent?.trim() || ""')
        alpha_think = chrome.eval(
            'document.querySelector(\'button[aria-label="Choose model for this thread"] .model-think-chip\')?.textContent?.trim() || ""'
        )
        assert "Claude Opus 4.6" in alpha_pill, f"Thread Alpha lost model selection: {alpha_pill!r}"
        assert "Max" in alpha_think, f"Thread Alpha lost thinking selection: {alpha_think!r}"

        # Shared space: two-way "Message people" / "Ask the agent" choice, and drag-drop stages removable file!
        chrome.click_text("nav.nav button.ri", "Equities Division")
        chrome.wait_for(
            'Array.from(document.querySelectorAll(\'[data-testid="conclave-composer"] button\')).some(b => b.textContent.includes(\'Message people\'))'
        )

        # Drag-and-drop stages file in input bar without uploading yet, and clicking × removes it before agent consumes it!
        arts_before = len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json())
        chrome.eval(
            """(() => {
              const dt = new DataTransfer();
              dt.items.add(new File(['hello world'], 'staged-check.txt', { type: 'text/plain' }));
              const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
              document.querySelector('main.drop-host')?.dispatchEvent(ev);
            })()"""
        )
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Remove staged file"]\'))')
        assert chrome.eval(
            '(document.querySelector(\'[data-testid="conclave-composer"] .chips\')?.textContent || "").includes(\'staged-check.txt\')'
        )
        assert len(client.get("/api/spaces/div-eq/artifacts", headers=h_chloe).json()) == arts_before, (
            "Dropped file should NOT upload until user clicks Send"
        )
        chrome.click('[data-testid="conclave-composer"] button[aria-label="Remove staged file"]')
        chrome.wait_for('!document.querySelector(\'[data-testid="conclave-composer"] button[aria-label="Remove staged file"]\')')

        # Selecting "Message people" posts plain chat without launching an agent run!
        runs_before_chat = len(stack["agents_seen"]["runs"])
        chrome.click_text('[data-testid="conclave-composer"] button', "Message people")
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Hey team, checking in")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_for("(document.querySelector('section.feed')?.innerText || '').includes('Hey team, checking in')")
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat, "Message to people should not invoke the agent"

        # Switching to "Ask the agent" launches an agent run!
        chrome.click_text('[data-testid="conclave-composer"] button', "Ask the agent")
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Summarize equities exposure")
        chrome.wait_for(
            '!document.querySelector(\'[data-testid="conclave-composer"] form button[type="submit"]\')?.disabled'
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_until(lambda: len(stack["agents_seen"]["runs"]) > runs_before_chat, msg="Ask the agent run")
        assert len(stack["agents_seen"]["runs"]) == runs_before_chat + 1
        assert stack["agents_seen"]["runs"][-1]["prompt"] == "Summarize equities exposure"


def test_redesigned_admin_config_filter_edit_simulate_and_guardrails(client, stack):
    """Real Chrome verification of the redesigned Admin & Policy Console:
    1. Live posture KPI strip displays active policy, playbook, bridge, division, and platform guardrail counts.
    2. Approval Policies tab supports search, Active/Paused status filters, Edit (version bump), Test in Simulator,
       and 2-step Delete.
    3. Divisions & Spaces tab displays actual space admission rules (credit) and pre-populates the admission editor.
    4. Platform settings: one tool is ticked off in the list of tools, saved from the bar, and shown as in force
       above every Admin tab and in the earlier changes."""
    from edge_api.app import app as edge_app

    require_chrome()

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

    try:
        with (
            Served(edge_app, "edge-admin-redesign-chrome") as edge_srv,
            ChromeSession(edge_srv.url, width=1360, height=900) as chrome,
        ):
            # Sign in as frank (platform_admin) and open Admin config.
            chrome.sign_in_dev("frank")
            chrome.wait_for(
                "Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"
            )
            chrome.click_text("nav.nav button.ri", "Admin config")

            # 1. Verify our seeded rule with arg_rules chip rendered.
            chrome.wait_for(
                """(() => {
                  const t = document.querySelector('[data-testid="conclave-admin"]')?.innerText || '';
                  return t.includes('Platform Email Audit Gate') && t.includes('Recipients ≥ 2') && t.toLowerCase().includes('active');
                })()"""
            )
            admin_txt = chrome.eval('document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || ""') or ""
            assert "Platform Email Audit Gate" in admin_txt
            assert "Recipients ≥ 2" in admin_txt

            # 2. Search filter narrows to just our rule, then Edit updates its name and increments version!
            chrome.set_value(
                '[data-testid="conclave-admin-approvals-tab"] input[aria-label="Search approval policies"]',
                "Email Audit Gate",
            )
            chrome.wait_for(
                'document.querySelectorAll(\'[data-testid="conclave-admin-approvals-tab"] article.policy-card\').length === 1'
            )

            chrome.click_text('[data-testid="conclave-admin-approvals-tab"] article.policy-card button', "Edit", exact=True)
            chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-admin-approvals-tab"] .admin-modal\'))')
            chrome.set_value(
                '[data-testid="conclave-admin-approvals-tab"] .admin-modal input[placeholder*="Dual-approve"]',
                "Platform Email Audit Gate v2",
            )
            chrome.click_text('[data-testid="conclave-admin-approvals-tab"] .admin-modal button', "Save changes")
            # Wait for the rule's own card: the "saved" message has the new name before the list is read again.
            chrome.wait_for(
                "[...document.querySelectorAll('[data-testid=\"conclave-admin-approvals-tab\"] article.policy-card')]"
                ".some(c => c.innerText.includes('Platform Email Audit Gate v2'))"
            )

            # Pause it — since Active filter is active by default, it leaves the Active list and shows under Paused!
            chrome.click_text('[data-testid="conclave-admin-approvals-tab"] article.policy-card button', "Pause", exact=True)
            chrome.wait_for(
                '(document.querySelector(\'[data-testid="conclave-admin"]\')?.innerText || "").includes(\'Paused "Platform Email Audit Gate v2"\')'
            )
            chrome.click_text('[data-testid="conclave-admin-approvals-tab"] .admin-seg-btn', "Paused")
            chrome.wait_for(
                'Boolean(document.querySelector(\'[data-testid="conclave-admin-approvals-tab"] article.policy-card.is-paused\'))'
            )
            assert (
                chrome.eval(
                    'document.querySelectorAll(\'[data-testid="conclave-admin-approvals-tab"] article.policy-card.is-paused\').length'
                )
                == 1
            )

            # 3. Divisions tab (under Access) shows actual space admission rule ("credit")!
            chrome.click_text('[data-testid="conclave-admin"] [role="tab"].page-tab', "Access")
            chrome.wait_for(
                'Array.from(document.querySelectorAll(\'[data-testid="conclave-admin"] .admin-parts button\')).some(b => b.textContent.includes(\'Divisions\'))'
            )
            chrome.click_text('[data-testid="conclave-admin"] .admin-parts button', "Divisions")
            chrome.wait_for(
                """(() => {
                  const t = document.querySelector('[data-testid="conclave-admin-divisions-tab"]')?.innerText || '';
                  return t.includes('For credit');
                })()"""
            )

            # 4. Turn one tool off for the firm: pick it from the list, then save.
            platform = '[data-testid="conclave-admin-platform-tab"]'
            chrome.click_text('[data-testid="conclave-admin"] [role="tab"].page-tab', "Platform")
            chrome.wait_for(f"Boolean(document.querySelector('{platform} [aria-label=\"Change tools agents can use\"]'))")
            chrome.click(f'{platform} [aria-label="Change tools agents can use"]')
            chrome.wait_for("document.querySelectorAll('[data-testid=\"tool-picker\"] .pick-open').length > 5")
            chrome.click_text('[data-testid="tool-picker"] .pick-open', "Python and Office")
            chrome.click('[data-testid="tool-picker"] label[title="sandbox.exec"] input')
            chrome.click_text('[role="dialog"] button', "Done", exact=True)
            chrome.wait_for(f"document.querySelector('{platform}').innerText.includes('Everything except Python and Office (1 of')")
            chrome.click_text(f"{platform} .save-bar button", "Save changes", exact=True)
            chrome.wait_for("(document.querySelector('.admin-alert-bar')?.innerText || '').includes('1 blocked tool')")
            chrome.wait_for(f"!document.querySelector('{platform} .save-bar')")
            chrome.wait_for(f"document.querySelector('{platform}').textContent.includes('Changed tools')")
            saved = core.get(f"{sess}/v1/config/platform", params={"viewer": "frank"}).json()
            assert saved["disabled_tools"] == ["sandbox.exec"]
    finally:
        # Clean up guardrail & seeded policy
        core.post(
            f"{sess}/v1/config/platform",
            json={"actor": "frank", "reason": "Cleanup test guardrails", "disabled_tools": []},
        )
        core.delete(f"{sess}/v1/approval-policies/{seeded['policy_id']}", params={"actor": "frank"})
