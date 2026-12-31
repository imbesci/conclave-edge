from __future__ import annotations

import datetime
import json
import logging
import os
import sys
import traceback
from typing import Any

from opentelemetry import trace

from conclave_edge_obs.log_context import _LOG_CONTEXT
from conclave_edge_obs.scrubbing import safe_error_summary, scrub_text, scrub_value

_STD_LOG_RECORD_ATTRS: frozenset[str] = frozenset(
    {
        "args",
        "asctime",
        "created",
        "exc_info",
        "exc_text",
        "filename",
        "funcName",
        "levelname",
        "levelno",
        "lineno",
        "module",
        "msecs",
        "message",
        "msg",
        "name",
        "pathname",
        "process",
        "processName",
        "relativeCreated",
        "stack_info",
        "thread",
        "threadName",
        "taskName",
        "color_message",
    }
)


_SERVICE_NAME = "conclave-edge"


_FACTORY_INSTALLED = False


_PREV_RECORD_FACTORY = logging.getLogRecordFactory()


def _active_trace_fields() -> dict[str, str]:
    span = trace.get_current_span()
    if span is None:
        return {}
    sc = span.get_span_context()
    if not sc or not sc.is_valid:
        return {}
    tid = f"{sc.trace_id:032x}"
    return {
        "trace_id": tid,
        "span_id": f"{sc.span_id:016x}",
        "trace_flags": f"{int(sc.trace_flags):02x}",
        "xray_trace_id": f"1-{tid[:8]}-{tid[8:]}",
    }


def _build_record_dict(record: logging.LogRecord, default_service: str) -> dict[str, Any]:
    ts = (
        datetime.datetime.fromtimestamp(record.created, tz=datetime.UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3]
        + "Z"
    )
    ctx = getattr(record, "_conclave_ctx", None)
    if ctx is None:
        ctx = _LOG_CONTEXT.get() or {}
    trace_fields = getattr(record, "_conclave_trace", None)
    if trace_fields is None:
        trace_fields = _active_trace_fields()
    payload: dict[str, Any] = {
        "ts": ts,
        "level": record.levelname,
        "service": ctx.get("service") or default_service or _SERVICE_NAME,
        "logger": record.name,
    }
    ev = getattr(record, "event", None)
    if ev:
        payload["event"] = str(ev)
    payload["msg"] = scrub_text(record.getMessage())
    payload.update(trace_fields)
    for k, v in ctx.items():
        if k != "service" and k not in payload and v is not None:
            payload[k] = v
    for k, v in record.__dict__.items():
        if k in _STD_LOG_RECORD_ATTRS or k.startswith("_") or k == "event" or v is None:
            continue
        if k == "http" and isinstance(v, dict):
            payload["http"] = scrub_value(v)
        elif k == "fields" and isinstance(v, dict):
            for fk, fv in v.items():
                if fv is not None and fk not in payload:
                    payload[fk] = scrub_value(fv, str(fk))
        elif k not in payload:
            payload[k] = scrub_value(v, k)
    if record.exc_info and record.exc_info[0] is not None:
        et, ev_exc, etb = record.exc_info
        frames = "".join(traceback.format_tb(etb)) if etb is not None else ""
        payload["error"] = {
            "type": et.__name__,
            "message": safe_error_summary(ev_exc)[:500] if ev_exc is not None else et.__name__,
            **({"stack": scrub_text(frames[-4000:])} if frames else {}),
        }
    return payload


class ConclaveJsonFormatter(logging.Formatter):
    def __init__(self, service_name: str) -> None:
        super().__init__()
        self.service_name = service_name

    def format(self, record: logging.LogRecord) -> str:
        return json.dumps(
            _build_record_dict(record, self.service_name),
            ensure_ascii=False,
            separators=(",", ":"),
            default=str,
        )


def _install_record_factory() -> None:
    global _FACTORY_INSTALLED
    if _FACTORY_INSTALLED:
        return
    prev = _PREV_RECORD_FACTORY

    def _factory(*args: Any, **kwargs: Any) -> logging.LogRecord:
        record = prev(*args, **kwargs)
        existing_ctx = getattr(record, "_conclave_ctx", None) or {}
        mine = _LOG_CONTEXT.get() or {}
        record._conclave_ctx = {**existing_ctx, **mine}
        if not getattr(record, "_conclave_trace", None):
            record._conclave_trace = _active_trace_fields()
        return record

    logging.setLogRecordFactory(_factory)
    _FACTORY_INSTALLED = True


def configure_logging(service_name: str, *, level: str | None = None) -> None:
    global _SERVICE_NAME
    _SERVICE_NAME = service_name
    _install_record_factory()
    lvl_name = (level or os.environ.get("LOG_LEVEL") or "INFO").upper()
    lvl = getattr(logging, lvl_name, logging.INFO)
    root = logging.getLogger()
    root.setLevel(lvl)
    for h in [h for h in root.handlers if not h.__class__.__module__.startswith("_pytest")]:
        root.removeHandler(h)
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(ConclaveJsonFormatter(service_name))
    handler.setLevel(lvl)
    root.addHandler(handler)
    for uv_name in ("uvicorn", "uvicorn.error"):
        uv_log = logging.getLogger(uv_name)
        uv_log.handlers = []
        uv_log.propagate = True
        uv_log.setLevel(lvl)
    uv_access = logging.getLogger("uvicorn.access")
    uv_access.handlers = []
    uv_access.propagate = False
    uv_access.disabled = True
    for noisy in ("httpx", "httpx2", "httpcore", "urllib3.connectionpool"):
        logging.getLogger(noisy).setLevel(max(lvl, logging.WARNING))
