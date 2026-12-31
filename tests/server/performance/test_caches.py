from __future__ import annotations

import asyncio
import io
import time

import docx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa


def _make_docx_bytes(text: str = "Covenant leverage cap is 4.5x.") -> bytes:
    doc = docx.Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_reviews_lru_cache_hits_after_auth_and_still_blocks_unauthorized(client, monkeypatch):
    from edge_api.routes.reviews import applying, comments, parse_cache, tracked_changes

    parse_cache.clear_review_parse_cache()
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
    real_blocks = comments.review_list_blocks_isolated

    async def _counted_blocks(*a, **kw):
        nonlocal block_calls
        block_calls += 1
        return await real_blocks(*a, **kw)

    tc_calls = 0
    real_tc = tracked_changes.docx_read_changes_isolated

    async def _counted_tc(*a, **kw):
        nonlocal tc_calls
        tc_calls += 1
        return await real_tc(*a, **kw)

    monkeypatch.setattr(applying, "review_list_blocks_isolated", _counted_blocks)
    monkeypatch.setattr(comments, "review_list_blocks_isolated", _counted_blocks)
    monkeypatch.setattr(tracked_changes, "docx_read_changes_isolated", _counted_tc)

    r1 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=ana)
    assert r1.status_code == 200 and block_calls == 1
    r2 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=ana)
    assert r2.status_code == 200 and r2.json() == r1.json() and block_calls == 1

    t1 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=ana)
    assert t1.status_code == 200 and tc_calls == 1
    t2 = client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=ana)
    assert t2.status_code == 200 and t2.json() == t1.json() and tc_calls == 1

    assert client.get(f"/api/spaces/{sid}/artifacts/{aid}/blocks", headers=chloe).status_code == 404
    assert client.get(f"/api/spaces/{sid}/artifacts/{aid}/tracked-changes", headers=chloe).status_code == 404


def test_entra_jwt_cache_hits_eviction_and_l1_skips_group_remapping(monkeypatch):
    from edge_api.auth import service as auth_service
    from edge_api.auth import settings as auth_settings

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

    inst = auth_service.Auth()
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
    real_decode = auth_settings.jwt.decode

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

    monkeypatch.setattr(auth_settings.jwt, "decode", _counted_decode)
    monkeypatch.setattr(inst, "_map_and_validate_groups", _counted_map)

    async def _run():
        hdrs = {"authorization": f"Bearer {token}"}
        p1, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p1 == "ana"
        assert decode_calls == 1
        assert map_calls == 1

        p2, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p2 == "ana"
        assert decode_calls == 1
        assert map_calls == 1
        assert inst.stats()["jwt_cache_hits"] == 1
        assert inst.stats()["l1_hits"] == 1

        inst.evict_oid(external_oid="oid-ana-1")
        p3, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p3 == "ana"
        assert decode_calls == 2
        assert map_calls == 2

        inst.evict_all()
        p4, _, _ = await inst.authenticate(hdrs, {}, _fake_core)
        assert p4 == "ana"
        assert decode_calls == 3
        assert map_calls == 3

    asyncio.run(_run())


def test_edge_obs_scrub_text_matches_unguarded_regex_parity():
    from conclave_edge_obs import safe_keys, scrubbing

    def _unguarded_scrub(text: str) -> str:
        out = safe_keys._DSN_PASSWORD_RE.sub(r"\1[REDACTED]\2", text)
        out = safe_keys._WEBHOOK_PATH_RE.sub(r"\1/[REDACTED]", out)
        out = safe_keys._URL_QUERY_IN_TEXT_RE.sub(r"\1?[REDACTED]", out)
        out = safe_keys._PG_DETAIL_LINE_RE.sub(r"\1[REDACTED]", out)
        out = safe_keys._PG_KEY_DETAIL_RE.sub(r"\1([REDACTED])=([REDACTED])", out)
        out = safe_keys._PG_FAILING_ROW_RE.sub(r"\1([REDACTED])", out)
        out = safe_keys._PYDANTIC_INPUT_RE.sub(r"\1[REDACTED]", out)
        out = safe_keys._QUERY_SECRET_RE.sub(r"\1[REDACTED]", out)
        out = safe_keys.SECRET_VALUE_RE.sub("[REDACTED]", out)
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
        actual = scrubbing.scrub_text(sample)
        assert actual == expected, f"parity mismatch for {sample!r}: {actual!r} != {expected!r}"
        if sample and sample not in ("", "ok", "123", "GET /api/spaces/sp_1"):
            assert "[REDACTED]" in actual, f"expected redaction for {sample!r}, got {actual!r}"
