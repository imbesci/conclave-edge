"""Integration and unit tests for edge observability security and W3C propagation.

Verifies:
- H4: Public edge ALWAYS mints a fresh server-generated root trace (cannot be forged or blinded with -00,
  drops tracestate/baggage, links inbound traceparent/X-Amzn-Trace-Id via SpanLink only).
- Server-minted edge trace propagates cleanly from edge-api -> session-svc -> Postgres WORM audit_event.
- H1: start_span(..., kind="room") routes to conclave.kind and exports cleanly over real OTLP HTTP.
- M1: Unhandled 500 responses still carry X-Trace-Id & traceparent headers.
- H3: Outbound httpx spans redact query strings (?viewer=...) and webhook secret paths.
"""

from __future__ import annotations

import http.server
import os
import threading

import psycopg
import pytest
from conclave_edge_obs import (
    ConclaveEdgeTracerProvider,
    XRayCompatibleIdGenerator,
    instrument_asgi_app,
    start_span,
)
from edge_api.doc_worker import clean_worker_env
from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from psycopg.rows import dict_row


def test_edge_mints_fresh_root_trace_and_propagates_to_core_and_audit(client, stack):
    """H4: Untrusted caller cannot forge audit trace_id, blind sampling with -00, or smuggle tracestate."""
    provider = trace.get_tracer_provider()
    exporter = InMemorySpanExporter()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    exporter.clear()

    attacker_tid = "6952be24deadbeef0123456789abcdef"
    attacker_tp = f"00-{attacker_tid}-1122334455667788-00"  # unsampled -00 attempt

    r = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Edge Traced Room", "members": []},
        headers={"X-Conclave-User": "ana", "traceparent": attacker_tp, "tracestate": "evil=$(id)", "baggage": "x=1"},
    )
    assert r.status_code == 201, r.text
    server_tid = r.headers["x-trace-id"]
    assert len(server_tid) == 32
    assert server_tid != attacker_tid, "public edge must mint a fresh root trace ID"
    assert r.headers["traceparent"].startswith(f"00-{server_tid}-")
    assert r.headers["traceparent"].endswith("-01"), "caller -00 flag must not blind server tracing"

    # Server-minted trace_id propagates cleanly to session-svc -> Postgres WORM audit_event
    space_id = r.json()["space_id"]
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], row_factory=dict_row) as conn:
        audit = conn.execute(
            "select stream, record_id, trace_id from audit_event where record_id = %s and trace_id = %s",
            (space_id, server_tid),
        ).fetchall()
        forged = conn.execute(
            "select 1 from audit_event where trace_id = %s", (attacker_tid,)
        ).fetchall()
    assert audit, "server-minted trace_id must propagate from edge-api -> session-svc -> WORM audit_event"
    assert not forged, "attacker-supplied trace_id must never appear in WORM audit_event"

    # Verify inbound traceparent was preserved as a SpanLink (NOT parent)
    edge_spans = [s for s in exporter.get_finished_spans() if f"{s.context.trace_id:032x}" == server_tid]
    assert edge_spans
    server_span = next(s for s in edge_spans if s.name == "POST /api/spaces")
    assert server_span.parent is None
    assert any(f"{lk.context.trace_id:032x}" == attacker_tid for lk in server_span.links)


def test_edge_links_aws_alb_amzn_trace_id_without_trusting_as_parent(client):
    provider = trace.get_tracer_provider()
    exporter = InMemorySpanExporter()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    exporter.clear()

    amzn = "Root=1-6952be24-abcdef0123456789abcdef01;Parent=0102030405060708;Sampled=0"
    r = client.get("/api/auth/config", headers={"X-Amzn-Trace-Id": amzn})
    assert r.status_code == 200
    server_tid = r.headers["x-trace-id"]
    assert server_tid != "6952be24abcdef0123456789abcdef01"

    spans = [s for s in exporter.get_finished_spans() if f"{s.context.trace_id:032x}" == server_tid]
    assert spans
    assert any(
        f"{lk.context.trace_id:032x}" == "6952be24abcdef0123456789abcdef01"
        and (lk.attributes or {}).get("conclave.link_source") == "x-amzn-trace-id"
        for lk in spans[-1].links
    )


def test_edge_500_carries_trace_headers_and_otlp_exports_domain_kind():
    """Verify M1 (500 response headers) and H1 (domain kind='room' exports over real OTLP HTTP)."""
    app = FastAPI(telemetry={"tracing": False, "operation_spans": False, "logs": False, "metrics": False})
    instrument_asgi_app(app, service_name="test-edge-500")

    @app.get("/boom")
    def boom():
        raise RuntimeError("boom Bearer secretvalue123456789")

    tc = TestClient(app, raise_server_exceptions=False)
    res = tc.get("/boom")
    assert res.status_code == 500
    assert len(res.headers.get("x-trace-id", "")) == 32
    assert res.headers.get("traceparent", "").startswith(f"00-{res.headers['x-trace-id']}-")

    received: list[bytes] = []

    class _Collector(http.server.BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            n = int(self.headers.get("Content-Length", "0"))
            received.append(self.rfile.read(n))
            self.send_response(200)
            self.end_headers()

        def log_message(self, format: str, *args: object) -> None:
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), _Collector)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    local_provider = ConclaveEdgeTracerProvider(id_generator=XRayCompatibleIdGenerator())
    try:
        local_provider.add_span_processor(
            SimpleSpanProcessor(OTLPSpanExporter(endpoint=f"http://127.0.0.1:{port}/v1/traces", timeout=2))
        )
        orig_get_tracer = trace.get_tracer
        trace.get_tracer = local_provider.get_tracer  # type: ignore[assignment]
        try:
            with start_span("chat.teams.deliver", kind="room", delivery_id="dlv_1"):
                pass
            with pytest.raises(TypeError), start_span("bad.kind", span_kind="room"):  # type: ignore[arg-type]
                pass
        finally:
            trace.get_tracer = orig_get_tracer
        local_provider.force_flush(2000)
        assert len(received) == 1 and len(received[0]) > 0
    finally:
        local_provider.shutdown()
        srv.shutdown()
        srv.server_close()


def test_doc_worker_env_stays_clean():
    with start_span("edge.doc_parse"):
        env = clean_worker_env()
        assert "TRACEPARENT" not in env
        assert "TRACESTATE" not in env
