"""Calls from the chat adapter to core's ``/v1/chat/*`` endpoints.

Core confines the ``conclave-chat-adapter`` service identity to ``/v1/chat/*`` so this internet-facing service
cannot read room messages, list principals, or act as a named user.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import httpx
from conclave_edge_obs import inject_trace_headers


def _service_headers() -> dict[str, str]:
    if os.environ.get("CONCLAVE_SERVICE_AUTH", "static") == "k8s":
        token = Path(
            os.environ.get("CONCLAVE_PROJECTED_TOKEN", "/var/run/secrets/conclave/token")
        ).read_text().strip()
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

    async def _post(self, path: str, body: dict[str, Any]) -> Any:
        async with httpx.AsyncClient(
            headers=_service_headers(), timeout=15.0, transport=self.transport
        ) as client:
            resp = await client.post(f"{self.session_url}{path}", json=body)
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
