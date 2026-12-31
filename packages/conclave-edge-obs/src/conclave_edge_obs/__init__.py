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

from __future__ import annotations

import atexit
import contextvars
import datetime
import json
import logging
import os
import re
import secrets
import sys
import threading
import time
import traceback
from collections.abc import Iterable, Iterator, Mapping, MutableMapping
from contextlib import contextmanager
from typing import Any
from urllib.parse import urlsplit

from opentelemetry import context as otel_context
from opentelemetry import propagate, trace
from opentelemetry.context import _SUPPRESS_INSTRUMENTATION_KEY, Context
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import Event, ReadableSpan, Span, SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.id_generator import IdGenerator
from opentelemetry.sdk.trace.sampling import ALWAYS_ON, Sampler, TraceIdRatioBased
from opentelemetry.trace import Link, SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

SAFE_DOMAIN_KEYS: frozenset[str] = frozenset(
    {
        "service",
        "caller_service",
        "principal_id",
        "task_id",
        "root_task_id",
        "space_id",
        "epoch",
        "session_id",
        "workflow_id",
        "approval_id",
        "delivery_id",
        "review_id",
        "artifact_id",
        "source_id",
        "event_id",
        "kind",
        "reason",
    }
)

SAFE_METRIC_KEYS: frozenset[str] = frozenset(
    {
        "tokens",
        "input_tokens",
        "output_tokens",
        "total_tokens",
        "prompt_tokens",
        "completion_tokens",
        "cache_read_tokens",
        "cache_write_tokens",
        "max_tokens",
        "token_budget",
        "token_count",
        "body_bytes",
        "message_count",
    }
)
_SAFE_METRIC_SUFFIXES = ("_tokens", "_count", "_bytes", "_budget", "_ms")

SENSITIVE_KEY_RE = re.compile(
    r"(authorization|cookie|api_key|apikey|secret|password|passwd|private_key|ciphertext|nonce|"
    r"signing_secret|broker_key|codec_key|access_token|refresh_token|id_token|auth_token|bearer|"
    r"token|prompt|completion|messages|arguments|body)",
    re.IGNORECASE,
)

_DSN_PASSWORD_RE = re.compile(r"([a-zA-Z][a-zA-Z0-9+.\-]*://[^:\s/@]*:)[^@\s/]+(@)")
_WEBHOOK_PATH_RE = re.compile(r"(/(?:webhookb2|webhooks|IncomingWebhook|hooks))/[^\s\"'?#]+", re.IGNORECASE)
_URL_QUERY_IN_TEXT_RE = re.compile(r"(https?://[^\s\"'<>)}\]?#]+)\?[^\s\"'<>)}\]#]+")
_PG_DETAIL_LINE_RE = re.compile(r"(?im)((?:^|\\n)\s*(?:DETAIL|CONTEXT):\s*)[^\n\\]*")
_PG_KEY_DETAIL_RE = re.compile(r"(?i)(Key\s*)\([^)]*\)=\([^)]*\)")
_PG_FAILING_ROW_RE = re.compile(r"(?i)(Failing row contains\s*)\([^)]*\)")
_PYDANTIC_INPUT_RE = re.compile(r"(input_value=).*?(?=,\s*input_type=|\])", re.DOTALL)
_QUERY_SECRET_RE = re.compile(
    r"((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|x-api-key|"
    r"sig|signature|password|passwd|secret|token)=)[^&\s\"']+",
    re.IGNORECASE,
)

SECRET_VALUE_RE = re.compile(
    r"(Bearer\s+[A-Za-z0-9._\-]{12,}|"
    r"eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}|"
    r"(?:AKIA|ASIA|AIDA|AROA)[0-9A-Z]{16}|"
    r"sk-or-v1-[A-Za-z0-9]{10,}|"
    r"sk-[A-Za-z0-9_\-]{20,}|"
    r"gh[pousr]_[A-Za-z0-9]{20,}|"
    r"xox[baprs]-[A-Za-z0-9\-]{10,}|"
    r"-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----)"
)

_UUID_SEG_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
_PREFIXED_ID_SEG_RE = re.compile(r"^[a-z]{1,6}_[A-Za-z0-9_\-]{6,}$")
_NUMERIC_SEG_RE = re.compile(r"^\d+$")
_HEX_OR_OPAQUE_ID_RE = re.compile(r"^[A-Fa-f0-9]{16,}$|^[A-Za-z0-9_\-]{24,}$")

_COLLECTION_SEGMENTS: frozenset[str] = frozenset(
    {
        "spaces",
        "tasks",
        "runs",
        "approvals",
        "questions",
        "artifacts",
        "messages",
        "principals",
        "workflows",
        "playbooks",
        "schedules",
        "diagrams",
        "grids",
        "monitors",
        "reviews",
        "scenarios",
        "files",
        "channels",
        "sources",
        "exports",
        "deliveries",
        "sessions",
        "sandboxes",
        "users",
        "notes",
        "launches",
        "connectors",
        "divisions",
        "items",
        "members",
        "documents",
        "packs",
        "checks",
        "entries",
        "groups",
        "ingest",
    }
)
_STATIC_SUBACTIONS: frozenset[str] = frozenset(
    {
        "search",
        "list",
        "create",
        "new",
        "activity",
        "claim",
        "sync",
        "export",
        "verify",
        "events",
        "config",
        "status",
        "healthz",
        "readyz",
        "live",
        "live-stream",
        "stream",
        "outbox",
        "inbox",
        "settings",
        "summary",
        "batch",
        "upload",
        "download",
        "preview",
        "all",
        "me",
        "mine",
        "default",
        "active",
        "open",
        "closed",
        "pending",
        "stats",
        "metrics",
        "catalog",
        "manifest",
        "models",
        "modes",
        "count",
        "templates",
        "template",
        "check-invite",
        "known",
        "page",
        "at-work",
        "check-tool-approval",
        "lost",
        "stopped",
        "read",
        "run",
        "from-source",
        "zip",
        "archive",
        "unarchive",
        "invite",
        "invites",
        "members",
        "permissions",
        "roles",
        "history",
        "drafts",
        "publish",
        "cancel",
        "steer",
        "decide",
        "decided",
        "answer",
        "answered",
        "trigger",
        "applied",
        "sections",
        "failed",
        "started",
        "done",
        "delivery",
        "evictions",
        "latest",
        "current",
        "schema",
        "my-connections",
    }
)

_AMZN_TRACE_RE = re.compile(
    r"Root=1-([0-9a-fA-F]{8})-([0-9a-fA-F]{24})(?:;Parent=([0-9a-fA-F]{16}))?(?:;Sampled=([01]))?"
)
_W3C_TRACEPARENT_RE = re.compile(r"^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$")

_URL_ATTR_KEYS = frozenset({"http.url", "url.full"})
_PATH_ATTR_KEYS = frozenset({"url.path", "http.target"})
_ALLOWED_GEN_AI_KEYS = frozenset({"gen_ai.tool.name"})
_DROP_SPAN_ATTR_KEYS = frozenset(
    {"url.query", "db.statement", "db.query.text", "http.request.body", "http.response.body"}
)
_DROP_EVENT_ATTR_KEYS = frozenset({"exception.message", "exception.stacktrace"})
_SAFE_STATUS_DESC_RE = re.compile(r"^(?:HTTP \d{3}|[A-Za-z_][A-Za-z0-9_.]*)$")
_EXC_TYPE_PREFIX_RE = re.compile(
    r"^([A-Za-z_][A-Za-z0-9_.]*Error|[A-Za-z_][A-Za-z0-9_.]*Exception|[A-Za-z_][A-Za-z0-9_.]*Violation|[A-Za-z_][A-Za-z0-9_.]*Failure)\s*:"
)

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

_LOG_CONTEXT: contextvars.ContextVar[dict[str, Any] | None] = contextvars.ContextVar(
    "conclave_edge_log_context", default=None
)
_SERVICE_NAME = "conclave-edge"
_FACTORY_INSTALLED = False
_PREV_RECORD_FACTORY = logging.getLogRecordFactory()
_INIT_LOCK = threading.Lock()
_PROVIDER: TracerProvider | None = None
_OTLP_ATTACHED = False
_HTTPX_INSTRUMENTED = False
_BOTOCORE_INSTRUMENTED = False
_ATEXIT_REGISTERED = False

_log = logging.getLogger("conclave.edge.telemetry")
_http_log = logging.getLogger("conclave.http")

_DEFAULT_EXCLUDED_SPAN_PARTS = ("/healthz", "/readyz")
_DEFAULT_QUIET_LOG_PATHS = frozenset({"/healthz", "/readyz"})


class XRayCompatibleIdGenerator(IdGenerator):
    """Generates 128-bit W3C trace IDs with a 32-bit Unix epoch prefix for AWS X-Ray compatibility."""

    def generate_span_id(self) -> int:
        span_id = secrets.randbits(64)
        while span_id == 0:
            span_id = secrets.randbits(64)
        return span_id

    def generate_trace_id(self) -> int:
        ts = int(time.time()) & 0xFFFFFFFF
        rand = secrets.randbits(96)
        while rand == 0:
            rand = secrets.randbits(96)
        return (ts << 96) | rand


def normalize_path(path: str) -> str:
    """Normalize dynamic IDs and redact webhook secret paths for low-cardinality span names & URLs."""
    if not path:
        return "/"
    clean = path.split("?", 1)[0].split("#", 1)[0]
    if _WEBHOOK_PATH_RE.search(clean):
        return _WEBHOOK_PATH_RE.sub(r"\1/[REDACTED]", clean)
    parts = clean.split("/")
    out: list[str] = []
    prev_seg = ""
    for seg in parts:
        if not seg:
            out.append(seg)
            continue
        is_id = (
            bool(_UUID_SEG_RE.match(seg))
            or bool(_PREFIXED_ID_SEG_RE.match(seg))
            or bool(_NUMERIC_SEG_RE.match(seg))
            or bool(_HEX_OR_OPAQUE_ID_RE.match(seg))
            or seg.startswith("p:")
            or (
                prev_seg in _COLLECTION_SEGMENTS
                and seg.lower() not in _STATIC_SUBACTIONS
                and not seg.startswith("{")
            )
        )
        out.append(":id" if is_id else seg)
        prev_seg = ":id" if is_id else seg.lower()
    return "/".join(out) or "/"


def sanitize_url(url: str) -> str:
    """Reduce a URL to ``scheme://host[:port]/normalized-path`` with query, fragment, creds & webhook secrets stripped."""
    if not url:
        return ""
    try:
        parsed = urlsplit(url)
    except ValueError:
        return "[INVALID_URL]"
    host = parsed.hostname or ""
    netloc = f"{host}:{parsed.port}" if parsed.port else host
    clean_path = normalize_path(parsed.path or "/")
    if parsed.scheme and netloc:
        return f"{parsed.scheme}://{netloc}{clean_path}"
    return clean_path


def _is_safe_key(key_hint: str) -> bool:
    lk = key_hint.lower()
    if lk in SAFE_DOMAIN_KEYS or lk in SAFE_METRIC_KEYS:
        return True
    tail = lk.rsplit(".", 1)[-1]
    if tail in SAFE_DOMAIN_KEYS or tail in SAFE_METRIC_KEYS:
        return True
    return tail.endswith(_SAFE_METRIC_SUFFIXES)


def scrub_text(text: str) -> str:
    if len(text) < 4:
        return text
    out = text
    has_scheme = "://" in out
    if has_scheme and "@" in out:
        out = _DSN_PASSWORD_RE.sub(r"\1[REDACTED]\2", out)
    if "/" in out:
        out = _WEBHOOK_PATH_RE.sub(r"\1/[REDACTED]", out)
    if has_scheme and "?" in out:
        out = _URL_QUERY_IN_TEXT_RE.sub(r"\1?[REDACTED]", out)
    if ":" in out:
        out = _PG_DETAIL_LINE_RE.sub(r"\1[REDACTED]", out)
    if "(" in out:
        if "=" in out:
            out = _PG_KEY_DETAIL_RE.sub(r"\1([REDACTED])=([REDACTED])", out)
        out = _PG_FAILING_ROW_RE.sub(r"\1([REDACTED])", out)
    if "=" in out:
        if "input_value=" in out:
            out = _PYDANTIC_INPUT_RE.sub(r"\1[REDACTED]", out)
        out = _QUERY_SECRET_RE.sub(r"\1[REDACTED]", out)
    if len(out) >= 15:
        out = SECRET_VALUE_RE.sub("[REDACTED]", out)
    return out


def safe_error_summary(exc: BaseException) -> str:
    sqlstate = getattr(exc, "sqlstate", None)
    diag = getattr(exc, "diag", None)
    if sqlstate is not None or diag is not None:
        primary = getattr(diag, "message_primary", None) if diag is not None else None
        parts = [f"sqlstate={sqlstate}"] if sqlstate else []
        if isinstance(primary, str) and primary:
            parts.append(scrub_text(primary))
        return " ".join(parts) or type(exc).__name__

    if type(exc).__name__ in (
        "ValidationError",
        "RequestValidationError",
        "ResponseValidationError",
    ) and callable(getattr(exc, "errors", None)):
        try:
            errs = exc.errors()
            locs = [".".join(str(p) for p in (e.get("loc") or ())) for e in errs[:5] if isinstance(e, dict)]
            loc_str = f" at {', '.join(loc for loc in locs if loc)}" if any(locs) else ""
            return f"{type(exc).__name__} ({len(errs)} error(s){loc_str})"
        except Exception:
            return type(exc).__name__

    try:
        resp = getattr(exc, "response", None)
    except RuntimeError:
        resp = None
    try:
        req = getattr(exc, "request", None)
    except RuntimeError:
        req = None
    if resp is not None and hasattr(resp, "status_code"):
        url_str = sanitize_url(str(getattr(req, "url", "") or "")) if req is not None else ""
        return f"HTTP {resp.status_code}" + (f" on {url_str}" if url_str else "")
    if req is not None and hasattr(req, "url"):
        return f"{type(exc).__name__} on {sanitize_url(str(req.url))}"
    return scrub_text(str(exc))


def scrub_value(value: Any, key_hint: str = "") -> Any:
    if key_hint and not _is_safe_key(key_hint) and SENSITIVE_KEY_RE.search(key_hint):
        return "[REDACTED]"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, dict):
        return {str(k): scrub_value(v, str(k)) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [scrub_value(v) for v in value]
    return scrub_text(str(value))


def _sanitize_status_description(desc: str) -> str:
    s = desc.strip()
    if not s:
        return ""
    if _SAFE_STATUS_DESC_RE.fullmatch(s):
        return s
    m = _EXC_TYPE_PREFIX_RE.match(s)
    if m:
        return m.group(1)
    return "Error"


def sanitize_readable_span(span: ReadableSpan) -> ReadableSpan:
    """Return a sanitized ``ReadableSpan`` safe for export to Tempo, X-Ray, or any OTel collector."""
    raw_attrs = span.attributes or {}
    clean_attrs: dict[str, Any] = {}
    for k, v in raw_attrs.items():
        if k in _DROP_SPAN_ATTR_KEYS or (k.startswith("gen_ai.") and k not in _ALLOWED_GEN_AI_KEYS):
            continue
        if k in _URL_ATTR_KEYS and isinstance(v, str):
            clean_attrs[k] = sanitize_url(v)
            continue
        if k in _PATH_ATTR_KEYS and isinstance(v, str):
            clean_attrs[k] = normalize_path(v)
            continue
        cleaned = scrub_value(v, k)
        if isinstance(cleaned, (bool, int, float, str)):
            clean_attrs[k] = cleaned
        elif isinstance(cleaned, (list, tuple)) and all(
            isinstance(x, (bool, int, float, str)) for x in cleaned
        ):
            clean_attrs[k] = tuple(cleaned)

    clean_events: list[Event] = []
    for ev in span.events or ():
        ev_attrs: dict[str, Any] = {}
        for ek, ev_val in (ev.attributes or {}).items():
            if ek in _DROP_EVENT_ATTR_KEYS or (ek.startswith("gen_ai.") and ek not in _ALLOWED_GEN_AI_KEYS):
                continue
            cleaned = scrub_value(ev_val, ek)
            if isinstance(cleaned, (bool, int, float, str)):
                ev_attrs[ek] = cleaned[:500] if isinstance(cleaned, str) else cleaned
        clean_events.append(Event(name=ev.name, attributes=ev_attrs, timestamp=ev.timestamp))

    status = span.status
    if status and status.status_code == StatusCode.ERROR:
        safe_desc = _sanitize_status_description(status.description or "")
        if safe_desc != status.description:
            status = Status(status_code=status.status_code, description=safe_desc)
    elif status and status.description:
        clean_desc = scrub_text(status.description)[:250]
        if clean_desc != status.description:
            status = Status(status_code=status.status_code, description=clean_desc)

    return ReadableSpan(
        name=scrub_text(span.name),
        context=span.context,
        parent=span.parent,
        resource=span.resource,
        attributes=clean_attrs,
        events=tuple(clean_events),
        links=span.links,
        kind=span.kind,
        status=status,
        start_time=span.start_time,
        end_time=span.end_time,
        instrumentation_scope=span.instrumentation_scope,
    )


class _SanitizingProcessorWrapper(SpanProcessor):
    def __init__(self, inner: SpanProcessor) -> None:
        self._inner = inner

    def on_start(self, span: Span, parent_context: Context | None = None) -> None:
        self._inner.on_start(span, parent_context)

    def on_end(self, span: ReadableSpan) -> None:
        self._inner.on_end(sanitize_readable_span(span))

    def shutdown(self) -> None:
        self._inner.shutdown()

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return self._inner.force_flush(timeout_millis)


class ConclaveEdgeTracerProvider(TracerProvider):
    """TracerProvider that guarantees every attached ``SpanProcessor`` receives sanitized spans."""

    def add_span_processor(self, span_processor: SpanProcessor) -> None:
        if not isinstance(span_processor, _SanitizingProcessorWrapper):
            span_processor = _SanitizingProcessorWrapper(span_processor)
        super().add_span_processor(span_processor)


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


@contextmanager
def suppress_tracing() -> Iterator[None]:
    """Suppress OpenTelemetry auto-instrumentation spans inside idle background poll loops."""
    token = otel_context.attach(otel_context.set_value(_SUPPRESS_INSTRUMENTATION_KEY, True))
    try:
        yield
    finally:
        otel_context.detach(token)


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


_SUPPRESS_NEXT_INJECT: contextvars.ContextVar[bool] = contextvars.ContextVar(
    "conclave_edge_suppress_next_traceparent_inject", default=False
)


def _is_internal_url(raw_url: str) -> bool:
    try:
        host = (urlsplit(raw_url).hostname or "").lower()
    except ValueError:
        return False
    if not host:
        return False
    if host in ("localhost", "127.0.0.1", "::1") or "." not in host:
        return True
    return host.endswith((".internal", ".local", ".svc", ".cluster.local"))


class _ConclaveEdgeTraceparentPropagator(TraceContextTextMapPropagator):
    def inject(self, carrier: Any, context: Context | None = None, setter: Any = None) -> None:
        if _SUPPRESS_NEXT_INJECT.get():
            _SUPPRESS_NEXT_INJECT.set(False)
            return
        if setter is None:
            super().inject(carrier, context=context)
        else:
            super().inject(carrier, context=context, setter=setter)


def record_scrubbed_exception(span: Span, exc: Exception) -> None:
    if not span.is_recording():
        return
    exc_type = type(exc).__name__
    attrs: dict[str, Any] = {"exception.type": exc_type}
    try:
        resp = getattr(exc, "response", None)
    except RuntimeError:
        resp = None
    if resp is not None and isinstance(getattr(resp, "status_code", None), int):
        attrs["http.response.status_code"] = resp.status_code
    span.add_event("exception", attrs)
    span.set_status(StatusCode.ERROR, exc_type)


@contextmanager
def start_span(
    name: str,
    *,
    span_kind: SpanKind = SpanKind.INTERNAL,
    attributes: Mapping[str, Any] | None = None,
    parent_carrier: Mapping[str, Any] | None = None,
    tracer_name: str = "conclave.edge",
    **domain_fields: Any,
) -> Iterator[Span]:
    if not isinstance(span_kind, SpanKind):
        raise TypeError(f"span_kind must be an opentelemetry.trace.SpanKind, got {type(span_kind).__name__}")
    tracer = trace.get_tracer(tracer_name)
    base_ctx = (
        extract_trace_context(parent_carrier) if parent_carrier is not None else otel_context.get_current()
    )
    ctx = otel_context.set_value(_SUPPRESS_INSTRUMENTATION_KEY, False, base_ctx)
    safe_attrs: dict[str, Any] = {}
    if attributes:
        for k, v in attributes.items():
            if v is not None:
                clean = scrub_value(v, k)
                if isinstance(clean, (bool, int, float, str)):
                    safe_attrs[k] = clean
    with (
        tracer.start_as_current_span(
            name,
            context=ctx,
            kind=span_kind,
            attributes=safe_attrs,
            record_exception=False,
            set_status_on_exception=False,
        ) as span,
        domain_context(**{k: v for k, v in domain_fields.items() if k in SAFE_DOMAIN_KEYS}),
    ):
        try:
            yield span
        except Exception as exc:
            record_scrubbed_exception(span, exc)
            raise


def _sanitize_httpx_span(span: Span, request: Any) -> None:
    try:
        raw_url = str(getattr(request, "url", "") or "")
        _SUPPRESS_NEXT_INJECT.set(bool(raw_url) and not _is_internal_url(raw_url))
        if span is None or not span.is_recording():
            return
        method = getattr(request, "method", "HTTP") or "HTTP"
        if isinstance(method, bytes):
            method = method.decode("latin-1", errors="replace")
        method = str(method).upper()
        if raw_url:
            clean = sanitize_url(raw_url)
            span.set_attribute("http.url", clean)
            span.set_attribute("url.full", clean)
            norm_path = normalize_path(urlsplit(raw_url).path or "/")
            span.update_name(f"{method} {norm_path}")
    except Exception as exc:
        _log.debug("httpx span sanitization skipped: %s", type(exc).__name__)


def _clear_httpx_inject_flag(_span: Span, _request: Any, _response: Any) -> None:
    _SUPPRESS_NEXT_INJECT.set(False)


async def _sanitize_httpx_span_async(span: Span, request: Any) -> None:
    _sanitize_httpx_span(span, request)


async def _clear_httpx_inject_flag_async(_span: Span, _request: Any, _response: Any) -> None:
    _SUPPRESS_NEXT_INJECT.set(False)


def _build_edge_sampler() -> Sampler:
    mode = os.environ.get("OTEL_TRACES_SAMPLER", "always_on").strip().lower()
    arg = os.environ.get("OTEL_TRACES_SAMPLER_ARG", "1.0").strip()
    try:
        ratio = max(0.0, min(1.0, float(arg)))
    except ValueError:
        ratio = 1.0
    if mode in ("traceidratio", "parentbased_traceidratio"):
        return TraceIdRatioBased(ratio)
    return ALWAYS_ON


def shutdown_telemetry(timeout_millis: int = 1500) -> None:
    provider = _PROVIDER
    if provider is not None:
        try:
            provider.force_flush(timeout_millis=timeout_millis)
        except Exception as exc:
            _log.debug("telemetry flush skipped: %s", type(exc).__name__)
        try:
            provider.shutdown()
        except Exception as exc:
            _log.debug("telemetry shutdown skipped: %s", type(exc).__name__)


def setup_telemetry(
    default_service_name: str,
    *,
    instrument_httpx: bool = True,
    instrument_botocore: bool = True,
    setup_logging: bool = True,
    log_level: str | None = None,
) -> TracerProvider:
    global _PROVIDER, _OTLP_ATTACHED, _HTTPX_INSTRUMENTED, _BOTOCORE_INSTRUMENTED, _ATEXIT_REGISTERED
    service_name = os.environ.get("OTEL_SERVICE_NAME") or default_service_name
    with _INIT_LOCK:
        propagate.set_global_textmap(_ConclaveEdgeTraceparentPropagator())
        existing = trace.get_tracer_provider()
        if isinstance(existing, TracerProvider):
            provider = existing
            _PROVIDER = provider
        else:
            resource = Resource.create(
                {
                    "service.name": service_name,
                    "service.namespace": os.environ.get("OTEL_SERVICE_NAMESPACE", "conclave"),
                }
            )
            provider = ConclaveEdgeTracerProvider(
                resource=resource,
                sampler=_build_edge_sampler(),
                id_generator=XRayCompatibleIdGenerator(),
            )
            trace.set_tracer_provider(provider)
            _PROVIDER = provider
        if os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT") and not _OTLP_ATTACHED:
            provider.add_span_processor(
                BatchSpanProcessor(
                    OTLPSpanExporter(timeout=1),
                    schedule_delay_millis=1000,
                    export_timeout_millis=1500,
                )
            )
            _OTLP_ATTACHED = True
        if not _ATEXIT_REGISTERED:
            atexit.register(shutdown_telemetry)
            _ATEXIT_REGISTERED = True
        if instrument_httpx and not _HTTPX_INSTRUMENTED:
            try:
                from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor

                inst = HTTPXClientInstrumentor()
                if not inst.is_instrumented_by_opentelemetry:
                    inst.instrument(
                        request_hook=_sanitize_httpx_span,
                        response_hook=_clear_httpx_inject_flag,
                        async_request_hook=_sanitize_httpx_span_async,
                        async_response_hook=_clear_httpx_inject_flag_async,
                    )
                _HTTPX_INSTRUMENTED = True
            except ModuleNotFoundError:
                _log.debug("httpx instrumentation unavailable (module not installed)")
            except Exception as exc:
                _log.warning("httpx instrumentation failed: %s: %s", type(exc).__name__, exc)
        if instrument_botocore and not _BOTOCORE_INSTRUMENTED:
            try:
                from opentelemetry.instrumentation.botocore import BotocoreInstrumentor

                inst = BotocoreInstrumentor()
                if not inst.is_instrumented_by_opentelemetry:
                    inst.instrument()
                _BOTOCORE_INSTRUMENTED = True
            except ModuleNotFoundError:
                _log.debug("botocore instrumentation unavailable (module not installed)")
            except Exception as exc:
                _log.warning("botocore instrumentation failed: %s: %s", type(exc).__name__, exc)
    if setup_logging:
        configure_logging(service_name, level=log_level)
    return provider


def _inject_response_trace_headers(
    headers: list[tuple[bytes, bytes]], trace_id: str | None, traceparent: str | None
) -> list[tuple[bytes, bytes]]:
    if not trace_id and not traceparent:
        return headers
    existing_lower = {k.lower() for k, _ in headers}
    updated = list(headers)
    if trace_id and b"x-trace-id" not in existing_lower:
        updated.append((b"x-trace-id", trace_id.encode("ascii")))
    if traceparent and b"traceparent" not in existing_lower:
        updated.append((b"traceparent", traceparent.encode("ascii")))
    for idx, (k, v) in enumerate(updated):
        if k.lower() == b"access-control-expose-headers":
            parts = [p.strip() for p in v.decode("latin-1").split(",") if p.strip()]
            lower_parts = {p.lower() for p in parts}
            for needed in ("X-Trace-Id", "traceparent"):
                if needed.lower() not in lower_parts:
                    parts.append(needed)
            updated[idx] = (k, ", ".join(parts).encode("latin-1"))
            break
    return updated


def _peer_ip(scope: dict[str, Any]) -> str | None:
    client = scope.get("client")
    if isinstance(client, (tuple, list)) and client:
        return str(client[0])
    return None


class ObservabilityMiddleware:
    """Public-edge ASGI observability middleware that always mints fresh root traces (linking inbound headers)."""

    def __init__(
        self,
        app: Any,
        *,
        service_name: str,
        excluded_span_paths: Iterable[str] = _DEFAULT_EXCLUDED_SPAN_PARTS,
        quiet_log_paths: Iterable[str] = _DEFAULT_QUIET_LOG_PATHS,
        log_requests: bool = True,
    ) -> None:
        self.app = app
        self.service_name = service_name
        self.excluded_span_paths = tuple(excluded_span_paths)
        self.quiet_log_paths = frozenset(quiet_log_paths)
        self.log_requests = log_requests
        self._tracer = trace.get_tracer("conclave.edge.asgi")

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        stype = scope.get("type")
        if stype == "http":
            await self._handle_http(scope, receive, send)
        elif stype == "websocket":
            await self._handle_ws(scope, receive, send)
        else:
            await self.app(scope, receive, send)

    async def _handle_ws(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in (scope.get("headers") or ())}
        links = _inbound_links(headers)
        norm_path = normalize_path(str(scope.get("path", "/")))
        t0 = time.perf_counter()

        with (
            self._tracer.start_as_current_span(
                "WS <connect>",
                context=Context(),
                kind=SpanKind.SERVER,
                attributes={"conclave.service": self.service_name},
                links=links,
                record_exception=False,
                set_status_on_exception=False,
            ),
            domain_context(service=self.service_name),
        ):
            if self.log_requests:
                _http_log.info(
                    f"WS {norm_path}",
                    extra={
                        "event": "ws.connect",
                        "http": {"method": "WS", "path": norm_path, "peer_ip": _peer_ip(scope)},
                    },
                )

        clean_token = otel_context.attach(Context())
        try:
            with domain_context(service=self.service_name):
                await self.app(scope, receive, send)
        finally:
            if self.log_requests:
                dur = round((time.perf_counter() - t0) * 1000.0, 2)
                _http_log.info(
                    f"WS {norm_path} closed ({dur}ms)",
                    extra={
                        "event": "ws.disconnect",
                        "http": {"method": "WS", "path": norm_path, "duration_ms": dur},
                    },
                )
            otel_context.detach(clean_token)

    async def _handle_http(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in (scope.get("headers") or ())}
        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", "/"))
        norm_path = normalize_path(path)
        skip_span = any(p and (path == p or path.endswith(p)) for p in self.excluded_span_paths)
        t0 = time.perf_counter()
        status_code: int | None = None
        exc_raised: Exception | None = None
        cancelled = False

        if skip_span:
            clean_token = otel_context.attach(
                otel_context.set_value(_SUPPRESS_INSTRUMENTATION_KEY, True, Context())
            )

            async def _send_pass(msg: dict[str, Any]) -> None:
                nonlocal status_code
                if msg.get("type") == "http.response.start":
                    status_code = int(msg.get("status", 200))
                await send(msg)

            try:
                with domain_context(service=self.service_name):
                    await self.app(scope, receive, _send_pass)
            except Exception as exc:
                exc_raised = exc
                raise
            except BaseException:
                cancelled = True
                raise
            finally:
                dur = round((time.perf_counter() - t0) * 1000.0, 2)
                effective_status = (
                    status_code if status_code is not None else (500 if exc_raised is not None else None)
                )
                if self.log_requests and (
                    path not in self.quiet_log_paths
                    or (effective_status is not None and effective_status >= 400)
                    or exc_raised is not None
                ):
                    self._emit_log(
                        scope, method, norm_path, effective_status, dur, exc_raised, cancelled=cancelled
                    )
                otel_context.detach(clean_token)
            return

        links = _inbound_links(headers)
        with self._tracer.start_as_current_span(
            method,
            context=Context(),
            kind=SpanKind.SERVER,
            attributes={"http.request.method": method, "conclave.service": self.service_name},
            links=links,
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            tid = current_trace_id()
            tp = traceparent_for_span(span)

            async def _send_wrap(msg: dict[str, Any]) -> None:
                nonlocal status_code
                if msg.get("type") == "http.response.start":
                    status_code = int(msg.get("status", 200))
                    msg = {
                        **msg,
                        "headers": _inject_response_trace_headers(list(msg.get("headers") or ()), tid, tp),
                    }
                await send(msg)

            with domain_context(service=self.service_name):
                try:
                    await self.app(scope, receive, _send_wrap)
                except Exception as exc:
                    exc_raised = exc
                    record_scrubbed_exception(span, exc)
                    raise
                except BaseException:
                    cancelled = True
                    span.set_attribute("conclave.cancelled", True)
                    raise
                finally:
                    route_obj = scope.get("route")
                    route = getattr(route_obj, "path", None) if route_obj else None
                    if isinstance(route, str) and route:
                        span.set_attribute("http.route", route)
                        span.set_attribute("url.path", route)
                        span.update_name(f"{method} {route}")
                    else:
                        span.update_name(f"{method} <unrouted>")
                    effective_status = (
                        status_code if status_code is not None else (500 if exc_raised is not None else None)
                    )
                    if effective_status is not None:
                        span.set_attribute("http.response.status_code", effective_status)
                        if effective_status >= 500 and exc_raised is None and not cancelled:
                            span.set_status(StatusCode.ERROR, f"HTTP {effective_status}")
                    dur = round((time.perf_counter() - t0) * 1000.0, 2)
                    if self.log_requests and (
                        path not in self.quiet_log_paths
                        or (effective_status is not None and effective_status >= 400)
                        or exc_raised is not None
                    ):
                        self._emit_log(
                            scope,
                            method,
                            norm_path,
                            effective_status,
                            dur,
                            exc_raised,
                            route=route,
                            cancelled=cancelled,
                        )

    def _emit_log(
        self,
        scope: dict[str, Any],
        method: str,
        path: str,
        status_code: int | None,
        dur_ms: float,
        exc_raised: Exception | None,
        *,
        route: str | None = None,
        cancelled: bool = False,
    ) -> None:
        logged_path = route or "<unrouted>"
        if cancelled:
            http_info: dict[str, Any] = {
                "method": method,
                "path": logged_path,
                "cancelled": True,
                "duration_ms": dur_ms,
            }
            if status_code is not None:
                http_info["status"] = status_code
            if route:
                http_info["route"] = route
            ip = _peer_ip(scope)
            if ip:
                http_info["peer_ip"] = ip
            _http_log.log(
                logging.INFO,
                f"{method} {logged_path} cancelled ({dur_ms}ms)",
                extra={"event": "http.request.cancelled", "http": http_info},
            )
            return

        code = status_code if status_code is not None else 500
        lvl = (
            logging.ERROR
            if (exc_raised or code >= 500)
            else (logging.WARNING if code >= 400 or dur_ms >= 2000.0 else logging.INFO)
        )
        http_info = {"method": method, "path": logged_path, "status": code, "duration_ms": dur_ms}
        if route:
            http_info["route"] = route
        ip = _peer_ip(scope)
        if ip:
            http_info["peer_ip"] = ip
        _http_log.log(
            lvl,
            f"{method} {logged_path} -> {code} ({dur_ms}ms)",
            exc_info=(type(exc_raised), exc_raised, exc_raised.__traceback__) if exc_raised else None,
            extra={"event": "http.request", "http": http_info},
        )


def instrument_asgi_app(app: Any, *, service_name: str, log_requests: bool = True) -> Any:
    """Attach ``ObservabilityMiddleware`` outermost on a FastAPI or Starlette ASGI app."""
    if getattr(app, "_conclave_obs_wrapped", False):
        return app
    native_cfg = getattr(app, "_telemetry", None)
    if isinstance(native_cfg, dict):
        native_cfg["tracing"] = False
        native_cfg["operation_spans"] = False
        native_cfg["logs"] = False
        native_cfg["metrics"] = False
    if hasattr(app, "build_middleware_stack"):
        orig_build = app.build_middleware_stack

        def _wrapped_build() -> Any:
            return ObservabilityMiddleware(orig_build(), service_name=service_name, log_requests=log_requests)

        app.build_middleware_stack = _wrapped_build
        app.middleware_stack = None
        app._conclave_obs_wrapped = True
        return app
    return ObservabilityMiddleware(app, service_name=service_name, log_requests=log_requests)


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
