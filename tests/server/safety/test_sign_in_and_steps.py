from __future__ import annotations

import json

import httpx
import pytest

from tests.server.safety.helpers import ANA, BEN, _room


@pytest.fixture
def alb(monkeypatch):
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from edge_api.auth import service as auth_service

    arn = "arn:aws:elasticloadbalancing:us-east-1:123:loadbalancer/app/conclave/abc"
    private = ec.generate_private_key(ec.SECP256R1())

    async def key(_region, _kid):
        return private.public_key()

    monkeypatch.setattr(auth_service, "_alb_key", key)
    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "alb")
    monkeypatch.setenv("CONCLAVE_ALB_ARN", arn)

    async def sign_in(username: str, domains: str) -> str:
        monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", domains)
        token = jwt.encode(
            {"preferred_username": username}, private, "ES256", headers={"kid": "k", "signer": arn}
        )
        return (await auth_service.Auth().authenticate({"x-amzn-oidc-data": token}, {}, None))[0]

    return sign_in


async def test_only_the_firms_own_accounts_sign_in_behind_the_load_balancer(alb):
    from fastapi import HTTPException

    assert await alb("Ana@Firm.example", "firm.example") == "ana"
    for other in (
        "ana@subsidiary.example",
        "ana",
        "@firm.example",
        "svc:x@firm.example",
        "ana@x@firm.example",
    ):
        with pytest.raises(HTTPException):
            await alb(other, "firm.example")
    both = "firm.example,subsidiary.example"
    assert await alb("ana@firm.example", both) == "ana@firm.example"
    assert await alb("ana@subsidiary.example", both) == "ana@subsidiary.example"
    with pytest.raises(RuntimeError, match="CONCLAVE_EMAIL_DOMAIN"):
        await alb("ana@firm.example", "")


async def test_an_unknown_load_balancer_key_is_not_fetched_again_and_again(monkeypatch):
    from edge_api.auth import alb as auth_alb
    from edge_api.auth import http_client
    from fastapi import HTTPException

    asked = []
    real = httpx.AsyncClient

    def answer(request):
        asked.append(str(request.url))
        return httpx.Response(200, text="PEM") if request.url.path == "/good" else httpx.Response(403)

    monkeypatch.setattr(auth_alb, "_alb_keys", {})
    monkeypatch.setattr(auth_alb, "_alb_misses", {})
    monkeypatch.setattr(
        http_client.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(answer), **kw)
    )
    with pytest.raises(httpx.HTTPStatusError):
        await auth_alb._alb_key("us-east-1", "junk")
    with pytest.raises(HTTPException):
        await auth_alb._alb_key("us-east-1", "junk")
    assert [await auth_alb._alb_key("us-east-1", "good") for _ in range(2)] == ["PEM", "PEM"]
    assert len(asked) == 2


def test_run_steps_go_only_to_people_who_may_read_what_the_run_read(stack, client):
    core, session, policy = stack["core"], stack["session"], stack["policy"]
    sid = _room(client, "Credit committee")
    tid = client.post(
        f"/api/spaces/{sid}/runs", headers=ANA, json={"prompt": "Who is close to breach?"}
    ).json()["task_id"]
    label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()[
        "label_id"
    ]
    core.post(
        f"{session}/v1/tasks/{tid}/reads",
        json={"server": "store1", "items": [{"label_id": label, "object_ref": "loans/1"}]},
    ).raise_for_status()
    stack["agents_seen"]["progress"] = {
        "steps": [
            {"tool": "sandbox.python", "argsPreview": "borrower == 'Falcon'", "detail": "headroom -0.3x"}
        ],
        "steers": [{"author": "ana", "text": "look at the Falcon breach"}],
        "outcome": "Falcon is in breach",
    }

    def seen(who):
        out = []
        for path in (f"/api/runs/{tid}", f"/api/runs/{tid}/details"):
            r = client.get(path, headers=who)
            assert r.status_code == 200, r.text
            out.append(r.json()["workflow"])
        return out

    def change(op):
        core.post(
            f"{session}/v1/entitlements/events", json={"principal_id": "ben", "group_id": "credit", "op": op}
        ).raise_for_status()

    try:
        assert all("headroom" in json.dumps(w) for w in seen(BEN))
        change("remove")
        try:
            for w in seen(BEN):
                assert w == {
                    "phase": "running",
                    "activations": 1,
                    "pendingApprovals": 0,
                    "steps": [],
                    "steers": [],
                }
            assert all("headroom" in json.dumps(w) for w in seen(ANA))
        finally:
            change("add")
    finally:
        stack["agents_seen"]["progress"] = {}


def test_a_run_whose_card_cannot_be_posted_is_stopped(stack, client, monkeypatch):
    from edge_api.clients.services import Upstream
    from edge_api.deps import svc

    sid = _room(client, "Cards")
    real = svc.core

    async def core(method, path, **kw):
        if method == "POST" and path == f"/v1/spaces/{sid}/messages":
            raise Upstream(503, "down")
        return await real(method, path, **kw)

    monkeypatch.setattr(svc, "core", core)
    before = len(stack["agents_seen"]["runs"])
    assert client.post(f"/api/spaces/{sid}/runs", headers=ANA, json={"prompt": "Go"}).status_code == 502
    assert len(stack["agents_seen"]["runs"]) == before + 1
    monkeypatch.undo()
    [task] = client.get(f"/api/spaces/{sid}/tasks", headers=ANA).json()
    assert task["task_id"] in stack["agents_seen"]["cancelled"]
