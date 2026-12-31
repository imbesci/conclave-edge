from __future__ import annotations

import asyncio
import logging
import uuid
from typing import Any

import httpx

from edge_api.clients.services import Upstream
from edge_api.deps import _ART_ID_RE, svc
from edge_api.ws_relay import WsRelay

OFFLINE_NOTICE = "Temporary connection issue while syncing edits; retrying automatically."


def _message(refusal: Upstream) -> str:
    detail = refusal.detail
    if isinstance(detail, dict) and isinstance(detail.get("message"), str):
        return detail["message"]
    return str(detail)


def _may_work_later(refusal: Upstream) -> bool:
    is_version_race = refusal.status == 409 and "latest diagram version" in _message(refusal).lower()
    return refusal.status >= 500 or refusal.status in (408, 429) or is_version_race


class DiagramOperations:
    """Sends one browser window's edits and cursor moves to the version of the diagram that is being worked on."""

    def __init__(self, relay: WsRelay, diagram_id: str, series_id: str) -> None:
        self.client_id = uuid.uuid4().hex[:16]
        self._relay = relay
        self._diagram_id = diagram_id
        self._series_id = series_id

    @property
    def events_path(self) -> str:
        return f"/v1/diagrams/{self._diagram_id}/live-stream"

    def follow_version(self, diagram_id: Any) -> None:
        if isinstance(diagram_id, str) and _ART_ID_RE.fullmatch(diagram_id):
            self._diagram_id = diagram_id

    async def follow_version_of_same_diagram(self, diagram_id: str) -> None:
        """Follow the browser to another version, once core confirms that it is a version of this diagram."""
        if not _ART_ID_RE.fullmatch(diagram_id) or diagram_id == self._diagram_id:
            return
        try:
            version = await svc.core("GET", f"/v1/diagrams/{diagram_id}", params={"viewer": self._relay.user})
        except (Upstream, httpx.HTTPError, OSError):
            return
        if str(version.get("series_id") or "") == self._series_id:
            self._diagram_id = diagram_id

    async def send(self, operation: dict[str, Any], *, batch_id: str | None = None) -> dict[str, Any] | None:
        """Core's answer, or None when it did not take the operation; the browser has then been told why."""
        try:
            return await self._post(operation)
        except Upstream as refusal:
            await self._report_refusal(refusal, batch_id)
        except (httpx.HTTPError, OSError):
            if batch_id:
                await self.reject(OFFLINE_NOTICE, batch_id=batch_id, retryable=True)
        return None

    async def reject(self, detail: str, *, batch_id: str | None, retryable: bool) -> None:
        """Tell the browser that a batch of edits was not saved, or that something without a batch went wrong."""
        if batch_id:
            notice = {"type": "nack", "batch_id": batch_id, "retryable": retryable, "detail": detail}
        else:
            notice = {"type": "error", "detail": detail}
        await self._relay.send_safe(notice)

    async def leave(self) -> None:
        try:
            await asyncio.wait_for(self._post({"op": "leave"}), timeout=1.5)
        except (Upstream, httpx.HTTPError, OSError, TimeoutError, asyncio.CancelledError) as exc:
            logging.getLogger("conclave.edge.ws").debug("diagram leave skipped: %s", exc)

    async def _post(self, operation: dict[str, Any]) -> dict[str, Any]:
        return await svc.core(
            "POST",
            f"/v1/diagrams/{self._diagram_id}/live-op",
            json={"principal_id": self._relay.user, "client_id": self.client_id, **operation},
        )

    async def _report_refusal(self, refusal: Upstream, batch_id: str | None) -> None:
        if refusal.status in (403, 404):
            await self._relay.close_now(4403)
        elif batch_id or refusal.status in (400, 409, 413, 422):
            await self.reject(_message(refusal), batch_id=batch_id, retryable=_may_work_later(refusal))
