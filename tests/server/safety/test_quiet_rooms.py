from __future__ import annotations

import asyncio
import json
import time

import httpx

from tests.conftest import Served
from tests.server.safety.helpers import ANA, BEN, _room


def test_an_open_room_is_quiet_until_something_changes(stack, client, monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from websockets.sync.client import connect

    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "30")
    sid = _room(client, "Quiet room")
    reads = []
    real = svc.call

    async def call(method, base, path, **kw):
        if method == "GET" and path == f"/v1/spaces/{sid}/messages":
            reads.append(svc._shared is not None)
        return await real(method, base, path, **kw)

    monkeypatch.setattr(svc, "call", call)
    edge = Served(app, "edge")
    try:
        with connect(f"{edge.url.replace('http', 'ws')}/api/spaces/{sid}/live?as=ana") as ws:
            json.loads(ws.recv(timeout=10))
            time.sleep(1.5)
            quiet = len(reads)
            time.sleep(2.5)
            assert len(reads) == quiet and all(reads), "an idle room keeps asking core"
            sent = time.monotonic()
            client.post(f"/api/spaces/{sid}/messages", headers=BEN, json={"text": "Morning"})
            while True:
                got = json.loads(ws.recv(timeout=10))
                if any(m["body"].get("text") == "Morning" for m in got.get("messages") or []):
                    break
            assert time.monotonic() - sent < 5
    finally:
        edge.stop()
    assert svc._shared is None


async def test_calls_share_connections_while_the_app_runs():
    from edge_api.clients.services import Services

    svc = Services(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"ok": True})))
    async with svc.connected():
        first = svc._shared[1]
        assert await asyncio.gather(*(svc.core("GET", "/v1/x") for _ in range(3))) == [{"ok": True}] * 3
        assert svc._shared[1] is first and not first.is_closed
    assert first.is_closed and await svc.core("GET", "/v1/x") == {"ok": True}


def test_the_page_may_only_talk_to_its_own_server():
    from edge_api.web_files import _spa_headers

    def policy(host):
        return dict(x.strip().split(" ", 1) for x in _spa_headers(host)["Content-Security-Policy"].split(";"))

    own = policy("conclave.example:8443")
    assert own["img-src"] == "'self' data: blob:" and own["object-src"] == "'none'"
    assert own["frame-src"] == "blob: conclave.example:8443/page-content/", (
        "nothing but published pages, sealed by their own headers"
    )
    assert own["connect-src"] == "'self' blob: ws://conclave.example:8443 wss://conclave.example:8443"
    for odd in ("", "x; script-src *", "evil.example *", "*"):
        assert policy(odd)["connect-src"] == "'self' blob:" and policy(odd)["frame-src"] == "blob:"


def test_core_is_told_which_version_a_change_was_made_on(client, monkeypatch):
    from edge_api.clients.services import Upstream
    from edge_api.deps import svc

    sent = []
    stale = {"error": "changed", "reason": "Somebody changed this meanwhile."}

    async def core(_method, path, **kw):
        if path == "/v1/features/effective":
            return {"features": {}}
        sent.append((path, kw["json"]))
        if kw["json"].get("answer_id") == "old" or kw["json"].get("base_version") == 1:
            raise Upstream(409, stale)
        return {}

    monkeypatch.setattr(svc, "core", core)
    cell, change = "/api/grids/grd_1/cells/grw_1/gcl_1", {"action": "confirm"}
    assert client.post(cell, headers=ANA, json=change).status_code == 200
    assert not {"answer_id", "agent_answer_id"} & sent[-1][1].keys()
    r = client.post(cell, headers=ANA, json={**change, "answer_id": "old", "agent_answer_id": "ans_2"})
    assert (r.status_code, r.json()["detail"]) == (409, stale)
    assert (sent[-1][1]["answer_id"], sent[-1][1]["agent_answer_id"]) == ("old", "ans_2")
    source = {"quote": "not to exceed 5.75 to 1.00", "page": 2}
    client.post(cell, headers=ANA, json={"action": "correct", "value": "5.75", "source": source})
    assert sent[-1][1]["source"] == source
    assert client.post(cell, headers=ANA, json={**change, "answer_id": "x" * 121}).status_code == 422
    r = client.post("/api/config/platform", headers=ANA, json={"base_version": 1})
    assert r.status_code == 409 and sent[-1] == ("/v1/config/platform", {"base_version": 1, "actor": "ana"})


def test_model_pool_and_limits_pass_through_checked(client, monkeypatch):
    from edge_api.deps import svc

    sent = []

    async def core(_method, path, **kw):
        sent.append((path, kw["json"]))
        return {}

    monkeypatch.setattr(svc, "core", core)
    save = lambda **body: client.post("/api/config/platform", headers=ANA, json=body)
    models = [{"id": f"lab/m{i}", "name": f"M{i}", "note": "Quick."} for i in range(11)]
    good = {
        "model_pools": {"openrouter": models[:10]},
        "max_subagent_turns": 20,
        "max_concurrent_subagents": 2,
        "lead_thinking_level": "high",
        "subagent_thinking_level": "off",
        "reason": "tune",
    }
    assert save(**good).status_code == 200
    assert sent == [("/v1/config/platform", {**good, "actor": "ana"})]
    arn = f"arn:aws-us-gov:bedrock:ap-southeast-4:123456789012:application-inference-profile/{'a' * 64}"
    arns = {
        "model_pools": {"bedrock": [{"id": arn, "name": "Team", "base_model": "anthropic.claude-sonnet-4-6"}]}
    }
    assert save(**arns).status_code == 200
    assert sent.pop() == ("/v1/config/platform", {**arns, "actor": "ana"})
    for bad in (
        {"model_pools": {"openrouter": models}},
        {"model_pools": {"openrouter": [models[0], models[0]]}},
        {"model_pools": {"scripted": models[:1]}},
        {"model_pools": {"bedrock": [{"id": "a b", "name": "x"}]}},
        {"model_pools": {"bedrock": [{"id": "ab", "name": " "}]}},
        {"max_subagent_turns": 4},
        {"max_subagent_turns": 81},
        {"max_concurrent_subagents": 11},
        {"lead_thinking_level": "huge"},
        {"subagent_thinking_level": ""},
    ):
        assert save(**bad).status_code == 422, bad
    assert len(sent) == 1
