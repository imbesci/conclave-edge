from __future__ import annotations

import asyncio
import os
import random
import time

from edge_api.auth.current import auth
from edge_api.routes.messages_live.sections import SECTIONS
from edge_api.routes.messages_live.snapshots import RoomSnapshots
from edge_api.ws_relay import WsRelay

SNAPSHOT_SECONDS = 120.0


def full_read_interval() -> float:
    """How often the whole room is read again even when nothing was announced; each window at its own moment."""
    interval = max(float(os.environ.get("CONCLAVE_LIVE_INTERVAL") or SNAPSHOT_SECONDS), 0.25)
    return interval * random.uniform(0.8, 1.2)


class RoomRefresher:
    """Decides when to read the room again: when something in it changed, and now and then in any case."""

    def __init__(self, relay: WsRelay, snapshots: RoomSnapshots) -> None:
        self.first_snapshot_done = asyncio.Event()
        self._relay = relay
        self._snapshots = snapshots
        self._wake = asyncio.Event()
        self._changed: set[str] = set()

    def wake(self) -> None:
        self._wake.set()

    def stop(self) -> None:
        self._wake.set()
        self.first_snapshot_done.set()

    def mark_changed(self, *sections: str) -> None:
        self._changed.update(sections or SECTIONS)
        self._wake.set()

    async def run(self) -> None:
        try:
            is_open = await self._snapshots.send_first()
            self.first_snapshot_done.set()
            recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 30.0))
            while is_open and not self._relay.stop_flag.is_set():
                is_open = await self._wait_and_refresh(recheck_every)
        except asyncio.CancelledError:
            return

    async def _wait_and_refresh(self, recheck_every: float) -> bool:
        """Wait for a change, the next full read or the next sign-in check. False when the connection has ended."""
        relay = self._relay
        try:
            await asyncio.wait_for(self._wake.wait(), timeout=self._longest_wait(recheck_every))
        except TimeoutError:
            pass
        told = self._wake.is_set()
        self._wake.clear()
        if relay.stop_flag.is_set() or not await relay.recheck_auth():
            return False
        if relay.token_expired():
            await relay.close_now(4401)
            return False
        full_read_due = time.monotonic() >= self._snapshots.next_full_read
        if not (told or full_read_due):
            return True
        sections = None if full_read_due else set(self._changed)
        self._changed.clear()
        return await self._snapshots.send_changes(sections)

    def _longest_wait(self, recheck_every: float) -> float:
        wait = max(0.05, self._snapshots.next_full_read - time.monotonic())
        if self._relay.session.verified is not None:
            wait = min(wait, recheck_every)
        if self._relay.token_exp is not None:
            until_expiry = self._relay.token_exp + auth().entra_clock_skew - time.time()
            wait = max(0.05, min(wait, until_expiry))
        return wait
