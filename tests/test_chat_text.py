"""What people type in Slack and Teams reaches the room as they see it, and a passing failure never drops a message."""

from __future__ import annotations

import asyncio
import json
import socket
import time

import httpx
import jwt
import pytest
from chat_adapter import slack, teams
from chat_adapter.slack import plain_text as slack_text
from chat_adapter.teams import TeamsAdapter
from chat_adapter.teams import plain_text as teams_text
from cryptography.hazmat.primitives.asymmetric import rsa


@pytest.mark.parametrize(
    ("raw", "seen"),
    [
        ("AT&amp;T leverage &gt; 5x &lt; 6x", "AT&T leverage > 5x < 6x"),
        ("see <https://x.example|the memo>", "see the memo (https://x.example)"),
        ("see <https://x.example/a>", "see https://x.example/a"),
        ("<http://acme.example|acme.example>", "http://acme.example"),
        ("mail <mailto:ana@firm.example|ana@firm.example>", "mail ana@firm.example"),
        ("ask <@U2> and <@U3|bo> in <#C1|deals>", "ask @Cy Lee and @bo in #deals"),
        ("<@U9> look", "@someone look"),
        ("<!here> <!subteam^S1|@desk> <!channel>", "@here @desk @channel"),
        ("a &amp;lt; b", "a &lt; b"),
    ],
)
def test_slack_text(raw, seen):
    assert slack_text(raw, {"U2": "Cy Lee"}) == seen


def test_errors_about_the_bot_itself_are_tried_again():
    assert not {"token_revoked", "account_inactive", "invalid_auth"} & slack._GONE_ERRORS


def _activity(text: str, entities: list | None = None) -> dict:
    return {"text": text, "recipient": {"id": "28:bot", "name": "Conclave"}, "entities": entities or []}


def test_teams_text_keeps_other_peoples_names():
    ents = [
        {"type": "mention", "mentioned": {"id": "28:bot", "name": "Conclave (UAT)"}, "text": "<at>Conclave (UAT)</at>"},
        {"type": "mention", "mentioned": {"id": "29:x", "name": "Alice"}, "text": "<at>Alice</at>"},
    ]
    assert teams_text(_activity("<at>Conclave (UAT)</at>&nbsp;ask <at>Alice</at> about AT&amp;T", ents), "Conclave") == "ask @Alice about AT&T"
    assert teams_text(_activity('<at id="0">Conclave</at> status?'), "Conclave") == "status?"


def _adapter(monkeypatch, handler) -> TeamsAdapter:
    for k, v in {
        "CONCLAVE_TEAMS_APP_ID": "app",
        "CONCLAVE_TEAMS_APP_PASSWORD": "pw",
        "CONCLAVE_TEAMS_TOKEN_URL": "https://token.local/oauth",
        "CONCLAVE_TEAMS_OPENID_URL": "https://openid.local/meta",
    }.items():
        monkeypatch.setenv(k, v)
    return TeamsAdapter(None, transport=httpx.MockTransport(handler) if handler else None)


URL = "https://smba.trafficmanager.net/amer/"


def test_a_withdrawn_token_is_replaced_once(monkeypatch):
    issued: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if "oauth" in str(request.url):
            issued.append(f"tok{len(issued) + 1}")
            return httpx.Response(200, json={"access_token": issued[-1], "expires_in": 3600})
        ok = request.headers["authorization"] == "Bearer tok2"
        return httpx.Response(200, json={"id": "a1"}) if ok else httpx.Response(401)

    adapter = _adapter(monkeypatch, handler)
    assert asyncio.run(adapter._connector_send("POST", URL, "c", {})) == (True, "a1", None, False, "")
    assert issued == ["tok1", "tok2"]


def test_a_name_that_cannot_be_looked_up_is_tried_again(monkeypatch):
    adapter = _adapter(monkeypatch, None)

    def _down(*_a):
        raise socket.gaierror("temporary failure")

    monkeypatch.setattr(teams, "_resolve_pinned_public_ip", _down)
    ok, _ref, retry, gone, _err = asyncio.run(adapter._connector_send("POST", URL, "c", {}))
    assert (ok, gone) == (False, False) and retry


@pytest.mark.parametrize(("skew", "fine"), [(60, True), (900, False)])
def test_a_clock_a_little_off_is_fine(monkeypatch, skew, fine):
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv.public_key())) | {"kid": "k1"}

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"jwks_uri": "https://openid.local/jwks"} if "meta" in str(request.url) else {"keys": [jwk]})

    adapter = _adapter(monkeypatch, handler)
    now = int(time.time())
    claims = {"iss": "https://api.botframework.com", "aud": "app", "nbf": now + skew, "exp": now + 3600, "serviceurl": URL}
    token = jwt.encode(claims, priv, algorithm="RS256", headers={"kid": "k1"})
    try:
        asyncio.run(adapter.verify_jwt(f"Bearer {token}", URL))
        assert fine
    except teams.HTTPException as exc:
        assert exc.status_code == 401 and not fine
