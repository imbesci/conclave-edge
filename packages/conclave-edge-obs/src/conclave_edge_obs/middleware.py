from __future__ import annotations

import logging
import time
from collections.abc import Iterable
from typing import Any

from opentelemetry import context as otel_context
from opentelemetry import trace
from opentelemetry.context import _SUPPRESS_INSTRUMENTATION_KEY, Context
from opentelemetry.trace import SpanKind, StatusCode

from conclave_edge_obs.log_context import domain_context
from conclave_edge_obs.paths import normalize_path
from conclave_edge_obs.spans import record_scrubbed_exception
from conclave_edge_obs.trace_headers import _inbound_links, current_trace_id, traceparent_for_span

_http_log = logging.getLogger("conclave.http")
_DEFAULT_EXCLUDED_SPAN_PARTS = ("/healthz", "/readyz")
_DEFAULT_QUIET_LOG_PATHS = frozenset({"/healthz", "/readyz"})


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

    def _is_worth_logging(self, path: str, status: int | None, exc_raised: Exception | None) -> bool:
        return self.log_requests and (
            path not in self.quiet_log_paths
            or (status is not None and status >= 400)
            or exc_raised is not None
        )

    async def _handle_http(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in (scope.get("headers") or ())}
        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", "/"))
        norm_path = normalize_path(path)
        skip_span = any(p and (path == p or path.endswith(p)) for p in self.excluded_span_paths)
        t0 = time.perf_counter()
        if skip_span:
            await self._handle_quietly(scope, receive, send, method, path, norm_path, t0)
        else:
            await self._handle_in_span(scope, receive, send, headers, method, path, norm_path, t0)

    async def _handle_quietly(
        self,
        scope: dict[str, Any],
        receive: Any,
        send: Any,
        method: str,
        path: str,
        norm_path: str,
        t0: float,
    ) -> None:
        status_code: int | None = None
        exc_raised: Exception | None = None
        cancelled = False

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

    async def _handle_in_span(
        self,
        scope: dict[str, Any],
        receive: Any,
        send: Any,
        headers: dict[str, str],
        method: str,
        path: str,
        norm_path: str,
        t0: float,
    ) -> None:
        status_code: int | None = None
        exc_raised: Exception | None = None
        cancelled = False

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
                    if self._is_worth_logging(path, effective_status, exc_raised):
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
