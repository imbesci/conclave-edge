from __future__ import annotations

import re
import secrets
from collections.abc import Mapping, MutableMapping
from typing import Any

from opentelemetry import propagate, trace
from opentelemetry.context import Context
from opentelemetry.sdk.trace import Span
from opentelemetry.trace import Link

_AMZN_TRACE_RE = re.compile(
    r"Root=1-([0-9a-fA-F]{8})-([0-9a-fA-F]{24})(?:;Parent=([0-9a-fA-F]{16}))?(?:;Sampled=([01]))?"
)


_W3C_TRACEPARENT_RE = re.compile(r"^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$")


def is_valid_traceparent(value: str | None) -> bool:
    if not value:
        return False
    m = _W3C_TRACEPARENT_RE.match(value.strip().lower())
    if not m:
        return False
    return m.group(1) != "0" * 32 and m.group(2) != "0" * 16


def _normalize_carrier(carrier: Mapping[str, Any] | None) -> tuple[dict[str, str], str | None]:
    """Extract only validated ``traceparent`` (or ALB ``X-Amzn-Trace-Id`` fallback); drops tracestate/baggage."""
    if not carrier:
        return {}, None
    out: dict[str, str] = {}
    source: str | None = None
    for k, v in carrier.items():
        if v is None:
            continue
        lk = str(k).lower()
        if lk in ("traceparent", "x-amzn-trace-id"):
            val = str(v).strip()
            if val:
                out[lk] = val
    if "traceparent" in out:
        if is_valid_traceparent(out["traceparent"]):
            source = "traceparent"
        else:
            out.pop("traceparent", None)
    if "traceparent" not in out and "x-amzn-trace-id" in out:
        m = _AMZN_TRACE_RE.search(out["x-amzn-trace-id"])
        if m:
            tid = (m.group(1) + m.group(2)).lower()
            pid = (m.group(3) or f"{secrets.randbits(64):016x}").lower()
            if pid == "0" * 16:
                pid = f"{secrets.randbits(64):016x}"
            flags = "01" if (m.group(4) or "1") == "1" else "00"
            if tid != "0" * 32:
                out["traceparent"] = f"00-{tid}-{pid}-{flags}"
                source = "x-amzn-trace-id"
    out.pop("x-amzn-trace-id", None)
    return out, source


def _inbound_links(headers: Mapping[str, Any]) -> list[Link]:
    """Convert any valid untrusted inbound trace header into a non-parent OTel SpanLink."""
    norm, source = _normalize_carrier(headers)
    if not norm:
        return []
    remote_ctx = propagate.extract(norm, context=Context())
    remote_sc = trace.get_current_span(remote_ctx).get_span_context()
    if remote_sc and remote_sc.is_valid:
        return [Link(remote_sc, attributes={"conclave.link_source": source or "inbound"})]
    return []


def current_trace_id() -> str | None:
    span = trace.get_current_span()
    sc = span.get_span_context() if span else None
    return f"{sc.trace_id:032x}" if sc and sc.is_valid else None


def traceparent_for_span(span: Span | None) -> str | None:
    sc = span.get_span_context() if span else None
    return (
        f"00-{sc.trace_id:032x}-{sc.span_id:016x}-{int(sc.trace_flags):02x}" if sc and sc.is_valid else None
    )


def current_trace_headers() -> dict[str, str]:
    carrier: dict[str, str] = {}
    propagate.inject(carrier)
    tp = carrier.get("traceparent")
    return {"traceparent": tp} if tp else {}


def inject_trace_headers(headers: MutableMapping[str, str] | None = None) -> dict[str, str]:
    out = dict(headers) if headers else {}
    existing_lower = {k.lower() for k in out}
    tp = current_trace_headers().get("traceparent")
    if tp and "traceparent" not in existing_lower:
        out["traceparent"] = tp
    return out


def extract_trace_context(carrier: Mapping[str, Any] | None) -> Context:
    """Extract validated W3C ``traceparent`` for trusted internal async handoffs (e.g., core chat outbox)."""
    norm, _ = _normalize_carrier(carrier)
    return propagate.extract(norm, context=Context()) if norm else Context()
