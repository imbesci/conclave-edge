from __future__ import annotations

from typing import Any

from edge_api.routes.messages_live.presence import RoomPresence
from edge_api.routes.messages_live.refreshing import RoomRefresher
from edge_api.routes.messages_live.sections import SECTIONS, sections_changed_by
from edge_api.ws_relay import WsRelay

_NOT_FOR_ROOM = frozenset({"run", "room"})
_PASSED_ON = frozenset({"renamed", "grid", "file_text", "epoch", "question"})
_ANNOUNCED_AFTER_REFRESH = frozenset({"comment", "review"})
_RUN_ENDED = ("waiting", "done", "failed")


class RoomEvents:
    """Handles what core announces about a room: passes it on, or has the changed part of the room read again.
    Each step returns False when the browser is gone."""

    def __init__(self, relay: WsRelay, presence: RoomPresence, refresher: RoomRefresher) -> None:
        self._relay = relay
        self._presence = presence
        self._refresher = refresher
        self._typing: list[dict] = []

    async def handle(self, event: dict[str, Any]) -> bool:
        kind = event.get("type")
        if kind == "stream":
            return await self._on_stream(event)
        if kind == "presence":
            return await self._on_presence(event.get("viewers") or [])
        if kind == "typing":
            return await self._on_typing(event.get("typers") or [])
        if kind == "space_event":
            return await self._on_space_event(event)
        return True

    async def _on_stream(self, event: dict[str, Any]) -> bool:
        if not await self._relay.send_safe({"stream": event}):
            return False
        if event.get("status") in _RUN_ENDED or event.get("kind") == "clear":
            self._refresher.mark_changed(*SECTIONS)
        return True

    async def _on_presence(self, viewers: list[dict]) -> bool:
        if viewers == self._presence.viewers:
            return True
        self._presence.viewers = viewers
        return await self._relay.send_safe({"presence": viewers})

    async def _on_typing(self, typers: list[dict]) -> bool:
        if typers == self._typing:
            return True
        self._typing = typers
        return await self._relay.send_safe({"typing": typers})

    async def _on_space_event(self, event: dict[str, Any]) -> bool:
        kind = event.get("kind")
        if kind in _NOT_FOR_ROOM:
            return True
        if kind in _PASSED_ON:
            notice = {"space_event": {"kind": kind, "epoch": event.get("epoch")}}
            if not await self._relay.send_safe(notice):
                return False
        if sections := sections_changed_by(event):
            self._refresher.mark_changed(*sections)
        if kind in _ANNOUNCED_AFTER_REFRESH:
            return await self._relay.send_safe({"event": kind})
        return True
