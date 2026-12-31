from __future__ import annotations

import contextvars
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from opentelemetry import trace

from conclave_edge_obs.safe_keys import SAFE_DOMAIN_KEYS
from conclave_edge_obs.scrubbing import scrub_value

_LOG_CONTEXT: contextvars.ContextVar[dict[str, Any] | None] = contextvars.ContextVar(
    "conclave_edge_log_context", default=None
)


def bind_log_context(**fields: Any) -> dict[str, Any]:
    current = dict(_LOG_CONTEXT.get() or {})
    span = trace.get_current_span()
    recording = span is not None and span.is_recording()
    for k, v in fields.items():
        if v is None or k not in SAFE_DOMAIN_KEYS:
            continue
        clean = scrub_value(v, k)
        current[k] = clean
        if recording and k != "service":
            span.set_attribute(
                f"conclave.{k}", clean if isinstance(clean, (bool, int, float, str)) else str(clean)
            )
    _LOG_CONTEXT.set(current)
    return current


@contextmanager
def domain_context(**fields: Any) -> Iterator[dict[str, Any]]:
    prev = _LOG_CONTEXT.get()
    token = _LOG_CONTEXT.set(dict(prev or {}))
    try:
        yield bind_log_context(**fields)
    finally:
        _LOG_CONTEXT.reset(token)
