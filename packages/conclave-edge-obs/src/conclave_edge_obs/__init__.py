"""Unified W3C OpenTelemetry tracing, ASGI middleware, and structured JSON logging for Conclave edge services.

Security & observability guarantees at the public perimeter (``edge-api``, ``chat-adapter``):
- **Fresh server-minted root traces**: Never trusts untrusted caller ``traceparent``, ``tracestate``,
  ``baggage``, or WebSocket query parameters as parent context — attackers cannot blind tracing with
  ``-00`` flags, forge WORM audit ``trace_id``s, or smuggle payloads across downstream services.
- **Inbound correlation via SpanLink**: Valid AWS ALB ``X-Amzn-Trace-Id`` or client ``traceparent``
  headers are attached strictly as OTel ``SpanLink``s (never parent context) for cross-layer debugging.
- **Zero-content telemetry**: ``ConclaveEdgeTracerProvider`` sanitizes every finished span (stripping
  URL query strings/credentials/webhook paths, normalizing dynamic IDs, dropping raw SQL/exception
  messages & stacktraces, and enforcing type-only ERROR statuses) before export.
- **Outermost ASGI wrapping**: Wraps ``build_middleware_stack`` outside Starlette's ``ServerErrorMiddleware``
  so even unhandled 500 responses always carry ``X-Trace-Id`` and ``traceparent`` headers.
"""

from conclave_edge_obs.safe_keys import SAFE_DOMAIN_KEYS, SAFE_METRIC_KEYS
from conclave_edge_obs.providers import ConclaveEdgeTracerProvider, XRayCompatibleIdGenerator
from conclave_edge_obs.logging import ConclaveJsonFormatter, configure_logging
from conclave_edge_obs.middleware import ObservabilityMiddleware, instrument_asgi_app
from conclave_edge_obs.log_context import bind_log_context, domain_context
from conclave_edge_obs.trace_headers import (
    current_trace_headers,
    current_trace_id,
    extract_trace_context,
    inject_trace_headers,
    is_valid_traceparent,
    traceparent_for_span,
)
from conclave_edge_obs.paths import normalize_path, sanitize_url
from conclave_edge_obs.spans import record_scrubbed_exception, start_span, suppress_tracing
from conclave_edge_obs.scrubbing import safe_error_summary, scrub_text, scrub_value
from conclave_edge_obs.span_safety import sanitize_readable_span
from conclave_edge_obs.telemetry import setup_telemetry, shutdown_telemetry

__all__ = [
    "SAFE_DOMAIN_KEYS",
    "SAFE_METRIC_KEYS",
    "ConclaveEdgeTracerProvider",
    "ConclaveJsonFormatter",
    "ObservabilityMiddleware",
    "XRayCompatibleIdGenerator",
    "bind_log_context",
    "configure_logging",
    "current_trace_headers",
    "current_trace_id",
    "domain_context",
    "extract_trace_context",
    "inject_trace_headers",
    "instrument_asgi_app",
    "is_valid_traceparent",
    "normalize_path",
    "record_scrubbed_exception",
    "safe_error_summary",
    "sanitize_readable_span",
    "sanitize_url",
    "scrub_text",
    "scrub_value",
    "setup_telemetry",
    "shutdown_telemetry",
    "start_span",
    "suppress_tracing",
    "traceparent_for_span",
]
