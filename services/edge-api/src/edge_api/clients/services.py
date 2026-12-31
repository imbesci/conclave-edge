from __future__ import annotations

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import unquote

import httpx

from edge_api.clients.connections import _service_headers, _tls


class Upstream(Exception):
    def __init__(self, status: int, detail: Any) -> None:
        super().__init__(f"{status}: {detail}")
        self.status = status
        self.detail = detail


def _check_path(path: str) -> None:
    """Fail closed when an id put into ``path`` would make the request reach another endpoint."""
    if any(c in path for c in "?#\\") or any(unquote(part) in (".", "..") for part in path.split("/")):
        raise Upstream(404, "not found")


def _sse_max_connections() -> int | None:
    raw = os.environ.get("CONCLAVE_SSE_MAX_CONNECTIONS", "").strip()
    if not raw:
        return None
    try:
        val = int(raw)
    except ValueError:
        return None
    return val if val > 0 else None


class _NonClosingFileProxy:
    """Wrap an upload spool so ``s3transfer.upload_fileobj`` cannot close it on <8 MB non-multipart uploads."""

    def __init__(self, wrapped: Any) -> None:
        self._wrapped = wrapped

    def read(self, size: int = -1) -> bytes:
        return self._wrapped.read(size)

    def seek(self, offset: int, whence: int = 0) -> int:
        return self._wrapped.seek(offset, whence)

    def tell(self) -> int:
        return self._wrapped.tell()

    def close(self) -> None:
        return None

    def __getattr__(self, name: str) -> Any:
        return getattr(self._wrapped, name)


class Services:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.session = os.environ.get("CONCLAVE_SESSION_URL", "http://localhost:8101").rstrip("/")
        self.policy = os.environ.get("CONCLAVE_POLICY_URL", "http://localhost:8102").rstrip("/")
        self.agents = os.environ.get("CONCLAVE_AGENTS_URL", "http://localhost:8401").rstrip("/")
        self.transport = transport
        self._shared: tuple[asyncio.AbstractEventLoop, httpx.AsyncClient] | None = None
        self._shared_sse: tuple[asyncio.AbstractEventLoop, httpx.AsyncClient] | None = None

    @asynccontextmanager
    async def connected(self) -> AsyncIterator[None]:
        """Keep connections open between calls while the app runs, instead of a new one for every call."""
        limits = httpx.Limits(max_connections=200, max_keepalive_connections=50, keepalive_expiry=4.0)
        sse_limits = httpx.Limits(
            max_connections=_sse_max_connections(),
            max_keepalive_connections=100,
            keepalive_expiry=4.0,
        )
        sse_timeout = httpx.Timeout(connect=10.0, read=60.0, write=10.0, pool=10.0)
        async with (
            httpx.AsyncClient(timeout=30, limits=limits, transport=self.transport) as c,
            httpx.AsyncClient(
                timeout=sse_timeout, limits=sse_limits, transport=self.transport, verify=_tls()
            ) as sse_c,
        ):
            loop = asyncio.get_running_loop()
            mine = self._shared = (loop, c)
            mine_sse = self._shared_sse = (loop, sse_c)
            try:
                yield
            finally:
                if self._shared is mine:
                    self._shared = None
                if self._shared_sse is mine_sse:
                    self._shared_sse = None

    async def call(self, method: str, base: str, path: str, **kw: Any) -> Any:
        _check_path(path)
        extra_headers = kw.pop("headers", None)
        cleaned_extra = (
            {k: v for k, v in extra_headers.items() if k.lower() not in ("traceparent", "tracestate")}
            if extra_headers
            else {}
        )
        merged_headers = {**cleaned_extra, **_service_headers()}
        shared = self._shared
        if shared is not None and shared[0] is asyncio.get_running_loop():
            r = await shared[1].request(method, f"{base}{path}", headers=merged_headers, **kw)
        else:
            async with httpx.AsyncClient(timeout=30, transport=self.transport) as c:
                r = await c.request(method, f"{base}{path}", headers=merged_headers, **kw)
        if r.status_code >= 300:
            try:
                detail = r.json().get("detail")
            except ValueError:
                detail = r.text
            raise Upstream(r.status_code, detail)
        return r.json() if r.content else None

    def core(self, method: str, path: str, **kw: Any):
        return self.call(method, self.session, path, **kw)

    def policy_call(self, method: str, path: str, **kw: Any):
        return self.call(method, self.policy, path, **kw)

    def agents_call(self, method: str, path: str, **kw: Any):
        return self.call(method, self.agents, path, **kw)

    async def core_sse(
        self, path: str, params: dict[str, Any] | None = None, *, on_open: Callable[[], None] | None = None
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream JSON events from session-svc's SSE endpoint. ``on_open`` runs once it is open. It says something at least
        every 10 seconds or so, so one that is silent for a minute is dead and has to be opened again."""
        _check_path(path)
        shared_sse = self._shared_sse
        headers = _service_headers()
        if shared_sse is not None and shared_sse[0] is asyncio.get_running_loop():
            try:
                async with shared_sse[1].stream(
                    "GET", f"{self.session}{path}", params=params, headers=headers
                ) as r:
                    if r.status_code >= 300:
                        body = await r.aread()
                        raise Upstream(r.status_code, body.decode(errors="replace"))
                    if on_open is not None:
                        on_open()
                    async for line in r.aiter_lines():
                        if not line or line.startswith(":"):
                            continue
                        if line.startswith("data:"):
                            raw = line[5:].strip()
                            if raw:
                                try:
                                    yield json.loads(raw)
                                except json.JSONDecodeError:
                                    continue
            except httpx.PoolTimeout:
                logging.getLogger("conclave.edge.clients").error(
                    "SSE connection pool exhausted opening %s (CONCLAVE_SSE_MAX_CONNECTIONS=%s)",
                    path,
                    os.environ.get("CONCLAVE_SSE_MAX_CONNECTIONS", "unbounded"),
                )
                raise
            return
        timeout = httpx.Timeout(connect=10.0, read=60.0, write=10.0, pool=10.0)
        async with (
            httpx.AsyncClient(headers=headers, timeout=timeout, transport=self.transport, verify=_tls()) as c,
            c.stream("GET", f"{self.session}{path}", params=params) as r,
        ):
            if r.status_code >= 300:
                body = await r.aread()
                raise Upstream(r.status_code, body.decode(errors="replace"))
            if on_open is not None:
                on_open()
            async for line in r.aiter_lines():
                if not line or line.startswith(":"):
                    continue
                if line.startswith("data:"):
                    raw = line[5:].strip()
                    if raw:
                        try:
                            yield json.loads(raw)
                        except json.JSONDecodeError:
                            continue
