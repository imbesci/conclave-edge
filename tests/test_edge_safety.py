"""Requests that must not get through, and work that must stay small: paths, other websites, sign-in, run progress,
stored files, temp space, memory and the live connection."""

from __future__ import annotations

import asyncio
import io
import json
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import httpx
import psycopg
import pytest

from .conftest import BASE, DB, Served

ANA, BEN = {"X-Conclave-User": "ana"}, {"X-Conclave-User": "ben"}
MB = 1024 * 1024


def _room(client, name="Safety room", members=("ben",)) -> str:
    r = client.post("/api/spaces", headers=ANA, json={"name": name, "members": list(members)})
    assert r.status_code == 201, r.text
    return r.json()["space_id"]


# ---------------------------------------------------------------- paths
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
        "kind": "division", "name": "Forged", "created_by": "ben", "members": ["chloe"], "admission": [["research"]],
        "division_id": "credit", "space_id": "sp-forged",
    }
    edge = Served(app, "edge")
    for target in ("/api/divisions/../spaces", "/api/divisions/%2e%2e/spaces", "/api/divisions/./spaces"):
        assert _raw(edge.port, "POST", target, json.dumps(forged).encode()) == 404
    for cut in ("%23", "%3F", "%5C", "%25"):
        assert _raw(edge.port, "POST", f"/api/wall-crossings/expire{cut}/decide", b'{"allow": true}') == 404
    with psycopg.connect(f"{BASE}/{DB}") as conn:
        assert not conn.execute("select 1 from space where space_id = 'sp-forged'").fetchone()


async def test_calls_to_core_refuse_an_id_that_changes_the_endpoint():
    from edge_api.clients import Services, Upstream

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


# ---------------------------------------------------------------- other websites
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
        assert client.post(f"/api/spaces/{sid}/files", headers={**ANA, **headers}, **upload).status_code == 403
        assert client.post(f"/api/spaces/{sid}/python-session/reset", headers={**ANA, **headers}).status_code == 403
        assert client.get(f"/api/spaces/{sid}", headers={**ANA, **headers}).status_code == 200
    ours = [
        {},
        {"Origin": "http://testserver"},
        # A development server passes requests on under another host name; the browser still says they are our own.
        {"Origin": "http://localhost:5173", "Sec-Fetch-Site": "same-origin"},
        {"Sec-Fetch-Site": "none"},
    ]
    for headers in ours:
        r = client.post(f"/api/spaces/{sid}/python-session/reset", headers={**ANA, **headers})
        assert r.status_code == 200, (headers, r.text)


def test_webhooks_and_email_unsubscribe_still_work_from_outside(client):
    outside = {"Origin": "https://mail.example", "Sec-Fetch-Site": "cross-site"}
    assert client.post("/api/bridges/teams/webhook", headers=outside, json={}).status_code == 401  # no signature
    assert client.post("/api/notifications/unsubscribe?t=short", headers=outside).status_code == 400


# ---------------------------------------------------------------- sign-in behind the load balancer
@pytest.fixture
def alb(monkeypatch):
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from edge_api import auth

    arn = "arn:aws:elasticloadbalancing:us-east-1:123:loadbalancer/app/conclave/abc"
    private = ec.generate_private_key(ec.SECP256R1())

    async def key(_region, _kid):
        return private.public_key()

    monkeypatch.setattr(auth, "_alb_key", key)
    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "alb")
    monkeypatch.setenv("CONCLAVE_ALB_ARN", arn)

    async def sign_in(username: str, domains: str) -> str:
        monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", domains)
        token = jwt.encode({"preferred_username": username}, private, "ES256", headers={"kid": "k", "signer": arn})
        return (await auth.Auth().authenticate({"x-amzn-oidc-data": token}, {}, None))[0]

    return sign_in


async def test_only_the_firms_own_accounts_sign_in_behind_the_load_balancer(alb):
    from fastapi import HTTPException

    assert await alb("Ana@Firm.example", "firm.example") == "ana"
    for other in ("ana@subsidiary.example", "ana", "@firm.example", "svc:x@firm.example", "ana@x@firm.example"):
        with pytest.raises(HTTPException):
            await alb(other, "firm.example")
    both = "firm.example,subsidiary.example"
    assert await alb("ana@firm.example", both) == "ana@firm.example"
    assert await alb("ana@subsidiary.example", both) == "ana@subsidiary.example"
    with pytest.raises(RuntimeError, match="CONCLAVE_EMAIL_DOMAIN"):
        await alb("ana@firm.example", "")


async def test_an_unknown_load_balancer_key_is_not_fetched_again_and_again(monkeypatch):
    from edge_api import auth
    from fastapi import HTTPException

    asked = []
    real = httpx.AsyncClient

    def answer(request):
        asked.append(str(request.url))
        return httpx.Response(200, text="PEM") if request.url.path == "/good" else httpx.Response(403)

    monkeypatch.setattr(auth, "_alb_keys", {})
    monkeypatch.setattr(auth, "_alb_misses", {})
    monkeypatch.setattr(auth.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(answer), **kw))
    with pytest.raises(httpx.HTTPStatusError):
        await auth._alb_key("us-east-1", "junk")
    with pytest.raises(HTTPException):
        await auth._alb_key("us-east-1", "junk")
    assert [await auth._alb_key("us-east-1", "good") for _ in range(2)] == ["PEM", "PEM"]
    assert len(asked) == 2


# ---------------------------------------------------------------- run progress
def test_run_steps_go_only_to_people_who_may_read_what_the_run_read(stack, client):
    core, session, policy = stack["core"], stack["session"], stack["policy"]
    sid = _room(client, "Credit committee")
    tid = client.post(f"/api/spaces/{sid}/runs", headers=ANA, json={"prompt": "Who is close to breach?"}).json()["task_id"]
    label = core.post(f"{policy}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}).json()["label_id"]
    core.post(
        f"{session}/v1/tasks/{tid}/reads", json={"server": "store1", "items": [{"label_id": label, "object_ref": "loans/1"}]}
    ).raise_for_status()
    stack["agents_seen"]["progress"] = {
        "steps": [{"tool": "sandbox.python", "argsPreview": "borrower == 'Falcon'", "detail": "headroom -0.3x"}],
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
                assert w == {"phase": "running", "activations": 1, "pendingApprovals": 0, "steps": [], "steers": []}
            assert all("headroom" in json.dumps(w) for w in seen(ANA))
        finally:
            change("add")
    finally:
        stack["agents_seen"]["progress"] = {}


# ---------------------------------------------------------------- a run and its card
def test_a_run_whose_card_cannot_be_posted_is_stopped(stack, client, monkeypatch):
    from edge_api.clients import Upstream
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


# ---------------------------------------------------------------- stored files
class FakeS3:
    def __init__(self, store: Path) -> None:
        self.store = store

    def _at(self, bucket, key):
        p = self.store / bucket / key
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    def upload_fileobj(self, src, bucket, key):
        self._at(bucket, key).write_bytes(src.read())

    def upload_file(self, src, bucket, key):
        self._at(bucket, key).write_bytes(Path(src).read_bytes())

    def download_file(self, bucket, key, dest):
        Path(dest).write_bytes(self._at(bucket, key).read_bytes())

    def get_object(self, Bucket, Key):
        data = self._at(Bucket, Key).read_bytes()
        return {"Body": io.BytesIO(data), "ContentLength": len(data)}

    def delete_object(self, Bucket, Key):
        self._at(Bucket, Key).unlink(missing_ok=True)


@pytest.fixture
def s3(tmp_path, monkeypatch):
    """Files in S3, and every named temp file that is made."""
    import boto3

    fake = FakeS3(tmp_path / "s3")
    made: list[str] = []
    real = tempfile.mkstemp

    def mkstemp(*a, **kw):
        fd, name = real(*a, **kw)
        made.append(Path(name).name)
        return fd, name

    monkeypatch.setattr(boto3, "client", lambda *_a, **_kw: fake)
    monkeypatch.setattr(tempfile, "mkstemp", mkstemp)
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://bucket/artifacts")
    return made


def test_uploads_and_downloads_with_s3_need_no_temp_copy(client, s3):
    sid = _room(client, "Data room")
    body = b"Covenant certificate. " * 200_000
    r = client.post(f"/api/spaces/{sid}/files", headers=ANA, files={"file": ("big.txt", body, "text/plain")})
    assert r.status_code == 201, r.text
    assert not [n for n in s3 if n.startswith("conclave-")]
    for path in ("", "/content"):
        got = client.get(f"/api/artifacts/{r.json()['artifact_id']}{path}", headers=ANA)
        assert got.content == body and got.headers["content-length"] == str(len(body))
    assert not [n for n in s3 if n.startswith("conclave-")]


def test_a_zip_is_read_without_copying_it(client, s3):
    sid = _room(client, "Zip room")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("a.txt", "first file")
        z.writestr("b.txt", "second file")
    r = client.post(f"/api/spaces/{sid}/files/zip", headers=ANA, files={"file": ("d.zip", buf.getvalue(), "application/zip")})
    assert r.status_code == 201 and len(r.json()["uploaded"]) == 2, r.text
    assert not [n for n in s3 if n.startswith("conclave-zip-")]


async def test_only_files_in_the_file_store_are_read_or_deleted(tmp_path, monkeypatch):
    from edge_api import clients

    store, secret = tmp_path / "store", tmp_path / "token"
    store.mkdir()
    (store / "ok.txt").write_text("fine")
    secret.write_text("secret")
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", f"file://{store}")
    assert await clients.read_artifact(f"file://{store}/ok.txt") == b"fine"
    for uri in (f"file://{secret}", f"file://{store}/../token", "s3://bucket/artifacts/x"):
        with pytest.raises(ValueError):
            await clients.read_artifact(uri)
        with pytest.raises(ValueError):
            await clients.open_artifact(uri)
        with pytest.raises(ValueError):
            async with clients.artifact_file_path(uri):
                pass
        await clients.delete_artifact(uri)
    assert secret.exists()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://bucket/artifacts")
    for uri in ("s3://bucket/sandbox-snapshots/x", "s3://other/artifacts/x", "s3://bucket/artifacts-old/x"):
        with pytest.raises(ValueError):
            await clients.read_artifact(uri)


@pytest.mark.parametrize(
    ("media", "sandboxed"),
    [
        ("application/pdf", False), ("image/png", False), ("image/svg+xml", True), ("text/html; charset=utf-8", True),
        ("application/rss+xml", True), ("application/mathml+xml", True), ("text/plain", True),
    ],
)
def test_files_shown_in_the_page_cannot_run_script(media, sandboxed):
    from edge_api.routes.artifacts_files import _needs_sandbox

    assert _needs_sandbox(media) is sandboxed


# ---------------------------------------------------------------- memory
def test_a_large_json_file_is_read_in_little_memory(tmp_path):
    big = tmp_path / "big.json"
    row = json.dumps({"id": 1, "name": "Falcon", "values": [1, 2, 3, {"a": "b"}]})
    with open(big, "w") as f:
        f.write("[")
        while f.tell() < 33 * MB:
            f.write((row + ",") * 1000)
        f.write(row + "]")
    code = (
        "import resource, sys, pathlib\n"
        "from edge_api.uploads import extract_file_streaming\n"
        "peak = lambda: resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1 if sys.platform == 'darwin' else 1 / 1024)\n"
        "before = peak()\n"
        "s = extract_file_streaming(pathlib.Path(sys.argv[1]), 'big.json', on_batch=lambda *a: None)\n"
        "print(s.meta['truncated'], int((peak() - before) / 1048576))"
    )
    out = subprocess.run([sys.executable, "-c", code, str(big)], capture_output=True, text=True, check=True).stdout.split()
    assert out[0] == "True" and int(out[1]) < 150, out


def test_small_text_files_read_as_before():
    from edge_api.uploads import parse_upload

    assert parse_upload("a.json", b'{"a":[1,2]}').chunks[0]["text"] == '{\n  "a": [\n    1,\n    2\n  ]\n}'
    assert parse_upload("a.txt", "Größe €5".encode("cp1252")).chunks[0]["text"] == "Größe €5"
    assert parse_upload("a.txt", "\ufeffhello\r\nthere".encode()).chunks[0]["text"] == "hello\r\nthere"
    with pytest.raises(ValueError, match="invalid JSON"):
        parse_upload("a.json", b"{nope")


# ---------------------------------------------------------------- the live connection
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
            time.sleep(1.5)  # connected, and the first looks are over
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
    from edge_api.clients import Services

    svc = Services(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"ok": True})))
    async with svc.connected():
        first = svc._shared[1]
        assert await asyncio.gather(*(svc.core("GET", "/v1/x") for _ in range(3))) == [{"ok": True}] * 3
        assert svc._shared[1] is first and not first.is_closed
    assert first.is_closed and await svc.core("GET", "/v1/x") == {"ok": True}


# ---------------------------------------------------------------- the page itself, and changes made on an old view
def test_the_page_may_only_talk_to_its_own_server():
    from edge_api.app import _spa_headers

    def policy(host):
        return dict(x.strip().split(" ", 1) for x in _spa_headers(host)["Content-Security-Policy"].split(";"))

    own = policy("conclave.example:8443")
    assert own["img-src"] == "'self' data: blob:" and own["object-src"] == "'none'"
    assert own["frame-src"] == "blob: conclave.example:8443/page-content/", "nothing but published pages, sealed by their own headers"
    assert own["connect-src"] == "'self' blob: ws://conclave.example:8443 wss://conclave.example:8443"
    for odd in ("", "x; script-src *", "evil.example *", "*"):
        assert policy(odd)["connect-src"] == "'self' blob:" and policy(odd)["frame-src"] == "blob:"


def test_core_is_told_which_version_a_change_was_made_on(client, monkeypatch):
    from edge_api.clients import Upstream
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
    # The longest ARN AWS gives out, as it is, with the model behind it.
    arn = f"arn:aws-us-gov:bedrock:ap-southeast-4:123456789012:application-inference-profile/{'a' * 64}"
    arns = {"model_pools": {"bedrock": [{"id": arn, "name": "Team", "base_model": "anthropic.claude-sonnet-4-6"}]}}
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


# ---------------------------------------------------------------- artifact Range streaming & GZip safety
def test_artifact_content_supports_head_and_http_byte_ranges(client):
    sid = _room(client, name="Range streaming room")
    payload = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" * 50  # 3100 bytes
    up = client.post(
        f"/api/spaces/{sid}/files",
        headers=ANA,
        files={"file": ("range_test.txt", payload, "text/plain")},
    )
    assert up.status_code == 201, up.text
    art_id = up.json()["artifact_id"]

    # HEAD returns Accept-Ranges and exact Content-Length without body
    head = client.head(f"/api/artifacts/{art_id}/content", headers=ANA)
    assert head.status_code == 200, head.text
    assert head.headers.get("accept-ranges") == "bytes"
    assert head.headers.get("content-length") == str(len(payload))
    assert head.content == b""

    # Explicit byte slice -> 206 Partial Content
    r1 = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=10-25"})
    assert r1.status_code == 206, r1.text
    assert r1.headers.get("content-range") == f"bytes 10-25/{len(payload)}"
    assert r1.headers.get("accept-ranges") == "bytes"
    assert r1.headers.get("content-encoding") is None
    assert r1.content == payload[10:26]

    # Suffix range -> last 16 bytes
    r2 = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=-16"})
    assert r2.status_code == 206
    assert r2.headers.get("content-range") == f"bytes {len(payload) - 16}-{len(payload) - 1}/{len(payload)}"
    assert r2.content == payload[-16:]

    # Open-ended range beyond EOF -> 416 Range Not Satisfiable
    r3 = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": f"bytes={len(payload) + 10}-"})
    assert r3.status_code == 416
    assert r3.headers.get("content-range") == f"bytes */{len(payload)}"

    # RFC 9110 regressions: reversed range (5-2), giant 5000-digit range, and If-Range fall back cleanly to 200 (never 500)
    r_rev = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=5-2"})
    assert r_rev.status_code == 200 and r_rev.content == payload
    r_big = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": f"bytes=0-{'9' * 5000}"})
    assert r_big.status_code == 200 and r_big.content == payload
    r_if = client.get(
        f"/api/artifacts/{art_id}/content",
        headers={**ANA, "Range": "bytes=0-15", "If-Range": '"stale-etag"'},
    )
    assert r_if.status_code == 200 and r_if.content == payload

    # HEAD and GET on download endpoint (/api/artifacts/{id}) both stay uncompressed with matching length (L5)
    dl_head = client.head(f"/api/artifacts/{art_id}", headers=ANA)
    assert dl_head.status_code == 200 and dl_head.headers.get("content-length") == str(len(payload))
    dl_get = client.get(f"/api/artifacts/{art_id}", headers={**ANA, "Accept-Encoding": "gzip"})
    assert dl_get.status_code == 200 and dl_get.headers.get("content-encoding") is None
    assert dl_get.headers.get("accept-ranges") == "bytes"
    assert dl_get.content == payload

    # HEAD /healthz hits healthz route, not SPA catch-all (L1)
    hz = client.head("/healthz")
    assert hz.status_code == 200 and "text/html" not in (hz.headers.get("content-type") or "")

    # Unauthorized user still blocked on Range and HEAD (404 opaque not-found or 403 forbidden)
    assert client.head(f"/api/artifacts/{art_id}/content", headers={"X-Conclave-User": "chloe"}).status_code in (403, 404)
    assert (
        client.get(
            f"/api/artifacts/{art_id}/content",
            headers={"X-Conclave-User": "chloe", "Range": "bytes=0-15"},
        ).status_code
        in (403, 404)
    )


def test_gzip_middleware_compresses_json_and_skips_content_and_range(client):
    from edge_api.app import _static_cache_control
    from edge_api.middleware import accepts_encoding

    _room(client, name="GZip safety room")
    # /api/spaces returns compressible JSON; force >1KB by creating a couple spaces
    for i in range(5):
        _room(client, name=f"Padding room {i} " + ("x" * 80))
    r = client.get("/api/spaces", headers={**ANA, "Accept-Encoding": "gzip"})
    assert r.status_code == 200
    assert r.headers.get("content-encoding") == "gzip"
    assert r.headers.get("accept-ranges") is None
    assert "accept-encoding" in (r.headers.get("vary") or "").lower()
    assert isinstance(r.json(), list)

    # RFC 9110 q=0 must not compress
    r_q0 = client.get("/api/spaces", headers={**ANA, "Accept-Encoding": "gzip;q=0"})
    assert r_q0.status_code == 200 and r_q0.headers.get("content-encoding") is None
    assert not accepts_encoding("br;q=0, gzip;q=0.000", "br")
    assert not accepts_encoding("br;q=0, gzip;q=0.000", "gzip")
    assert accepts_encoding("br;q=0.8, gzip;q=0.5", "br")

    # Static cache policy (M4, M5): top-level Vite hash and matching deployed build_id get immutable;
    # arbitrary ?v= mismatches and unversioned viewer assets get no-cache (revalidated via ETag).
    assert "immutable" in _static_cache_control("assets/index-XOh3_2KO.js", None, build_id="a1b2c3d4e5f6")
    assert "immutable" in _static_cache_control("assets/office-wasm/docx_wasm_bg.wasm", "a1b2c3d4e5f6", build_id="a1b2c3d4e5f6")
    assert _static_cache_control("assets/office-wasm/docx_wasm_bg.wasm", "deadbeef", build_id="a1b2c3d4e5f6") == "public, no-cache"
    assert _static_cache_control("assets/pdf/cmaps/78-RKSJ-H.bcmap", None, build_id="a1b2c3d4e5f6") == "public, no-cache"
    assert _static_cache_control("assets/excalidraw/fonts/Assistant/Assistant-Regular.woff2", None, build_id="a1b2c3d4e5f6") == "public, no-cache"


def test_a_model_list_that_cannot_be_read_is_an_error_not_a_made_up_list(client, monkeypatch):
    from edge_api.clients import Upstream
    from edge_api.deps import svc

    async def away(method, path, **_kw):
        assert (method, path) == ("GET", "/v1/models")
        raise Upstream(503, "agents service is away")

    monkeypatch.setattr(svc, "agents_call", away)
    r = client.get("/api/models", headers={"X-Conclave-User": "ana"})
    assert r.status_code == 503 and "models" not in r.json()
