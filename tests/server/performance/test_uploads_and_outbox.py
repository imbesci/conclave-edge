from __future__ import annotations

import asyncio
import io
import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa


def test_json_safety_middleware_rejects_raw_utf8_lone_surrogate(client):
    ana = {"X-Conclave-User": "ana", "Content-Type": "application/json"}
    resp = client.post("/api/spaces", headers=ana, content=b'{"a":"x\xed\xa0\x80y"}')
    assert resp.status_code == 400, (
        f"expected 400 for raw UTF-8 lone surrogate, got {resp.status_code}: {resp.text}"
    )


def test_local_upload_path_survives_s3_upload_fileobj_closing_spool_and_cleans_up_on_cancel(
    monkeypatch, tmp_path
):
    from edge_api.clients import artifact_storage
    from fastapi import UploadFile
    from starlette.datastructures import Headers

    payload = b"hello-under-8mb-upload-payload" * 100
    uploaded_blobs: dict[tuple[str, str], bytes] = {}
    download_calls = 0

    class _FakeS3:
        def upload_fileobj(self, fileobj, bucket, key):
            uploaded_blobs[(bucket, key)] = fileobj.read()
            fileobj.close()

        def download_file(self, bucket, key, filename):
            nonlocal download_calls
            download_calls += 1
            with open(filename, "wb") as fh:
                fh.write(uploaded_blobs[(bucket, key)])

    fake_s3 = _FakeS3()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://test-bucket/artifacts")
    monkeypatch.setattr(artifact_storage, "_s3_client", lambda: fake_s3)

    async def _run():
        spool = io.BytesIO(payload)
        upload = UploadFile(
            file=spool, filename="report.pdf", headers=Headers({"content-type": "application/pdf"})
        )
        uri, size, _sha, _head = await artifact_storage.stream_upload_to_storage(
            "sp_1", 1, "report.pdf", upload, max_bytes=10 * 1024 * 1024
        )
        assert uri.startswith("s3://test-bucket/artifacts/")
        assert size == len(payload)
        assert not spool.closed, "Non-closing proxy must protect upload spool from s3transfer close()"

        async with artifact_storage.local_upload_path(uri, upload) as local_path:
            assert local_path.read_bytes() == payload
        assert download_calls == 0, (
            "local_upload_path must NOT fall back to S3 download_file for <8 MB uploads"
        )

        before_dirs = {p.name for p in tmp_path.iterdir()}
        real_mkdtemp = artifact_storage.tempfile.mkdtemp
        monkeypatch.setattr(
            artifact_storage.tempfile,
            "mkdtemp",
            lambda prefix="": real_mkdtemp(prefix=prefix, dir=str(tmp_path)),
        )

        def _cancel_copy(_src, _dest):
            raise asyncio.CancelledError()

        monkeypatch.setattr(artifact_storage, "_copy_fileobj_to_path", _cancel_copy)
        with pytest.raises(asyncio.CancelledError):
            async with artifact_storage.local_upload_path(uri, upload):
                pass
        after_dirs = {p.name for p in tmp_path.iterdir()}
        assert after_dirs == before_dirs, f"temp dir leaked on CancelledError: {after_dirs - before_dirs}"

    asyncio.run(_run())


def test_teams_outbox_preserves_per_conversation_order_and_runs_distinct_groups_concurrently(monkeypatch):
    from chat_adapter.teams.adapter import TeamsAdapter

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

    adapter = TeamsAdapter(_FakeCore(items))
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
            await asyncio.sleep(0.05 if did == "a1" else 0.02)
            if did == "c1":
                raise RuntimeError("boom in convC")
            events.append(("end", did))
        finally:
            active -= 1

    adapter._deliver_item = _fake_deliver

    count = asyncio.run(adapter.drain_outbox())
    assert count == 5
    assert max_active >= 2, f"expected concurrent delivery across conversations, saw max_active={max_active}"
    a_events = [e for e in events if e[1].startswith("a")]
    assert a_events == [
        ("start", "a1"),
        ("end", "a1"),
        ("start", "a2"),
        ("end", "a2"),
        ("start", "a3"),
        ("end", "a3"),
    ]
    assert ("end", "b1") in events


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
        second = await features.effective_features_for("ana")
        assert second == {"diagrams": False}
        assert calls == 2

    asyncio.run(_run())


def test_entra_load_jwks_clears_jwt_cache_on_key_rotation(monkeypatch):
    import json as _json

    import httpx
    from edge_api.auth import alb, graph_groups, tokens
    from edge_api.auth import service as auth_service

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

    inst = auth_service.Auth()
    active_jwks = {"keys": [jwk1]}

    def _handler(_req):
        return httpx.Response(200, json=active_jwks)

    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def _mock_client(_timeout: float):
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler)) as c:
            yield c

    monkeypatch.setattr(alb, "_auth_http_client", _mock_client)
    monkeypatch.setattr(graph_groups, "_auth_http_client", _mock_client)
    monkeypatch.setattr(tokens, "_auth_http_client", _mock_client)

    async def _run():
        await inst._load_jwks(force=False)
        inst._jwt_cache["tokhash"] = (time.monotonic() + 300.0, object())
        inst._jwks_fetched_at = float("-inf")
        await inst._load_jwks(force=False)
        assert "tokhash" in inst._jwt_cache
        active_jwks["keys"] = [jwk2]
        inst._jwks_fetched_at = float("-inf")
        await inst._load_jwks(force=False)
        assert len(inst._jwt_cache) == 0

    asyncio.run(_run())
