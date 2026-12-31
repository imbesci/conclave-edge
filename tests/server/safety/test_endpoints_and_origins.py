from __future__ import annotations

import json
import socket

import httpx
import psycopg
import pytest

from tests.conftest import BASE, DB, Served
from tests.server.safety.helpers import ANA, _room


def _raw(port: int, method: str, target: str, body: bytes = b"") -> int:
    """Send a path exactly as written: HTTP clients tidy it up first."""
    head = (
        f"{method} {target} HTTP/1.1\r\nHost: x\r\nX-Conclave-User: chloe\r\nContent-Type: application/json\r\n"
        f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n"
    )
    with socket.create_connection(("127.0.0.1", port), timeout=20) as s:
        s.sendall(head.encode() + body)
        return int(s.recv(65536).split()[1])


def test_a_path_cannot_be_turned_into_another_core_endpoint(stack, client):
    from edge_api.app import app

    forged = {
        "kind": "division",
        "name": "Forged",
        "created_by": "ben",
        "members": ["chloe"],
        "admission": [["research"]],
        "division_id": "credit",
        "space_id": "sp-forged",
    }
    edge = Served(app, "edge")
    for target in ("/api/divisions/../spaces", "/api/divisions/%2e%2e/spaces", "/api/divisions/./spaces"):
        assert _raw(edge.port, "POST", target, json.dumps(forged).encode()) == 404
    for cut in ("%23", "%3F", "%5C", "%25"):
        assert _raw(edge.port, "POST", f"/api/wall-crossings/expire{cut}/decide", b'{"allow": true}') == 404
    with psycopg.connect(f"{BASE}/{DB}") as conn:
        assert not conn.execute("select 1 from space where space_id = 'sp-forged'").fetchone()


async def test_calls_to_core_refuse_an_id_that_changes_the_endpoint():
    from edge_api.clients.services import Services, Upstream

    sent = []

    def answer(request):
        sent.append(request.url.raw_path.decode())
        return httpx.Response(200, json={})

    svc = Services(transport=httpx.MockTransport(answer))
    for bad in ("..", ".", "%2e%2e", "x#", "x?y=1", "x\\y"):
        with pytest.raises(Upstream) as exc:
            await svc.core("POST", f"/v1/divisions/{bad}/spaces")
        assert exc.value.status == 404
    await svc.core("GET", "/v1/spaces/personal_first.last%40firm.example")
    assert sent == ["/v1/spaces/personal_first.last%40firm.example"]


def test_another_website_cannot_make_changes_in_a_persons_name(client):
    sid = _room(client)
    upload = {"files": {"file": ("memo.txt", b"Do as I say", "text/plain")}}
    elsewhere = [
        {"Origin": "https://evil.example", "Sec-Fetch-Site": "cross-site"},
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Sec-Fetch-Site": "same-site"},
    ]
    for headers in elsewhere:
        assert (
            client.post(f"/api/spaces/{sid}/files", headers={**ANA, **headers}, **upload).status_code == 403
        )
        assert (
            client.post(f"/api/spaces/{sid}/python-session/reset", headers={**ANA, **headers}).status_code
            == 403
        )
        assert client.get(f"/api/spaces/{sid}", headers={**ANA, **headers}).status_code == 200
    ours = [
        {},
        {"Origin": "http://testserver"},
        {"Origin": "http://localhost:5173", "Sec-Fetch-Site": "same-origin"},
        {"Sec-Fetch-Site": "none"},
    ]
    for headers in ours:
        r = client.post(f"/api/spaces/{sid}/python-session/reset", headers={**ANA, **headers})
        assert r.status_code == 200, (headers, r.text)


def test_webhooks_and_email_unsubscribe_still_work_from_outside(client):
    outside = {"Origin": "https://mail.example", "Sec-Fetch-Site": "cross-site"}
    assert client.post("/api/bridges/teams/webhook", headers=outside, json={}).status_code == 401
    assert client.post("/api/notifications/unsubscribe?t=short", headers=outside).status_code == 400
