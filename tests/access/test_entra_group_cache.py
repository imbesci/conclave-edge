"""Multi-replica L1/L2 Entra group caching, entry-group gate, single-flight coalescing, 15m/20m soft/hard cutoff,
Graph getMemberGroups/checkMemberGroups, and live SCIM eviction."""

from __future__ import annotations

import asyncio
import json
import os
import time
from contextlib import contextmanager

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from edge_api.auth.current import auth, reset_auth
from edge_api.auth.service import Auth
from fastapi import FastAPI, Header, HTTPException, Response
from starlette.websockets import WebSocketDisconnect

from tests.conftest import Served


def _sql(q, *args):
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(q, args)


def _make_rsa_keypair(kid: str = "entra-cache-k1"):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub_jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key()))
    pub_jwk["kid"] = kid
    pub_jwk["use"] = "sig"
    pub_jwk["alg"] = "RS256"
    return priv, pub_jwk


@contextmanager
def _entra_env(overrides: dict[str, str | None]):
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


def test_entra_two_tier_multi_replica_cache_entry_gate_and_hard_cutoff(client, stack):
    from edge_api.deps import svc

    priv, pub_jwk = _make_rsa_keypair("entra-cache-k1")
    tenant_id = "22222222-3333-4444-5555-666666666666"
    audience = "api://conclave-edge-cache-test"
    issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

    guid_entry = "11111111-1111-4111-8111-111111111111"
    guid_credit = "22222222-2222-4222-8222-222222222222"
    guid_public = "33333333-3333-4333-8333-333333333333"

    idp_app = FastAPI()
    state: dict = {
        "mode": "ok",
        "delay": 0.0,
        "me_calls": 0,
        "get_member_calls": 0,
        "app_user_calls": 0,
        "check_member_calls": 0,
        "groups_by_oid": {
            "oid-cache-ada": [guid_entry, guid_credit, guid_public],
            "oid-cache-noentry": [guid_credit, guid_public],
            "oid-cache-nobarrier": [guid_entry, guid_credit],
            "oid-cache-swarm": [guid_entry, guid_credit, guid_public],
            "oid-cache-ws": [guid_entry, guid_credit, guid_public],
        },
        "oid_by_tok": {
            "tok-ada-1": "oid-cache-ada",
            "tok-ada-2": "oid-cache-ada",
            "tok-noentry-1": "oid-cache-noentry",
            "tok-nobarrier-1": "oid-cache-nobarrier",
            "tok-swarm-1": "oid-cache-swarm",
            "tok-ws-1": "oid-cache-ws",
        },
    }

    @idp_app.get("/keys")
    def jwks():
        return {"keys": [pub_jwk]}

    @idp_app.post("/oauth2/v2.0/token")
    def app_token_endpoint():
        app_jwt = jwt.encode(
            {"idtyp": "app", "tid": tenant_id, "roles": ["GroupMember.Read.All"]}, priv, algorithm="RS256"
        )
        return {"access_token": app_jwt, "expires_in": 3600}

    @idp_app.get("/graph/v1.0/me")
    async def graph_me(authorization: str | None = Header(default=None)):
        state["me_calls"] += 1
        tok = (authorization or "").removeprefix("Bearer ").strip()
        oid = state["oid_by_tok"].get(tok)
        if not oid:
            raise HTTPException(401, "invalid graph token")
        return {"id": oid}

    @idp_app.post("/graph/v1.0/me/getMemberGroups")
    async def graph_get_member_groups(response: Response, authorization: str | None = Header(default=None)):
        if state["delay"] > 0:
            await asyncio.sleep(state["delay"])
        state["get_member_calls"] += 1
        if state["mode"] == "429":
            response.headers["Retry-After"] = "2"
            raise HTTPException(429, "throttled")
        if state["mode"] == "503":
            raise HTTPException(503, "graph outage")
        tok = (authorization or "").removeprefix("Bearer ").strip()
        oid = state["oid_by_tok"].get(tok)
        if not oid:
            raise HTTPException(401, "invalid graph token")
        return {"value": list(state["groups_by_oid"].get(oid, []))}

    @idp_app.post("/graph/v1.0/users/{user_oid}/getMemberGroups")
    async def graph_app_user_groups(user_oid: str, authorization: str | None = Header(default=None)):
        state["app_user_calls"] += 1
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(401, "missing app token")
        return {"value": list(state["groups_by_oid"].get(user_oid, []))}

    @idp_app.post("/graph/v1.0/me/checkMemberGroups")
    async def graph_check_member_groups(body: dict, authorization: str | None = Header(default=None)):
        state["check_member_calls"] += 1
        tok = (authorization or "").removeprefix("Bearer ").strip()
        oid = state["oid_by_tok"].get(tok)
        if not oid:
            raise HTTPException(401, "invalid graph token")
        held = set(state["groups_by_oid"].get(oid, []))
        asked = set(body.get("groupIds") or [])
        return {"value": sorted(held & asked)}

    idp = Served(idp_app, "mock-entra-cache-idp")

    def mint(oid: str, upn: str, name: str, *, iat_offset: int = -5) -> str:
        now = int(time.time())
        return jwt.encode(
            {
                "sub": oid,
                "oid": oid,
                "tid": tenant_id,
                "iss": issuer,
                "aud": audience,
                "iat": now + iat_offset,
                "nbf": now + iat_offset,
                "exp": now + 3600,
                "preferred_username": upn,
                "name": name,
                "groups": [],
            },
            priv,
            algorithm="RS256",
            headers={"kid": "entra-cache-k1"},
        )

    base_env = {
        "CONCLAVE_EDGE_AUTH": "entra",
        "CONCLAVE_ENTRA_TENANT_ID": tenant_id,
        "CONCLAVE_ENTRA_AUDIENCE": audience,
        "CONCLAVE_ENTRA_JWKS_URL": f"{idp.url}/keys",
        "CONCLAVE_ENTRA_GRAPH_URL": f"{idp.url}/graph/v1.0/me/getMemberGroups",
        "CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP": "1",
        "CONCLAVE_EMAIL_DOMAIN": "firm.example",
        "CONCLAVE_ENTRA_GROUP_SOURCE": "graph",
        "CONCLAVE_ENTRA_ENTRY_GROUPS": guid_entry,
        "CONCLAVE_ENTRA_GROUP_MAP": json.dumps(
            {
                guid_entry: "research",
                guid_credit: "credit",
                guid_public: "ACG-Public",
            }
        ),
        "CONCLAVE_ENTRA_BARRIER_GROUPS": json.dumps({guid_public: "public"}),
        "CONCLAVE_ENTRA_SYNC_CACHE_TTL": "60",
        "CONCLAVE_ENTRA_GROUP_CACHE_TTL": "1200",
        "CONCLAVE_ENTRA_GROUP_REFRESH_AFTER": "900",
        "CONCLAVE_ENTRA_NEGATIVE_CACHE_TTL": "60",
    }

    try:
        with _entra_env(base_env):
            tok_ada = mint("oid-cache-ada", "cache_ada@firm.example", "Ada Cache")
            tok_noentry = mint("oid-cache-noentry", "cache_noentry@firm.example", "No Entry")

            r1 = client.get(
                "/api/scenarios",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert r1.status_code == 200, r1.text
            assert state["get_member_calls"] == 1
            assert state["me_calls"] == 1

            for _ in range(5):
                rx = client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada}",
                        "x-ms-token-aad-access-token": "tok-ada-2",
                    },
                )
                assert rx.status_code == 200 and rx.json()["principal_id"] == "cache_ada"
            assert state["get_member_calls"] == 1
            assert auth().stats()["l1_hits"] >= 5

            replica_b = Auth()
            try:
                pid_b, _, _ = asyncio.run(
                    replica_b.authenticate(
                        {"authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-2"},
                        {},
                        svc.core,
                    )
                )
                assert pid_b == "cache_ada"
                assert state["get_member_calls"] == 1
                assert replica_b.stats()["l2_fresh_hits"] == 1
            finally:
                replica_b.close()

            d1 = client.get(
                "/api/me",
                headers={
                    "Authorization": f"Bearer {tok_noentry}",
                    "x-ms-token-aad-access-token": "tok-noentry-1",
                },
            )
            assert d1.status_code == 403
            calls_after_deny = state["get_member_calls"]
            for _ in range(4):
                assert (
                    client.get(
                        "/api/me",
                        headers={
                            "Authorization": f"Bearer {tok_noentry}",
                            "x-ms-token-aad-access-token": "tok-noentry-1",
                        },
                    ).status_code
                    == 403
                )
            assert state["get_member_calls"] == calls_after_deny
            assert stack["core"].get(f"{stack['session']}/v1/principals/cache_noentry").status_code == 404

            tok_swarm = mint("oid-cache-swarm", "cache_swarm@firm.example", "Swarm User")
            state["delay"] = 0.15
            calls_before_swarm = state["get_member_calls"]
            replica_c = Auth()
            try:

                async def _burst():
                    return await asyncio.gather(
                        *[
                            replica_c.authenticate(
                                {
                                    "authorization": f"Bearer {tok_swarm}",
                                    "x-ms-token-aad-access-token": "tok-swarm-1",
                                },
                                {},
                                svc.core,
                            )
                            for _ in range(10)
                        ]
                    )

                results = asyncio.run(_burst())
                assert all(r[0] == "cache_swarm" for r in results)
                assert state["get_member_calls"] == calls_before_swarm + 1
            finally:
                state["delay"] = 0.0
                replica_c.close()

            _sql(
                """update entra_group_cache
                      set fetched_at = now() - interval '16 minutes',
                          expires_at = now() + interval '4 minutes',
                          refresh_claimed_until = to_timestamp(0)
                    where external_oid = 'oid-cache-ada'"""
            )
            auth().evict_oid(external_oid="oid-cache-ada")
            calls_before_swr = state["get_member_calls"]
            swr_res = client.get(
                "/api/me",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert swr_res.status_code == 200
            assert auth().stats()["l2_stale_hits"] >= 1
            deadline = time.monotonic() + 3.0
            while time.monotonic() < deadline and state["get_member_calls"] == calls_before_swr:
                time.sleep(0.05)
            assert state["get_member_calls"] == calls_before_swr + 1
            assert auth().stats()["bg_refreshes"] >= 1

            state["mode"] = "503"
            auth().evict_oid(external_oid="oid-cache-ada")
            still_ok = client.get(
                "/api/me",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert still_ok.status_code == 200, still_ok.text

            _sql(
                """update entra_group_cache
                      set fetched_at = now() - interval '21 minutes',
                          expires_at = now() - interval '1 minute',
                          refresh_claimed_until = to_timestamp(0)
                    where external_oid = 'oid-cache-ada'"""
            )
            auth().evict_oid(external_oid="oid-cache-ada")
            calls_before_503 = state["get_member_calls"]
            cutoff_503 = client.get(
                "/api/me",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert cutoff_503.status_code == 503
            assert state["get_member_calls"] == calls_before_503 + 1
            assert (
                client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada}",
                        "x-ms-token-aad-access-token": "tok-ada-1",
                    },
                ).status_code
                == 503
            )
            assert state["get_member_calls"] == calls_before_503 + 1

            auth()._failure_cache.clear()
            state["mode"] = "429"
            cutoff_429 = client.get(
                "/api/me",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert cutoff_429.status_code == 503
            assert auth().stats()["graph_429s"] >= 1

            state["mode"] = "ok"
            auth()._graph_retry_after = 0.0
            auth()._failure_cache.clear()
            recovered = client.get(
                "/api/me",
                headers={"Authorization": f"Bearer {tok_ada}", "x-ms-token-aad-access-token": "tok-ada-1"},
            )
            assert recovered.status_code == 200

            tok_ada_dev2 = mint("oid-cache-ada", "cache_ada@firm.example", "Ada Cache", iat_offset=-60)
            assert (
                client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada_dev2}",
                        "x-ms-token-aad-access-token": "tok-ada-1",
                    },
                ).status_code
                == 200
            )
            l1_before_dev2 = auth().stats()["l1_hits"]
            assert (
                client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada_dev2}",
                        "x-ms-token-aad-access-token": "tok-ada-1",
                    },
                ).status_code
                == 200
            )
            assert auth().stats()["l1_hits"] == l1_before_dev2 + 1

            tok_nobarrier = mint("oid-cache-nobarrier", "cache_nobarrier@firm.example", "No Barrier")
            calls_before_m1 = state["get_member_calls"]
            assert (
                client.get(
                    "/api/scenarios",
                    headers={
                        "Authorization": f"Bearer {tok_nobarrier}",
                        "x-ms-token-aad-access-token": "tok-nobarrier-1",
                    },
                ).status_code
                == 403
            )
            assert state["get_member_calls"] == calls_before_m1 + 1
            assert (
                client.get(
                    "/api/scenarios",
                    headers={
                        "Authorization": f"Bearer {tok_nobarrier}",
                        "x-ms-token-aad-access-token": "tok-nobarrier-1",
                    },
                ).status_code
                == 403
            )
            assert state["get_member_calls"] == calls_before_m1 + 1

            tok_bad_gtok = mint("oid-cache-ada", "cache_ada@firm.example", "Ada Cache", iat_offset=-2)
            _sql("delete from entra_group_cache where external_oid = 'oid-cache-ada'")
            auth().evict_oid(external_oid="oid-cache-ada", close_sockets=False)
            assert (
                client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_bad_gtok}",
                        "x-ms-token-aad-access-token": "expired-gtok",
                    },
                ).status_code
                == 401
            )
            auth()._failure_cache.clear()
            assert (
                client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada}",
                        "x-ms-token-aad-access-token": "tok-ada-1",
                    },
                ).status_code
                == 200
            )

            tok_ws = mint("oid-cache-ws", "cache_ws@firm.example", "WS User")
            with client.websocket_connect(
                "/api/me/live",
                subprotocols=["conclave-v1", f"conclave-bearer.{tok_ws}", "conclave-graph.tok-ws-1"],
            ) as ws:
                first_frame = ws.receive_json()
                assert first_frame["type"] == "changed"
                stack["core"].patch(
                    f"{stack['session']}/scim/v2/Users/cache_ws",
                    json={
                        "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
                        "Operations": [{"op": "replace", "path": "active", "value": False}],
                    },
                ).raise_for_status()
                with pytest.raises(WebSocketDisconnect) as ws_disc:
                    ws.receive_json()
                assert ws_disc.value.code == 4403

            stack["core"].patch(
                f"{stack['session']}/scim/v2/Users/cache_ada",
                json={
                    "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
                    "Operations": [{"op": "replace", "path": "active", "value": False}],
                },
            ).raise_for_status()
            deadline = time.monotonic() + 3.0
            while time.monotonic() < deadline:
                resp = client.get(
                    "/api/me",
                    headers={
                        "Authorization": f"Bearer {tok_ada}",
                        "x-ms-token-aad-access-token": "tok-ada-1",
                    },
                )
                if resp.status_code == 403:
                    break
                time.sleep(0.05)
            assert resp.status_code == 403

        with _entra_env({**base_env, "CONCLAVE_ENTRA_GROUP_SOURCE": "jwt"}):
            stale_jwt = jwt.encode(
                {
                    "sub": "oid-cache-jwt-old",
                    "oid": "oid-cache-jwt-old",
                    "tid": tenant_id,
                    "iss": issuer,
                    "aud": audience,
                    "iat": int(time.time()) - 1500,
                    "nbf": int(time.time()) - 1500,
                    "exp": int(time.time()) + 1800,
                    "preferred_username": "jwt_old@firm.example",
                    "name": "Old JWT",
                    "groups": [guid_entry, guid_credit, guid_public],
                },
                priv,
                algorithm="RS256",
                headers={"kid": "entra-cache-k1"},
            )
            assert client.get("/api/me", headers={"Authorization": f"Bearer {stale_jwt}"}).status_code == 401

        with _entra_env(
            {
                **base_env,
                "CONCLAVE_ENTRA_GRAPH_CLIENT_ID": "app-client-id",
                "CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET": "app-client-secret",
                "CONCLAVE_ENTRA_GRAPH_TOKEN_URL": f"{idp.url}/oauth2/v2.0/token",
            }
        ):
            _sql("delete from entra_group_cache where external_oid = 'oid-cache-swarm'")
            tok_swarm = mint("oid-cache-swarm", "cache_swarm@firm.example", "Swarm User")
            app_res = client.get("/api/me", headers={"Authorization": f"Bearer {tok_swarm}"})
            assert app_res.status_code == 200, app_res.text
            assert state["app_user_calls"] >= 1

        with _entra_env(
            {**base_env, "CONCLAVE_ENTRA_GRAPH_URL": f"{idp.url}/graph/v1.0/me/checkMemberGroups"}
        ):
            _sql("delete from entra_group_cache where external_oid = 'oid-cache-swarm'")
            tok_swarm = mint("oid-cache-swarm", "cache_swarm@firm.example", "Swarm User")
            cm_res = client.get(
                "/api/me",
                headers={
                    "Authorization": f"Bearer {tok_swarm}",
                    "x-ms-token-aad-access-token": "tok-swarm-1",
                },
            )
            assert cm_res.status_code == 200, cm_res.text
            assert state["check_member_calls"] >= 1
    finally:
        idp.stop()
        _sql("delete from entra_group_cache where external_oid like %s", "oid-cache-%")
