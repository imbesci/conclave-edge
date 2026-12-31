from __future__ import annotations

from tests.server.safety.helpers import ANA, _room


def test_artifact_content_supports_head_and_http_byte_ranges(client):
    sid = _room(client, name="Range streaming room")
    payload = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz" * 50
    up = client.post(
        f"/api/spaces/{sid}/files",
        headers=ANA,
        files={"file": ("range_test.txt", payload, "text/plain")},
    )
    assert up.status_code == 201, up.text
    art_id = up.json()["artifact_id"]

    head = client.head(f"/api/artifacts/{art_id}/content", headers=ANA)
    assert head.status_code == 200, head.text
    assert head.headers.get("accept-ranges") == "bytes"
    assert head.headers.get("content-length") == str(len(payload))
    assert head.content == b""

    r1 = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=10-25"})
    assert r1.status_code == 206, r1.text
    assert r1.headers.get("content-range") == f"bytes 10-25/{len(payload)}"
    assert r1.headers.get("accept-ranges") == "bytes"
    assert r1.headers.get("content-encoding") is None
    assert r1.content == payload[10:26]

    r2 = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=-16"})
    assert r2.status_code == 206
    assert r2.headers.get("content-range") == f"bytes {len(payload) - 16}-{len(payload) - 1}/{len(payload)}"
    assert r2.content == payload[-16:]

    r3 = client.get(
        f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": f"bytes={len(payload) + 10}-"}
    )
    assert r3.status_code == 416
    assert r3.headers.get("content-range") == f"bytes */{len(payload)}"

    r_rev = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": "bytes=5-2"})
    assert r_rev.status_code == 200 and r_rev.content == payload
    r_big = client.get(f"/api/artifacts/{art_id}/content", headers={**ANA, "Range": f"bytes=0-{'9' * 5000}"})
    assert r_big.status_code == 200 and r_big.content == payload
    r_if = client.get(
        f"/api/artifacts/{art_id}/content",
        headers={**ANA, "Range": "bytes=0-15", "If-Range": '"stale-etag"'},
    )
    assert r_if.status_code == 200 and r_if.content == payload

    dl_head = client.head(f"/api/artifacts/{art_id}", headers=ANA)
    assert dl_head.status_code == 200 and dl_head.headers.get("content-length") == str(len(payload))
    dl_get = client.get(f"/api/artifacts/{art_id}", headers={**ANA, "Accept-Encoding": "gzip"})
    assert dl_get.status_code == 200 and dl_get.headers.get("content-encoding") is None
    assert dl_get.headers.get("accept-ranges") == "bytes"
    assert dl_get.content == payload

    hz = client.head("/healthz")
    assert hz.status_code == 200 and "text/html" not in (hz.headers.get("content-type") or "")

    assert client.head(
        f"/api/artifacts/{art_id}/content", headers={"X-Conclave-User": "chloe"}
    ).status_code in (403, 404)
    assert client.get(
        f"/api/artifacts/{art_id}/content",
        headers={"X-Conclave-User": "chloe", "Range": "bytes=0-15"},
    ).status_code in (403, 404)


def test_gzip_middleware_compresses_json_and_skips_content_and_range(client):
    from edge_api.middleware.compression import accepts_encoding
    from edge_api.web_files import _static_cache_control

    _room(client, name="GZip safety room")
    for i in range(5):
        _room(client, name=f"Padding room {i} " + ("x" * 80))
    r = client.get("/api/spaces", headers={**ANA, "Accept-Encoding": "gzip"})
    assert r.status_code == 200
    assert r.headers.get("content-encoding") == "gzip"
    assert r.headers.get("accept-ranges") is None
    assert "accept-encoding" in (r.headers.get("vary") or "").lower()
    assert isinstance(r.json(), list)

    r_q0 = client.get("/api/spaces", headers={**ANA, "Accept-Encoding": "gzip;q=0"})
    assert r_q0.status_code == 200 and r_q0.headers.get("content-encoding") is None
    assert not accepts_encoding("br;q=0, gzip;q=0.000", "br")
    assert not accepts_encoding("br;q=0, gzip;q=0.000", "gzip")
    assert accepts_encoding("br;q=0.8, gzip;q=0.5", "br")

    assert "immutable" in _static_cache_control("assets/index-XOh3_2KO.js", None, build_id="a1b2c3d4e5f6")
    assert "immutable" in _static_cache_control(
        "assets/office-wasm/docx_wasm_bg.wasm", "a1b2c3d4e5f6", build_id="a1b2c3d4e5f6"
    )
    assert (
        _static_cache_control("assets/office-wasm/docx_wasm_bg.wasm", "deadbeef", build_id="a1b2c3d4e5f6")
        == "public, no-cache"
    )
    assert (
        _static_cache_control("assets/pdf/cmaps/78-RKSJ-H.bcmap", None, build_id="a1b2c3d4e5f6")
        == "public, no-cache"
    )
    assert (
        _static_cache_control(
            "assets/excalidraw/fonts/Assistant/Assistant-Regular.woff2", None, build_id="a1b2c3d4e5f6"
        )
        == "public, no-cache"
    )


def test_a_model_list_that_cannot_be_read_is_an_error_not_a_made_up_list(client, monkeypatch):
    from edge_api.clients.services import Upstream
    from edge_api.deps import svc

    async def away(method, path, **_kw):
        assert (method, path) == ("GET", "/v1/models")
        raise Upstream(503, "agents service is away")

    monkeypatch.setattr(svc, "agents_call", away)
    r = client.get("/api/models", headers={"X-Conclave-User": "ana"})
    assert r.status_code == 503 and "models" not in r.json()
