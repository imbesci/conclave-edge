from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx

from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.routes.messages_live.presence import RoomPresence
from edge_api.routes.messages_live.sections import SECTIONS, digest, files_digest, state_of
from edge_api.ws_relay import WsRelay

RETRY_SECONDS = 5.0


def _shows_files(message: dict) -> bool:
    body = message.get("body") or {}
    return bool(body.get("attachments") or body.get("artifacts"))


class RoomSnapshots:
    """Reads the parts of a room from core and sends the browser what it does not have yet."""

    def __init__(self, relay: WsRelay, space_id: str, presence: RoomPresence, interval: float) -> None:
        self.next_full_read = 0.0
        self._relay = relay
        self._space_id = space_id
        self._presence = presence
        self._interval = interval
        self._sent_messages: dict[str, tuple] = {}
        self._sent_digests: dict[str, str] = {}

    async def send_first(self) -> bool:
        """Send the whole room. False when the connection has been closed."""
        return await self._send(SECTIONS, first=True)

    async def send_changes(self, sections: set[str] | None = None) -> bool:
        """Read some sections again, or all of them, and send what changed. False when the connection has been closed."""
        wanted = tuple(name for name in SECTIONS if not sections or name in sections)
        return await self._send(wanted, first=False)

    async def _send(self, wanted: tuple[str, ...], *, first: bool) -> bool:
        if self._relay.token_expired():
            await self._relay.close_now(4401)
            return False
        everything = wanted == SECTIONS
        try:
            found = await self._read(wanted, with_presence=first)
        except (Upstream, httpx.HTTPError, OSError) as exc:
            if isinstance(exc, Upstream) and exc.status in (403, 404):
                await self._relay.close_now(4403)
                return False
            self._retry_soon(everything)
            return True

        fresh = self._new_messages(found)
        await self._read_what_messages_show(fresh, found)
        if everything:
            self.next_full_read = time.monotonic() + self._interval

        update: dict[str, Any] = {"messages": fresh} if fresh or first else {}
        update.update(self._changed_sections(found))
        if first and found["presence"]:
            self._presence.viewers = found["presence"]
            update["presence"] = found["presence"]
        return await self._relay.send_safe(update) if update else True

    async def _read(self, sections: tuple[str, ...], *, with_presence: bool = False) -> dict[str, Any]:
        reads = {name: self._read_section(name) for name in sections}
        if with_presence:
            reads = {"presence": self._presence.register(), **reads}
        return dict(zip(reads, await asyncio.gather(*reads.values()), strict=True))

    def _read_section(self, name: str):
        user, room = self._relay.user, f"/v1/spaces/{self._space_id}"
        if name == "messages":
            return svc.core("GET", f"{room}/messages", params={"viewer": user, "limit": 100})
        if name == "approvals":
            return svc.core("GET", "/v1/approvals", params={"principal_id": user})
        if name == "files":
            return svc.core("GET", f"{room}/artifacts", params={"viewer": user})
        return svc.core("GET", f"{room}/memories", params={"viewer": user})

    def _retry_soon(self, everything: bool) -> None:
        retry_at = time.monotonic() + min(self._interval, RETRY_SECONDS)
        if everything or self.next_full_read <= 0.0:
            self.next_full_read = retry_at
        else:
            self.next_full_read = min(self.next_full_read, retry_at)

    def _new_messages(self, found: dict[str, Any]) -> list[dict]:
        messages = found.get("messages", [])
        fresh = [m for m in messages if self._sent_messages.get(m["message_id"]) != state_of(m)]
        self._sent_messages.update((m["message_id"], state_of(m)) for m in fresh)
        return fresh

    async def _read_what_messages_show(self, fresh: list[dict], found: dict[str, Any]) -> None:
        """Read the approvals and files that new messages show, so that they arrive together."""
        missing = []
        if "approvals" not in found and any(m.get("kind") == "approval" or m.get("task_id") for m in fresh):
            missing.append("approvals")
        if "files" not in found and any(_shows_files(m) for m in fresh):
            missing.append("files")
        if not missing:
            return
        try:
            found.update(await self._read(tuple(missing)))
        except (Upstream, httpx.HTTPError, OSError):
            self._retry_soon(everything=False)

    def _changed_sections(self, found: dict[str, Any]) -> dict[str, Any]:
        changed: dict[str, Any] = {}
        for name in ("approvals", "files", "memories"):
            if name not in found:
                continue
            rows = found[name]
            if name == "approvals":
                rows = [row for row in rows if row.get("space_id") in (None, self._space_id)]
            current = files_digest(rows) if name == "files" else digest(rows)
            if current != self._sent_digests.get(name):
                self._sent_digests[name] = current
                changed[name] = rows
        return changed
