"""Targeted tests for edge performance optimizations and security invariant preservation:
- doc_worker single-use pre-warmed worker pool (warm hits, strict 1-job-per-PID isolation, background replenishment,
  retry-only-before-send, no retry on crash or exit-code-3 overflow, POOL=0 escape hatch, combined OOXML op)
- middleware.py _JsonSafetyMiddleware raw UTF-8 lone surrogate rejection (HTTP 400)
- clients.py stream_upload_to_storage + local_upload_path (<8 MB closed-spool protection & CancelledError cleanup)
- teams.py outbox per-(conversation, thread) FIFO ordering + cross-conversation concurrency + return_exceptions
- runs_approvals.py IFC ordering (run workflow state strictly before label-set)
- reviews.py bounded LRU + byte-budget + TTL cache (hit skips worker, auth/flow-check strictly before cache)
- features.py invalidation generation counter (no stale re-cache across SSE invalidation)
- auth.py verified JWT cache + eviction + JWKS change invalidation + pre-evaluated L1 entry_allowed
- file_sources.py pooled client rejects Set-Cookie across users
- conclave-edge-obs scrub_text() exact redaction parity with unguarded regexes
- messages_live.py WS delta omission, thread task_id approval refresh, and full-row digest propagation
"""

from __future__ import annotations

import asyncio
import io
import time

import docx
import jwt
import openpyxl
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa


def _make_xlsx_bytes() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws["A1"] = "EBITDA"
    ws["B1"] = 42
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _make_docx_bytes(text: str = "Covenant leverage cap is 4.5x.") -> bytes:
    doc = docx.Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------- 1. doc_worker single-use pre-warmed pool


def test_doc_worker_single_use_prewarmed_pool_and_retry_semantics(tmp_path, monkeypatch):
    from edge_api import doc_worker

    xlsx_bytes = _make_xlsx_bytes()
    good_path = tmp_path / "good.xlsx"
    good_path.write_bytes(xlsx_bytes)
    bad_path = tmp_path / "bad.xlsx"
    bad_path.write_bytes(b"not-a-zip")

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker.shutdown_doc_worker_pool()

        # Pre-warm 1 single-use worker before the first job arrives
        await doc_worker.warm_doc_worker_pool(1)
        pool = doc_worker._pool_for_loop()
        assert len(pool.idle) == 1
        first_worker = pool.idle[0]
        first_pid = first_worker.proc.pid
        assert pool._spawn_count == 1
        assert pool._warm_hit_count == 0

        # Job 1 consumes the pre-warmed worker (warm hit!), worker retires in background after 1 job,
        # and a fresh replacement PID is pre-warmed in the background.
        labels = await doc_worker.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
        assert labels == []
        assert pool._warm_hit_count == 1
        if pool._retire_tasks:
            await asyncio.gather(*list(pool._retire_tasks), return_exceptions=True)
        assert first_worker.proc.returncode is not None  # exited immediately after 1 job (single-use!)
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        second_worker = pool.idle[0]
        second_pid = second_worker.proc.pid
        assert second_pid != first_pid  # NEVER reused across jobs!

        # Job 2 consumes the fresh pre-warmed worker (warm hit #2) and never shares a PID with Job 1
        blocks, partial = await doc_worker.review_list_blocks_isolated("xlsx", xlsx_bytes)
        assert not partial and any("EBITDA" in b["text"] for b in blocks)
        assert pool._warm_hit_count == 2
        if pool._retire_tasks:
            await asyncio.gather(*list(pool._retire_tasks), return_exceptions=True)
        assert second_worker.proc.returncode is not None
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        third_pid = pool.idle[0].proc.pid
        assert third_pid not in (first_pid, second_pid)

        # Error job also exits immediately and replenishes with a fresh PID
        with pytest.raises(ValueError):
            await doc_worker.validate_ooxml_header_and_labels_isolated(bad_path, "xlsx")
        if pool._replenish_tasks:
            await asyncio.gather(*list(pool._replenish_tasks), return_exceptions=True)
        assert len(pool.idle) == 1
        fourth_pid = pool.idle[0].proc.pid
        assert fourth_pid not in (first_pid, second_pid, third_pid)

        # Dead-before-send idle worker retries ONCE cleanly (spawns replacement and succeeds)
        dead_worker = pool.idle[0]
        dead_worker.proc.kill()
        await dead_worker.proc.wait()
        # Even if a stale worker slips past is_alive and raises _WorkerDeadBeforeSendError on write, it retries once.
        fake_dead = doc_worker._PooledWorker(dead_worker.proc, dead_worker.env_hash)
        pool.idle.clear()
        pool.idle.append(fake_dead)
        orig_is_alive = fake_dead.is_alive
        fake_dead.is_alive = lambda _eh: True  # force acquire() to hand out the dead worker to test write-time retry
        try:
            labels_after_dead = await doc_worker.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
            assert labels_after_dead == []
        finally:
            fake_dead.is_alive = orig_is_alive

        # Crash AFTER sending the job (IncompleteReadError) MUST NOT retry!
        call_attempts = 0
        orig_acquire = pool.acquire

        class _CrashAfterSendWorker:
            def __init__(self) -> None:
                self.proc = dead_worker.proc

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                nonlocal call_attempts
                call_attempts += 1
                raise asyncio.IncompleteReadError(b"", 4)

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                return None

            async def retire(self) -> None:
                return None

        async def _acquire_crashing(_env, _eh):
            return _CrashAfterSendWorker(), True

        pool.acquire = _acquire_crashing  # type: ignore[assignment]
        try:
            with pytest.raises(doc_worker.DocWorkerError, match="failed to process"):
                await doc_worker._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert call_attempts == 1, "crashing worker after send must NEVER be retried"
        finally:
            pool.acquire = orig_acquire  # type: ignore[assignment]

        # Exit code 3 (oversized output) MUST NOT retry and MUST report size limit error
        overflow_attempts = 0

        class _Exit3Worker:
            def __init__(self) -> None:
                self.proc = type("_P", (), {"returncode": 3, "pid": 0, "stdin": None, "stdout": None})()
                self.used = False

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                nonlocal overflow_attempts
                overflow_attempts += 1
                raise doc_worker._FrameOverflowError("Document worker output exceeded size limit.")

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                return None

            async def retire(self) -> None:
                return None

        async def _acquire_exit3(_env, _eh):
            return _Exit3Worker(), True

        pool.acquire = _acquire_exit3  # type: ignore[assignment]
        try:
            with pytest.raises(doc_worker.DocWorkerError, match="exceeded size limit"):
                await doc_worker._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert overflow_attempts == 1, "exit-code-3 overflow must NEVER be retried"
        finally:
            pool.acquire = orig_acquire  # type: ignore[assignment]

        await doc_worker.shutdown_doc_worker_pool()

        # CONCLAVE_DOC_WORKER_POOL=0 escape hatch bypasses the pool completely
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "0")
        labels_oneshot = await doc_worker.validate_ooxml_header_and_labels_isolated(good_path, "xlsx")
        assert labels_oneshot == []
        assert len(doc_worker._pool_for_loop().idle) == 0

    asyncio.run(_run())


# ---------------------------------------------------------------- 2. reviews.py LRU cache + auth/flow-check order


def test_reviews_lru_cache_hits_after_auth_and_still_blocks_unauthorized(client, monkeypatch):
    from edge_api.routes import reviews

    reviews.clear_review_parse_cache()
    ana, chloe = {"X-Conclave-User": "ana"}, {"X-Conclave-User": "chloe"}
    room = client.post("/api/spaces", headers=ana, json={"name": "LRU Review Room", "members": []})
    assert room.status_code == 201, room.text
    sid = room.json()["space_id"]

    up = client.post(
        f"/api/spaces/{sid}/files",
        headers=ana,
        files={
            "file": (
                "memo.docx",
                _make_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert up.status_code == 201, up.text
    aid = up.json()["artifact_id"]

    block_calls = 0
    real_blocks = reviews.review_list_blocks_isolated

    async def _counted_blocks(*a, **kw):
        nonlocal block_calls
        block_calls += 1
        return await real_blocks(*a, **kw)

    tc_calls = 0
    real_tc = reviews.docx_read_changes_isolated

    async def _counted_tc(*a, **kw):
        nonlocal tc_calls
        tc_calls += 1
        return await real_tc(*a, **kw)

    monkeypatch.setattr(reviews, "review_list_blocks_isolated", _counted_blocks)
    monkeypatch.setattr(reviews, "docx_read_changes_isolated", _counted_tc)

    # First call populates LRU cache; second call hits cache without invoking doc_worker again
    r1 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=ana)
    assert r1.status_code == 200 and block_calls == 1
    r2 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=ana)
    assert r2.status_code == 200 and r2.json() == r1.json() and block_calls == 1

    t1 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=ana)
    assert t1.status_code == 200 and tc_calls == 1
    t2 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=ana)
    assert t2.status_code == 200 and t2.json() == t1.json() and tc_calls == 1

    # Non-member MUST still be blocked with 404 even while the LRU cache is warm!
    assert client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=chloe).status_code == 404
    assert client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=chloe).status_code == 404


# ---------------------------------------------------------------- 3. auth.py JWT cache + L1 entry_allowed


def test_entra_jwt_cache_hits_eviction_and_l1_skips_group_remapping(monkeypatch):
    from edge_api import auth as auth_mod

    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub = priv.public_key()
    tenant = "11111111-2222-3333-4444-555555555555"
    aud = "conclave-app"
    iss = f"https://login.microsoftonline.com/{tenant}/v2.0"

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "entra")
    monkeypatch.setenv("CONCLAVE_ENTRA_TENANT_ID", tenant)
    monkeypatch.setenv("CONCLAVE_ENTRA_AUDIENCE", aud)
    monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", "firm.example")
    monkeypatch.setenv("CONCLAVE_ENTRA_GROUP_SOURCE", "jwt")
    monkeypatch.setenv("CONCLAVE_ENTRA_ENTRY_GROUPS", "grp-entry")
    monkeypatch.setenv("CONCLAVE_ENTRA_SYNC_CACHE_TTL", "60")
    monkeypatch.setenv("CONCLAVE_ENTRA_GROUP_CACHE_TTL", "1200")

    inst = auth_mod.Auth()
    inst._jwks_keys = {"k1": pub}
    inst._jwks_fetched_at = time.monotonic()

    now = int(time.time())
    many_groups = ["grp-entry", *(f"grp-{i}" for i in range(500))]
    token = jwt.encode(
        {
            "sub": "sub-ana",
            "oid": "oid-ana-1",
            "tid": tenant,
            "iss": iss,
            "aud": aud,
            "iat": now,
            "exp": now + 600,
            "preferred_username": "ana@firm.example",
            "name": "Ana",
            "groups": many_groups,
        },
        priv,
        algorithm="RS256",
        headers={"kid": "k1"},
    )

    decode_calls = 0
    real_decode = auth_mod.jwt.decode

    def _counted_decode(*a, **kw):
        nonlocal decode_calls
        decode_calls += 1
        return real_decode(*a, **kw)

    map_calls = 0
    real_map = inst._map_and_validate_groups

    def _counted_map(*a, **kw):
        nonlocal map_calls
        map_calls += 1
        return real_map(*a, **kw)

    async def _fake_core(_method: str, path: str, **_kw):
        assert path == "/v1/auth/entra-sync"
        return {"principal_id": "ana"}

    monkeypatch.setattr(auth_mod.jwt, "decode", _counted_decode)
    monkeypatch.setattr(inst, "_map_and_validate_groups", _counted_map)

    async def _run():
        hdrs = {"authorization": f"Bearer {token}"}
        p1, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p1 == "ana"
        assert decode_calls == 1
        assert map_calls == 1

        # Second call hits BOTH verified JWT cache and L1 cache (0 jwt.decode, 0 group remapping!)
        p2, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p2 == "ana"
        assert decode_calls == 1
        assert map_calls == 1
        assert inst.stats()["jwt_cache_hits"] == 1
        assert inst.stats()["l1_hits"] == 1

        # evict_oid clears BOTH L1 and JWT cache
        inst.evict_oid(external_oid="oid-ana-1")
        p3, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p3 == "ana"
        assert decode_calls == 2
        assert map_calls == 2

        # evict_all clears BOTH L1 and JWT cache
        inst.evict_all()
        p4, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p4 == "ana"
        assert decode_calls == 3
        assert map_calls == 3

    asyncio.run(_run())


# ---------------------------------------------------------------- 4. conclave-edge-obs scrub_text parity


def test_edge_obs_scrub_text_matches_unguarded_regex_parity():
    import conclave_edge_obs as obs

    def _unguarded_scrub(text: str) -> str:
        out = obs._DSN_PASSWORD_RE.sub(r"\1[REDACTED]\2", text)
        out = obs._WEBHOOK_PATH_RE.sub(r"\1/[REDACTED]", out)
        out = obs._URL_QUERY_IN_TEXT_RE.sub(r"\1?[REDACTED]", out)
        out = obs._PG_DETAIL_LINE_RE.sub(r"\1[REDACTED]", out)
        out = obs._PG_KEY_DETAIL_RE.sub(r"\1([REDACTED])=([REDACTED])", out)
        out = obs._PG_FAILING_ROW_RE.sub(r"\1([REDACTED])", out)
        out = obs._PYDANTIC_INPUT_RE.sub(r"\1[REDACTED]", out)
        out = obs._QUERY_SECRET_RE.sub(r"\1[REDACTED]", out)
        out = obs.SECRET_VALUE_RE.sub("[REDACTED]", out)
        return out

    samples = [
        "",
        "ok",
        "123",
        "GET /api/spaces/sp_1",
        "postgresql://user:s3cr3tPass@db.internal:5432/conclave",
        "POST https://tenant.webhook.office.com/webhookb2/abc-123/IncomingWebhook/secret-token/xyz",
        "GET https://graph.microsoft.com/v1.0/me?access_token=topsecret123&foo=bar",
        "ERROR: duplicate key\nDETAIL: Key (email)=(alice@firm.example) already exists.\nCONTEXT: SQL statement",
        "Failing row contains (1, 'sensitive', 'data')",
        "ValidationError: [type=string_type, input_value='my-secret-body', input_type=dict]",
        "sig=deadbeef123",
        "api_key=abc123def456",
        "Authorization: Bearer abcdef1234567890._-",
        "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhbmEiLCJleHAiOjF9.signaturevalue123456",
        "AKIAIOSFODNN7EXAMPLE",
        "sk-or-v1-1234567890abcdef",
        "sk-live_1234567890abcdefghij",
        "ghp_1234567890abcdefghij123456",
        "xoxb-1234567890-abcdef",
        "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----",
    ]
    for sample in samples:
        expected = _unguarded_scrub(sample)
        actual = obs.scrub_text(sample)
        assert actual == expected, f"parity mismatch for {sample!r}: {actual!r} != {expected!r}"
        if sample and sample not in ("", "ok", "123", "GET /api/spaces/sp_1"):
            assert "[REDACTED]" in actual, f"expected redaction for {sample!r}, got {actual!r}"


# ---------------------------------------------------------------- 5. WS delta handling in messages_live.py


def test_messages_live_ws_sends_delta_only_on_plain_chat_message(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_delta_1"
    state = {
        "messages": [
            {"message_id": "msg_1", "epoch": 1, "author": "ana", "kind": "chat", "body": {"text": "Hello"}}
        ],
        "approvals": [],
        "files": [{"artifact_id": "art_1", "version": 1, "name": "memo.pdf", "title": "Memo"}],
        "memories": [{"memory_id": "mem_1", "updated_at": "2026-12-29T00:00:00Z", "title": "Note 1"}],
    }
    calls_after_init: list[str] = []
    recording = False
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if recording and method == "GET":
            calls_after_init.append(path)
        if path == f"/v1/spaces/{sid}":
            return {"space_id": sid, "kind": "private", "name": "Delta Room", "current_epoch": 1, "members": ["ana", "ben"]}
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [{"principal_id": "ana", "display_name": "Ana"}], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return list(state["files"])
        if path == f"/v1/spaces/{sid}/memories":
            return list(state["memories"])
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert {"messages", "approvals", "files", "memories"} <= set(initial.keys())
        assert len(initial["messages"]) == 1

        # Wait briefly for on_open wake to settle, then start recording GET calls
        time.sleep(0.1)
        calls_after_init.clear()
        recording = True

        # 1. Plain chat message -> core only queried for /messages; WS payload omits unchanged approvals/files/memories
        state["messages"].append(
            {"message_id": "msg_2", "epoch": 1, "author": "ben", "kind": "chat", "body": {"text": "Delta check!"}}
        )
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "epoch": 1})

        delta = ws.receive_json()
        assert "messages" in delta and delta["messages"][0]["message_id"] == "msg_2"
        assert "approvals" not in delta, f"unchanged approvals leaked into WS delta: {delta}"
        assert "files" not in delta, f"unchanged files leaked into WS delta: {delta}"
        assert "memories" not in delta, f"unchanged memories leaked into WS delta: {delta}"
        assert f"/v1/spaces/{sid}/messages" in calls_after_init
        assert "/v1/approvals" not in calls_after_init
        assert f"/v1/spaces/{sid}/artifacts" not in calls_after_init
        assert f"/v1/spaces/{sid}/memories" not in calls_after_init

        # 2. Memory event -> core only queried for /memories; WS payload includes ONLY memories
        calls_after_init.clear()
        state["memories"].append(
            {"memory_id": "mem_2", "updated_at": "2026-12-29T00:01:00Z", "title": "Note 2"}
        )
        sse_queue.put_nowait({"type": "space_event", "kind": "memory", "epoch": 1})
        mem_delta = ws.receive_json()
        assert "memories" in mem_delta and len(mem_delta["memories"]) == 2
        assert "messages" not in mem_delta
        assert "approvals" not in mem_delta
        assert "files" not in mem_delta
        assert calls_after_init == [f"/v1/spaces/{sid}/memories"]

        sse_queue.put_nowait({"type": "__stop__"})


# ---------------------------------------------------------------- 6. Raw UTF-8 lone surrogate rejection (HTTP 400)


def test_json_safety_middleware_rejects_raw_utf8_lone_surrogate(client):
    ana = {"X-Conclave-User": "ana", "Content-Type": "application/json"}
    resp = client.post("/api/spaces", headers=ana, content=b'{"a":"x\xed\xa0\x80y"}')
    assert resp.status_code == 400, f"expected 400 for raw UTF-8 lone surrogate, got {resp.status_code}: {resp.text}"


# ---------------------------------------------------------------- 7. local_upload_path <8MB closed spool + CancelledError


def test_local_upload_path_survives_s3_upload_fileobj_closing_spool_and_cleans_up_on_cancel(monkeypatch, tmp_path):
    from edge_api import clients
    from fastapi import UploadFile
    from starlette.datastructures import Headers

    payload = b"hello-under-8mb-upload-payload" * 100
    uploaded_blobs: dict[tuple[str, str], bytes] = {}
    download_calls = 0

    class _FakeS3:
        def upload_fileobj(self, fileobj, bucket, key):
            # Reproduce real s3transfer non-multipart (<8 MB) behavior: reads fileobj AND closes it!
            uploaded_blobs[(bucket, key)] = fileobj.read()
            fileobj.close()

        def download_file(self, bucket, key, filename):
            nonlocal download_calls
            download_calls += 1
            with open(filename, "wb") as fh:
                fh.write(uploaded_blobs[(bucket, key)])

    fake_s3 = _FakeS3()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://test-bucket/artifacts")
    monkeypatch.setattr(clients, "_s3_client", lambda: fake_s3)

    async def _run():
        spool = io.BytesIO(payload)
        upload = UploadFile(file=spool, filename="report.pdf", headers=Headers({"content-type": "application/pdf"}))
        uri, size, _sha, _head = await clients.stream_upload_to_storage(
            "sp_1", 1, "report.pdf", upload, max_bytes=10 * 1024 * 1024
        )
        assert uri.startswith("s3://test-bucket/artifacts/")
        assert size == len(payload)
        assert not spool.closed, "Non-closing proxy must protect upload spool from s3transfer close()"

        async with clients.local_upload_path(uri, upload) as local_path:
            assert local_path.read_bytes() == payload
        assert download_calls == 0, "local_upload_path must NOT fall back to S3 download_file for <8 MB uploads"

        # CancelledError during copy must clean up temp directory without leaking files
        before_dirs = {p.name for p in tmp_path.iterdir()}
        real_mkdtemp = clients.tempfile.mkdtemp
        monkeypatch.setattr(clients.tempfile, "mkdtemp", lambda prefix="": real_mkdtemp(prefix=prefix, dir=str(tmp_path)))

        def _cancel_copy(_src, _dest):
            raise asyncio.CancelledError()

        monkeypatch.setattr(clients, "_copy_fileobj_to_path", _cancel_copy)
        with pytest.raises(asyncio.CancelledError):
            async with clients.local_upload_path(uri, upload):
                pass
        after_dirs = {p.name for p in tmp_path.iterdir()}
        assert after_dirs == before_dirs, f"temp dir leaked on CancelledError: {after_dirs - before_dirs}"

    asyncio.run(_run())


# ---------------------------------------------------------------- 8. Teams outbox per-conversation ordering + return_exceptions


def test_teams_outbox_preserves_per_conversation_order_and_runs_distinct_groups_concurrently(monkeypatch):
    from chat_adapter.teams import TeamsAdapter

    monkeypatch.setenv("CONCLAVE_TEAMS_APP_ID", "app-id")
    monkeypatch.setenv("CONCLAVE_TEAMS_APP_PASSWORD", "secret")

    class _FakeCore:
        def __init__(self, items):
            self._items = items

        async def claim_outbox(self, provider: str, limit: int = 10):
            assert provider == "teams"
            return list(self._items)

        async def report_sent(self, *a, **kw):
            return {}

    items = [
        {"delivery_id": "a1", "attempt": 1, "to": {"conversation_id": "convA", "thread_ref": "t1"}},
        {"delivery_id": "b1", "attempt": 1, "to": {"conversation_id": "convB", "thread_ref": ""}},
        {"delivery_id": "a2", "attempt": 1, "to": {"conversation_id": "convA", "thread_ref": "t1"}},
        {"delivery_id": "c1", "attempt": 1, "to": {"conversation_id": "convC", "thread_ref": ""}},
        {"delivery_id": "a3", "attempt": 1, "to": {"conversation_id": "convA", "thread_ref": "t1"}},
    ]

    adapter = TeamsAdapter(_FakeCore(items))  # type: ignore[arg-type]
    adapter.enabled_in_core = True

    events: list[tuple[str, str]] = []
    active = 0
    max_active = 0

    async def _fake_deliver(item):
        nonlocal active, max_active
        did = item["delivery_id"]
        active += 1
        max_active = max(max_active, active)
        events.append(("start", did))
        try:
            # Make a1 slower than a2/a3 so unordered concurrency would invert their order
            await asyncio.sleep(0.05 if did == "a1" else 0.02)
            if did == "c1":
                raise RuntimeError("boom in convC")
            events.append(("end", did))
        finally:
            active -= 1

    adapter._deliver_item = _fake_deliver  # type: ignore[method-assign]

    count = asyncio.run(adapter.drain_outbox())
    assert count == 5
    # Distinct conversations ran concurrently (>1 in flight)
    assert max_active >= 2, f"expected concurrent delivery across conversations, saw max_active={max_active}"
    # Items in convA/t1 executed strictly sequentially: start a1 -> end a1 -> start a2 -> end a2 -> start a3 -> end a3
    a_events = [e for e in events if e[1].startswith("a")]
    assert a_events == [
        ("start", "a1"),
        ("end", "a1"),
        ("start", "a2"),
        ("end", "a2"),
        ("start", "a3"),
        ("end", "a3"),
    ]
    # Failure in convC did not abort convB or convA
    assert ("end", "b1") in events


# ---------------------------------------------------------------- 9. runs_approvals IFC ordering + features gen + JWKS cache clear + file_sources cookies


def test_runs_approvals_fetches_state_strictly_before_label_set(monkeypatch):
    from edge_api.routes import runs_approvals

    order: list[str] = []

    async def _fake_task_for(task_id: str, user: str):
        return {"task_id": task_id, "status": "running", "requested_by": user, "agent_role": "lead"}

    async def _fake_agents_call(method: str, path: str, **kw):
        order.append("state:start")
        await asyncio.sleep(0.03)
        order.append("state:end")
        return {"phase": "running", "steps": [{"stepId": "s1"}]}

    async def _fake_core(method: str, path: str, **kw):
        if path.endswith("/label-set"):
            order.append("label-set")
            return {"label_ids": []}
        if path.endswith("/details"):
            order.append("details")
            return {"task_id": "tsk_1"}
        return {}

    monkeypatch.setattr(runs_approvals, "_task_for", _fake_task_for)
    monkeypatch.setattr(runs_approvals.svc, "agents_call", _fake_agents_call)
    monkeypatch.setattr(runs_approvals.svc, "core", _fake_core)

    async def _run():
        order.clear()
        res1 = await runs_approvals.run_state("tsk_1", user="ana")
        assert res1["workflow"]["steps"] == [{"stepId": "s1"}]
        assert order.index("state:end") < order.index("label-set")

        order.clear()
        res2 = await runs_approvals.run_details("tsk_1", user="ana")
        assert res2["workflow"]["steps"] == [{"stepId": "s1"}]
        assert order.index("state:end") < order.index("label-set")

    asyncio.run(_run())


def test_feature_cache_generation_blocks_stale_in_flight_recache(monkeypatch):
    from edge_api.routes import features

    features.invalidate_feature_cache()
    gate = asyncio.Event()
    calls = 0

    async def _fake_core(method: str, path: str, **kw):
        nonlocal calls
        calls += 1
        if calls == 1:
            await gate.wait()
            return {"features": {"diagrams": True}}
        return {"features": {"diagrams": False}}

    monkeypatch.setattr(features.svc, "core", _fake_core)

    async def _run():
        t1 = asyncio.create_task(features.effective_features_for("ana"))
        await asyncio.sleep(0.01)
        features.invalidate_feature_cache()
        gate.set()
        first = await t1
        assert first == {"diagrams": True}
        # Because invalidate_feature_cache() bumped generation mid-flight, stale True MUST NOT be cached
        second = await features.effective_features_for("ana")
        assert second == {"diagrams": False}
        assert calls == 2

    asyncio.run(_run())


def test_entra_load_jwks_clears_jwt_cache_on_key_rotation(monkeypatch):
    import json as _json

    import httpx
    from edge_api import auth as auth_mod

    priv1 = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv2 = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk1 = _json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv1.public_key()))
    jwk1.update({"kid": "k1", "use": "sig"})
    jwk2 = _json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(priv2.public_key()))
    jwk2.update({"kid": "k2", "use": "sig"})

    tenant = "11111111-2222-3333-4444-555555555555"
    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "entra")
    monkeypatch.setenv("CONCLAVE_ENTRA_TENANT_ID", tenant)
    monkeypatch.setenv("CONCLAVE_ENTRA_AUDIENCE", "conclave-app")
    monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", "firm.example")
    monkeypatch.setenv("CONCLAVE_ENTRA_GROUP_SOURCE", "jwt")

    inst = auth_mod.Auth()
    active_jwks = {"keys": [jwk1]}

    def _handler(_req):
        return httpx.Response(200, json=active_jwks)

    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def _mock_client(_timeout: float):
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler)) as c:
            yield c

    monkeypatch.setattr(auth_mod, "_auth_http_client", _mock_client)

    async def _run():
        await inst._load_jwks(force=False)
        inst._jwt_cache["tokhash"] = (time.monotonic() + 300.0, object())  # type: ignore[assignment]
        # Same key set -> cache preserved. The clock counts from when the machine started, so 0 is not always long ago.
        inst._jwks_fetched_at = float("-inf")
        await inst._load_jwks(force=False)
        assert "tokhash" in inst._jwt_cache
        # Rotated key set -> _jwt_cache cleared immediately
        active_jwks["keys"] = [jwk2]
        inst._jwks_fetched_at = float("-inf")
        await inst._load_jwks(force=False)
        assert len(inst._jwt_cache) == 0

    asyncio.run(_run())


def test_file_sources_pooled_client_rejects_cookies():
    from edge_api import file_sources

    async def _run():
        c = file_sources._client()
        try:
            # Verify reject-all policy rejects Set-Cookie extraction
            import httpx

            req = httpx.Request("GET", "https://graph.microsoft.com/v1.0/me")
            resp = httpx.Response(200, headers={"Set-Cookie": "sid=user-a; Path=/"}, request=req)
            c.cookies.extract_cookies(resp)
            assert len(c.cookies) == 0
        finally:
            await file_sources.close_file_sources_clients()

    asyncio.run(_run())


def test_messages_live_ws_refreshes_thread_approvals_and_full_row_digests(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_thread_apr_1"
    state = {
        "messages": [
            {"message_id": "msg_1", "epoch": 1, "author": "ana", "kind": "task", "task_id": "tsk_1", "body": {"prompt": "Go"}}
        ],
        "approvals": [
            {
                "approval_id": "apr_1",
                "space_id": sid,
                "status": "pending",
                "current_stage": 0,
                "stages": [{"role": "lead", "status": "pending"}],
                "summary": {"action": "Send email"},
            }
        ],
        "files": [
            {
                "artifact_id": "art_1",
                "version": 1,
                "name": "memo.pdf",
                "title": "Memo",
                "page_count": 1,
                "classification_state": "pending",
                "label_ids": [],
            }
        ],
        "memories": [],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {"space_id": sid, "kind": "private", "name": "Thread Apr Room", "current_epoch": 1, "members": ["ana"]}
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [{"principal_id": "ana", "display_name": "Ana"}], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return list(state["files"])
        if path == f"/v1/spaces/{sid}/memories":
            return list(state["memories"])
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert len(initial["approvals"]) == 1
        time.sleep(0.1)

        # 1. Message SSE event with task_id updates approval stages (even with same status/current_stage!)
        state["approvals"] = [
            {
                "approval_id": "apr_1",
                "space_id": sid,
                "status": "pending",
                "current_stage": 0,
                "stages": [{"role": "lead", "status": "approved", "decided_by": "ana"}],
                "summary": {"action": "Send email"},
            }
        ]
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "task_id": "tsk_1", "epoch": 1})
        delta = ws.receive_json()
        assert "approvals" in delta
        assert delta["approvals"][0]["stages"][0]["status"] == "approved"

        # 2. Artifact update to classification_state / label_ids / page_count propagates via full-row file digest
        state["files"] = [
            {
                "artifact_id": "art_1",
                "version": 1,
                "name": "memo.pdf",
                "title": "Memo",
                "page_count": 4,
                "classification_state": "classified",
                "label_ids": ["lbl_restricted"],
            }
        ]
        sse_queue.put_nowait({"type": "space_event", "kind": "artifact", "epoch": 1})
        file_delta = ws.receive_json()
        assert "files" in file_delta
        assert file_delta["files"][0]["classification_state"] == "classified"
        assert file_delta["files"][0]["label_ids"] == ["lbl_restricted"]
        assert file_delta["files"][0]["page_count"] == 4

        sse_queue.put_nowait({"type": "__stop__"})


def test_doc_worker_startup_errors_wrap_as_doc_worker_error_and_cancellation_propagates(monkeypatch):
    from edge_api import doc_worker

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker.shutdown_doc_worker_pool()

        # M2: child dying during startup handshake raises DocWorkerError, not IncompleteReadError
        orig_exec = asyncio.create_subprocess_exec

        async def _dying_subprocess(*_a, **_kw):
            return await orig_exec(
                doc_worker.sys.executable,
                "-c",
                "import sys; sys.exit(1)",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _dying_subprocess)
        with pytest.raises(doc_worker.DocWorkerError, match="startup handshake"):
            await doc_worker._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
        monkeypatch.undo()

        # L1: cancelling a task awaiting _finish_cleanup MUST propagate CancelledError
        never = asyncio.Event()

        class _FakeProc:
            pid = 0
            returncode = 0
            stdin = None
            stdout = None
            stderr = None

        w = doc_worker._PooledWorker(_FakeProc(), "hash")  # type: ignore[arg-type]

        async def _hang_stderr():
            await never.wait()

        w._stderr_task = asyncio.create_task(_hang_stderr())
        cleanup_task = asyncio.create_task(w._finish_cleanup())
        await asyncio.sleep(0.02)
        cleanup_task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await cleanup_task
        assert cleanup_task.cancelled()
        await doc_worker.shutdown_doc_worker_pool()

    asyncio.run(_run())


def test_messages_live_partial_syncs_do_not_starve_periodic_full_refresh(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "0.35")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_starve_check_1"
    state = {
        "messages": [],
        "approvals": [{"approval_id": "apr_exp", "space_id": sid, "status": "pending"}],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {"space_id": sid, "kind": "private", "name": "Starve Room", "current_epoch": 1, "members": ["ana"]}
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return []
        if path == f"/v1/spaces/{sid}/memories":
            return []
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert initial["approvals"][0]["status"] == "pending"

        # Expire approval silently (no approval SSE event, just like core's 30s sweep)
        state["approvals"] = [{"approval_id": "apr_exp", "space_id": sid, "status": "expired"}]

        # Flood frequent message-only SSE events faster than the 0.35s full interval.
        # Partial message syncs MUST NOT push out next_full_read, so the periodic full refresh still delivers expiry.
        saw_expired = False
        for idx in range(6):
            state["messages"].append(
                {"message_id": f"m_{idx}", "epoch": 1, "author": "ana", "kind": "chat", "body": {"text": f"hi {idx}"}}
            )
            sse_queue.put_nowait({"type": "space_event", "kind": "message", "epoch": 1})
            time.sleep(0.1)
            frame = ws.receive_json()
            if "approvals" in frame and frame["approvals"][0]["status"] == "expired":
                saw_expired = True
                break
        if not saw_expired:
            frame = ws.receive_json()
            saw_expired = "approvals" in frame and frame["approvals"][0]["status"] == "expired"
        assert saw_expired, "frequent partial syncs starved periodic full-snapshot approval refresh"
        sse_queue.put_nowait({"type": "__stop__"})


def test_teams_pooled_client_rejects_cookies():
    import httpx
    from chat_adapter.core_client import CoreChatClient
    from chat_adapter.teams import TeamsAdapter

    async def _run():
        adapter = TeamsAdapter(CoreChatClient())
        try:
            c = adapter._http_client()
            req = httpx.Request("GET", "https://smba.trafficmanager.net/amer/v3/conversations")
            resp = httpx.Response(200, headers={"Set-Cookie": "sid=bot; Path=/"}, request=req)
            c.cookies.extract_cookies(resp)
            assert len(c.cookies) == 0
        finally:
            await adapter.aclose()

    asyncio.run(_run())


def test_doc_worker_deep_json_releases_worker_and_startup_logs_stderr(monkeypatch, caplog):
    import logging

    from edge_api import doc_worker

    async def _run():
        monkeypatch.setenv("CONCLAVE_DOC_WORKER_POOL", "1")
        await doc_worker.shutdown_doc_worker_pool()

        # L4: startup stderr is logged before raising DocWorkerError
        orig_exec = asyncio.create_subprocess_exec

        async def _stderr_dying_subprocess(*_a, **_kw):
            return await orig_exec(
                doc_worker.sys.executable,
                "-c",
                "import sys; sys.stderr.write('ImportError: broken image\\n'); sys.stderr.flush(); sys.exit(1)",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _stderr_dying_subprocess)
        with (
            caplog.at_level(logging.WARNING, logger="conclave.edge.doc_worker"),
            pytest.raises(doc_worker.DocWorkerError, match="startup handshake"),
        ):
            await doc_worker._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
        assert any("ImportError: broken image" in rec.message for rec in caplog.records)
        monkeypatch.undo()

        # L3: deeply nested JSON response (RecursionError) releases & kills worker cleanly and raises DocWorkerError
        pool = doc_worker._pool_for_loop()
        killed = False

        class _DeepJsonWorker:
            proc = type("_P", (), {"returncode": None, "pid": 0, "stdin": None, "stdout": None})()

            async def call(self, _payload: bytes, timeout: float) -> bytes:
                return (b"[" * 5000) + (b"]" * 5000)

            def pop_stderr_text(self) -> str:
                return ""

            async def kill(self) -> None:
                nonlocal killed
                killed = True

            async def retire(self) -> None:
                return None

        deep_worker = _DeepJsonWorker()
        orig_acquire = pool.acquire

        async def _acquire_deep(_env, _eh):
            pool.active.add(deep_worker)  # type: ignore[arg-type]
            return deep_worker, True

        pool.acquire = _acquire_deep  # type: ignore[assignment]
        try:
            with pytest.raises(doc_worker.DocWorkerError, match="unreadable response"):
                await doc_worker._run_worker_pooled("validate_ooxml_header", b"{}", timeout=5.0)
            assert killed, "worker must be killed on RecursionError"
            assert deep_worker not in pool.active, "worker must be removed from pool.active on RecursionError"
        finally:
            pool.acquire = orig_acquire  # type: ignore[assignment]
            await doc_worker.shutdown_doc_worker_pool()

    asyncio.run(_run())


def test_messages_live_access_reason_triggers_full_refresh_and_reconnect_marks_all_dirty(monkeypatch):
    from edge_api.app import app
    from edge_api.deps import svc
    from fastapi.testclient import TestClient

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")
    monkeypatch.setenv("CONCLAVE_LIVE_INTERVAL", "60")
    monkeypatch.setenv("CONCLAVE_AUTH_EVICT_STREAM", "0")
    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setenv("CONCLAVE_DISABLE_FILE_READER", "1")

    sid = "sp_access_refresh_1"
    state = {
        "messages": [],
        "approvals": [],
        "files": [{"artifact_id": "art_1", "version": 1, "name": "secret.pdf", "title": "Secret"}],
        "memories": [{"memory_id": "mem_1", "text": "Confidential note"}],
    }
    sse_queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _fake_core(method: str, path: str, **kw):
        if path == f"/v1/spaces/{sid}":
            return {"space_id": sid, "kind": "division", "name": "Div Room", "current_epoch": 1, "members": ["ana"]}
        if path == f"/v1/spaces/{sid}/presence":
            return {"viewers": [], "every_seconds": 60.0}
        if path == f"/v1/spaces/{sid}/messages":
            return list(state["messages"])
        if path == "/v1/approvals":
            return list(state["approvals"])
        if path == f"/v1/spaces/{sid}/artifacts":
            return list(state["files"])
        if path == f"/v1/spaces/{sid}/memories":
            return list(state["memories"])
        return {}

    async def _fake_core_sse(path: str, params=None, *, on_open=None):
        if on_open is not None:
            on_open()
        while True:
            ev = await sse_queue.get()
            if ev.get("type") == "__stop__":
                return
            yield ev

    monkeypatch.setattr(svc, "core", _fake_core)
    monkeypatch.setattr(svc, "core_sse", _fake_core_sse)

    with TestClient(app) as tc, tc.websocket_connect(f"/api/spaces/{sid}/live?as=ana") as ws:
        initial = ws.receive_json()
        assert len(initial["files"]) == 1 and len(initial["memories"]) == 1
        time.sleep(0.1)

        # Viewer loses access to file & memory; core emits space_event kind=message, reason=access
        state["files"] = []
        state["memories"] = []
        sse_queue.put_nowait({"type": "space_event", "kind": "message", "reason": "access", "epoch": 1})
        frame = ws.receive_json()
        assert frame.get("files") == []
        assert frame.get("memories") == []

        sse_queue.put_nowait({"type": "__stop__"})
