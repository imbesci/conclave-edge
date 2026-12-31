from __future__ import annotations

import atexit
import logging
import os
import threading

from opentelemetry import propagate, trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.sampling import ALWAYS_ON, Sampler, TraceIdRatioBased

from conclave_edge_obs.library_spans import (
    _clear_httpx_inject_flag,
    _clear_httpx_inject_flag_async,
    _sanitize_httpx_span,
    _sanitize_httpx_span_async,
)
from conclave_edge_obs.logging import configure_logging
from conclave_edge_obs.providers import ConclaveEdgeTracerProvider, XRayCompatibleIdGenerator
from conclave_edge_obs.spans import _ConclaveEdgeTraceparentPropagator

_INIT_LOCK = threading.Lock()


_PROVIDER: TracerProvider | None = None


_OTLP_ATTACHED = False


_HTTPX_INSTRUMENTED = False


_BOTOCORE_INSTRUMENTED = False


_ATEXIT_REGISTERED = False


_log = logging.getLogger("conclave.edge.telemetry")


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
