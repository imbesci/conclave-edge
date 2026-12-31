from __future__ import annotations

import json
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from edge_api.auth.current import reset_auth
from fastapi import FastAPI
from starlette.websockets import WebSocketDisconnect

from tests.conftest import Served
from tests.notifications.helpers import _env, as_


def test_me_live_websocket_auth_updates_and_revocation(client, stack):
    with (
        pytest.raises(WebSocketDisconnect) as exc_origin,
        client.websocket_connect("/api/me/live?as=ben", headers={"origin": "https://evil.example"}),
    ):
        pass
    assert exc_origin.value.code == 4403

    with client.websocket_connect("/api/me/live") as ws, pytest.raises(WebSocketDisconnect) as exc_unauth:
        ws.receive_json()
    assert exc_unauth.value.code == 4401

    room = client.post(
        "/api/spaces", json={"name": "Live Room", "members": ["ben"]}, headers=as_("ana")
    ).json()
    sid = room["space_id"]
    client.post(f"/api/spaces/{sid}/read-state", json={}, headers=as_("ben"))

    with client.websocket_connect("/api/me/live?as=ben") as ws:
        first = ws.receive_json()
        assert first["type"] == "changed" and first["what"] == ["all"] and "unread" in first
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
