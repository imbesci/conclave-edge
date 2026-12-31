from __future__ import annotations

import json
import time

import httpx
import jwt
import pytest
from fastapi import FastAPI, Header, HTTPException
from starlette.websockets import WebSocketDisconnect

from tests.access.sign_in.helpers import _entra_env, _make_rsa_keypair
from tests.conftest import Served


def test_entra_id_jwt_acg_groups_overage_barrier_and_revocation(client, stack):
    priv, pub_jwk = _make_rsa_keypair("entra-k1")
    wrong_priv, _ = _make_rsa_keypair("entra-k1")
    tenant_id = "11111111-2222-3333-4444-555555555555"
    audience = "api://conclave-edge-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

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
                {
                    "@odata.type": "#microsoft.graph.group",
                    "id": "guid-credit-001",
                    "displayName": "ACG-Credit-Desk",
                },
                {
                    "@odata.type": "#microsoft.graph.group",
                    "id": "guid-public-001",
                    "displayName": "ACG-Public",
                },
                {
                    "@odata.type": "#microsoft.graph.directoryRole",
                    "id": "role-ignored",
                    "displayName": "Ignored",
                },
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
                {
                    "@odata.type": "#microsoft.graph.group",
                    "id": "guid-research-002",
                    "displayName": "research",
                },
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
        assert client.get("/api/auth/config").json() == {"mode": "entra"}

        assert client.get("/api/me").status_code == 401
        assert (
            client.get("/api/me", headers={"Authorization": f"Bearer {mint_jwt(key=wrong_priv)}"}).status_code
            == 401
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(aud='api://wrong')}"}
            ).status_code
            == 401
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(exp_offset=-300)}"}
            ).status_code
            == 401
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(upn='outsider@evil.example')}"}
            ).status_code
            == 401
        )
        assert (
            client.get(
                "/api/me",
                headers={
                    "Authorization": f"Bearer {mint_jwt(idtyp='app', groups=['research', 'ACG-Public'])}"
                },
            ).status_code
            == 403
        )
        assert (
            client.get(
                "/api/me", headers={"Authorization": f"Bearer {mint_jwt(omit_groups=True)}"}
            ).status_code
            == 403
        )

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

        tok_takeover = mint_jwt(
            sub="oid-attacker",
            oid="oid-attacker",
            upn="grace@firm.example",
            groups=["research", "ACG-Public"],
        )
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_takeover}"}).status_code == 403

        tok_no_barrier = mint_jwt(groups=["research"])
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_no_barrier}"}).status_code == 403

        spaces_g = {
            s["space_id"]: s
            for s in client.get("/api/spaces", headers={"Authorization": f"Bearer {tok_ok}"}).json()
        }
        assert "div-credit" in spaces_g and "div-eq" not in spaces_g
        assert (
            client.post(
                "/api/spaces/div-credit/join", headers={"Authorization": f"Bearer {tok_ok}"}
            ).status_code
            == 200
        )

        me_proxy = client.get("/api/me", headers={"x-ms-token-aad-id-token": tok_ok})
        assert me_proxy.status_code == 200 and me_proxy.json()["principal_id"] == "grace"

        tok_conflict = mint_jwt(groups=["research", "ACG-Public", "ACG-Private"])
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_conflict}"}).status_code == 403

        tok_overage = mint_jwt(
            sub="oid-overage", oid="oid-overage", upn="helen@firm.example", name="Helen", overage=True
        )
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
            client.get(
                "/api/spaces/div-credit", headers={"Authorization": f"Bearer {tok_revoked}"}
            ).status_code
            == 404
        )
        core, sess = stack["core"], stack["session"]
        assert core.get(f"{sess}/v1/tasks/{grace_task_id}").json()["status"] == "cancelled"
        assert (
            client.get("/api/spaces/div-credit", headers={"Authorization": f"Bearer {tok_ok}"}).status_code
            == 401
        )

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
        core.patch(
            f"{sess}/scim/v2/Users/scim_first@firm.example",
            json={"Operations": [{"op": "replace", "path": "active", "value": False}]},
        ).raise_for_status()
        assert client.get("/api/me", headers={"Authorization": f"Bearer {tok_sf}"}).status_code == 403
        assert sf_pid in ("scim_first", "scim_first@firm.example")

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
            ws_exp.receive_json()
        assert exp_err.value.code == 4401
        assert (
            client.get("/api/me", headers={"Authorization": f"Bearer {tok_about_to_expire}"}).status_code
            == 401
        )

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

        from edge_api.auth.current import _core_call_fn, bind_core_call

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
