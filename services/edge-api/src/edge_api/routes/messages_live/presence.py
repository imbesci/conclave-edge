from __future__ import annotations

import asyncio
import logging
import random
import uuid

import httpx

from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.ws_relay import WsRelay

PRESENCE_SECONDS = 60.0
OLD_PRESENCE_SECONDS = 15.0


class RoomPresence:
    """Tells core that this browser window has the room open, and knows who else has."""

    def __init__(self, relay: WsRelay, space_id: str) -> None:
        self.viewers: list[dict] = []
        self._relay = relay
        self._path = f"/v1/spaces/{space_id}/presence"
        self._client_id = uuid.uuid4().hex[:16]
        self._every_seconds = OLD_PRESENCE_SECONDS

    async def register(self) -> list[dict]:
        """Say that the window is open, and return who is viewing the room. A core that does not agree to the longer
        interval is told again at the old one."""
        report = {
            "principal_id": self._relay.user,
            "online": True,
            "client_id": self._client_id,
            "every_seconds": PRESENCE_SECONDS,
        }
        try:
            answer = await svc.core("POST", self._path, json=report)
        except (Upstream, httpx.HTTPError, OSError):
            return []
        if not isinstance(answer, dict):
            answer = {}
        agreed = answer.get("every_seconds") == PRESENCE_SECONDS
        self._every_seconds = PRESENCE_SECONDS if agreed else OLD_PRESENCE_SECONDS
        viewers = answer.get("viewers")
        return viewers if isinstance(viewers, list) else []

    async def keep_registering(self) -> None:
        try:
            while not self._relay.stop_flag.is_set():
                await asyncio.sleep(self._every_seconds * random.uniform(0.8, 1.0))
                if self._relay.stop_flag.is_set():
                    return
                await self.register()
        except asyncio.CancelledError:
            return

    async def leave(self) -> None:
        report = {"principal_id": self._relay.user, "online": False, "client_id": self._client_id}
        try:
            await asyncio.wait_for(svc.core("POST", self._path, json=report), timeout=1.5)
        except Exception as exc:
            logging.getLogger("conclave.edge.ws").debug("presence leave skipped: %s", exc)
