"""Calls from the chat adapter to core's ``/v1/chat/*`` endpoints.

Core confines the ``conclave-chat-adapter`` service identity to ``/v1/chat/*`` so this internet-facing service
cannot read room messages, list principals, or act as a named user.
"""

from __future__ import annotations

import asyncio
import os
import time
import weakref
from pathlib import Path
from typing import Any

import httpx
from conclave_edge_obs import inject_trace_headers

_TOKEN_CACHE: tuple[str, float, int, int, str] | None = None
_TOKEN_CACHE_TTL = 5.0


def _read_k8s_token(path_str: str) -> str:
    global _TOKEN_CACHE
    now = time.monotonic()
    cached = _TOKEN_CACHE
    if cached is not None and cached[0] == path_str and (now - cached[1]) < _TOKEN_CACHE_TTL:
        return cached[4]
    st = os.stat(path_str)
    if cached is not None and cached[0] == path_str and cached[2] == st.st_mtime_ns and cached[3] == st.st_size:
        _TOKEN_CACHE = (path_str, now, st.st_mtime_ns, st.st_size, cached[4])
        return cached[4]
    token = Path(path_str).read_text(encoding="utf-8").strip()
    _TOKEN_CACHE = (path_str, now, st.st_mtime_ns, st.st_size, token)
    return token


def _service_headers() -> dict[str, str]:
    if os.environ.get("CONCLAVE_SERVICE_AUTH", "static") == "k8s":
        token = _read_k8s_token(
            os.environ.get("CONCLAVE_PROJECTED_TOKEN", "/var/run/secrets/conclave/token")
        )
    else:
        token = os.environ.get("CONCLAVE_SERVICE_TOKEN", "dev-service-token")
    return inject_trace_headers({"Authorization": f"Bearer {token}", "X-Conclave-Service": "conclave-chat-adapter"})


class CoreError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(f"core {status}: {detail}")
        self.status = status
        self.detail = detail


class CoreChatClient:
    def __init__(
        self,
        session_url: str | None = None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.session_url = (
            session_url or os.environ.get("CONCLAVE_SESSION_URL", "http://localhost:8101")
        ).rstrip("/")
        self.transport = transport
        self._clients: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
            weakref.WeakKeyDictionary()
        )

    def _client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        client = self._clients.get(loop)
        if client is None or client.is_closed:
            # Idle connections go before the other side drops them (5 s in uvicorn and Node).
            client = httpx.AsyncClient(
                timeout=15.0,
                transport=self.transport,
                limits=httpx.Limits(max_connections=50, max_keepalive_connections=20, keepalive_expiry=4.0),
            )
            self._clients[loop] = client
        return client

    async def aclose(self) -> None:
        loop = asyncio.get_running_loop()
        client = self._clients.pop(loop, None)
        if client is not None and not client.is_closed:
            await client.aclose()

    async def _post(self, path: str, body: dict[str, Any]) -> Any:
        resp = await self._client().post(
            f"{self.session_url}{path}",
            json=body,
            headers=_service_headers(),
        )
        if resp.status_code >= 300:
            try:
                detail = str(resp.json().get("detail") or resp.text)
            except ValueError:
                detail = resp.text
            raise CoreError(resp.status_code, detail[:300])
        return resp.json() if resp.content else None

    async def report_connection(
        self,
        provider: str,
        *,
        workspace_id: str = "",
        workspace_name: str = "",
        bot_name: str = "",
        state: str = "ok",
        detail: str = "",
    ) -> dict[str, Any]:
        return await self._post(
            f"/v1/chat/{provider}/connection",
            {
                "workspace_id": workspace_id[:200],
                "workspace_name": workspace_name[:200],
                "bot_name": bot_name[:200],
                "state": "ok" if state == "ok" else "error",
                "detail": detail[:300],
            },
        )

    async def send_event(self, provider: str, event: dict[str, Any]) -> dict[str, Any]:
        return await self._post(f"/v1/chat/{provider}/events", event)

    async def claim_outbox(self, provider: str, limit: int = 10) -> list[dict[str, Any]]:
        res = await self._post(f"/v1/chat/{provider}/outbox", {"limit": max(1, min(limit, 25))})
        return res if isinstance(res, list) else []

    async def report_sent(
        self,
        provider: str,
        delivery_id: str,
        *,
        attempt: int,
        ok: bool,
        error: str = "",
        retry_after: float | None = None,
        gone: bool = False,
        ref: str = "",
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "attempt": attempt,
            "ok": ok,
            "error": error[:300],
            "gone": gone,
            "ref": ref[:200],
        }
        if retry_after is not None:
            body["retry_after"] = max(0.0, min(float(retry_after), 86_400.0))
        return await self._post(f"/v1/chat/{provider}/outbox/{delivery_id}", body)
