"""Who is calling.

Supports three edge authentication modes via ``CONCLAVE_EDGE_AUTH``:
- ``entra``: Microsoft Entra ID (OIDC / Bearer JWT or reverse-proxy forwarded token) with RS256/384/512
  JWKS verification, optional required site-entry ACG group check on every HTTP and WebSocket call,
  2-tier multi-replica group caching (L1 in-replica memory + L2 shared cache in core/Postgres with
  15m soft stale-while-revalidate fenced leases and a strict 20m hard fail-closed cutoff), single-flight
  coalescing, delegated (``/me/...``) and app-only (``/users/{oid}/...``) Microsoft Graph support,
  fail-closed barrier enforcement, and atomic synchronization into ``conclave-core``.
- ``alb``: AWS Application Load Balancer OIDC (ES256 ``x-amzn-oidc-data``).
- ``dev``: Local header (``x-conclave-user`` or ``?as=`` on WebSockets); refused unless
  ``CONCLAVE_EDGE_DEV_AUTH_OK=1`` is explicitly set.
"""

from __future__ import annotations

import asyncio
import http.cookiejar
import weakref
from contextlib import asynccontextmanager

import httpx

_ORIG_ASYNC_CLIENT = httpx.AsyncClient


_POOLED_AUTH_CLIENTS: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
    weakref.WeakKeyDictionary()
)


@asynccontextmanager
async def _auth_http_client(timeout: float):
    """Yield a shared pooled HTTP client for JWKS / Graph / ALB requests (respecting test monkeypatches)."""
    if httpx.AsyncClient is not _ORIG_ASYNC_CLIENT:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as c:
            yield c
        return
    loop = asyncio.get_running_loop()
    client = _POOLED_AUTH_CLIENTS.get(loop)
    if client is None or client.is_closed:
        no_cookies = http.cookiejar.CookieJar(policy=http.cookiejar.DefaultCookiePolicy(allowed_domains=[]))
        client = httpx.AsyncClient(
            timeout=10.0,
            follow_redirects=False,
            cookies=no_cookies,
            limits=httpx.Limits(max_connections=64, max_keepalive_connections=20, keepalive_expiry=30),
        )
        _POOLED_AUTH_CLIENTS[loop] = client
    yield client


async def close_auth_http_clients() -> None:
    loop = asyncio.get_running_loop()
    client = _POOLED_AUTH_CLIENTS.pop(loop, None)
    if client is not None and not client.is_closed:
        await client.aclose()
