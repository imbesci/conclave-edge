"""Calls from the edge to core, the agents API and artifact storage, as the edge's own service identity."""

from __future__ import annotations

import functools
import os
import ssl
import time
from pathlib import Path
from typing import Any

import httpx
from conclave_edge_obs import inject_trace_headers

_TOKEN_CACHE: tuple[str, float, int, int, str] | None = None


_TOKEN_CACHE_TTL = 5.0


_S3_CLIENT_CACHE: tuple[Any, Any] | None = None


def _read_k8s_token(path_str: str) -> str:
    global _TOKEN_CACHE
    now = time.monotonic()
    cached = _TOKEN_CACHE
    if cached is not None and cached[0] == path_str and (now - cached[1]) < _TOKEN_CACHE_TTL:
        return cached[4]
    st = os.stat(path_str)
    if (
        cached is not None
        and cached[0] == path_str
        and cached[2] == st.st_mtime_ns
        and cached[3] == st.st_size
    ):
        _TOKEN_CACHE = (path_str, now, st.st_mtime_ns, st.st_size, cached[4])
        return cached[4]
    token = Path(path_str).read_text(encoding="utf-8").strip()
    _TOKEN_CACHE = (path_str, now, st.st_mtime_ns, st.st_size, token)
    return token


def _s3_client() -> Any:
    """Return a cached singleton S3 client with an expanded connection pool (respecting test monkeypatches)."""
    global _S3_CLIENT_CACHE
    import boto3
    from botocore.config import Config

    factory = boto3.client
    cached = _S3_CLIENT_CACHE
    if cached is not None and cached[0] is factory:
        return cached[1]
    client = factory("s3", config=Config(max_pool_connections=64))
    _S3_CLIENT_CACHE = (factory, client)
    return client


def _service_headers() -> dict[str, str]:
    if os.environ.get("CONCLAVE_SERVICE_AUTH", "static") == "k8s":
        token = _read_k8s_token(os.environ.get("CONCLAVE_PROJECTED_TOKEN", "/var/run/secrets/conclave/token"))
    else:
        token = os.environ.get("CONCLAVE_SERVICE_TOKEN", "dev-service-token")
    return inject_trace_headers({"Authorization": f"Bearer {token}", "X-Conclave-Service": "edge"})


@functools.cache
def _tls() -> ssl.SSLContext:
    """One for all streams. There are two for every open page, and each would load the certificates again."""
    return httpx.create_ssl_context()
