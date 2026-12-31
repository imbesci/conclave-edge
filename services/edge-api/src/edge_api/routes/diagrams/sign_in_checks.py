from __future__ import annotations

import asyncio
import time

from edge_api.auth.current import auth
from edge_api.routes.diagrams.operations import DiagramOperations
from edge_api.ws_relay import WsRelay


class SignInChecks:
    """Checks now and then, and before edits, that the person may still work on the diagram."""

    def __init__(self, relay: WsRelay) -> None:
        self._relay = relay
        self._last_check = time.monotonic()
        cache_seconds = auth().entra_sync_cache_ttl
        self._seconds_between_edit_checks = (
            min(2.0, float(cache_seconds)) if auth().mode == "entra" and cache_seconds < 2.0 else 2.0
        )

    async def allows_edit(self) -> bool:
        now = time.monotonic()
        if now - self._last_check >= self._seconds_between_edit_checks:
            if not await self._relay.recheck_auth():
                return False
            self._last_check = now
        return True

    async def keep_checking(self, operations: DiagramOperations) -> None:
        """Check on a timer, and tell core each time that this window is still there."""
        recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 15.0))
        try:
            while not self._relay.stop_flag.is_set():
                await asyncio.sleep(recheck_every)
                if self._relay.stop_flag.is_set() or not await self._relay.recheck_auth():
                    return
                self._last_check = time.monotonic()
                await operations.send({"op": "cursor"})
        except asyncio.CancelledError:
            return
