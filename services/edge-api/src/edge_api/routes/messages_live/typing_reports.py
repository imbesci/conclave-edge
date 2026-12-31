from __future__ import annotations

import json
import time
from typing import Any

import httpx

from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.ws_relay import WsRelay

MAX_FRAME_CHARS = 256
MAX_THREAD_ID_CHARS = 120
SECONDS_BETWEEN_CHANGES = 0.5
SECONDS_BETWEEN_REPEATS = 1.5


def _frame(message: dict[str, Any]) -> dict[str, Any]:
    text = message.get("text")
    if not text or len(text) > MAX_FRAME_CHARS:
        return {}
    try:
        frame = json.loads(text)
    except json.JSONDecodeError:
        return {}
    return frame if isinstance(frame, dict) else {}


class TypingReports:
    """Handles what the browser sends: pings, and that the person is typing, which core is told only so often."""

    def __init__(self, relay: WsRelay, space_id: str) -> None:
        self._relay = relay
        self._path = f"/v1/spaces/{space_id}/typing"
        self._is_typing = False
        self._thread: str | None = None
        self._last_started = 0.0
        self._last_stopped = 0.0

    async def handle(self, message: dict[str, Any]) -> bool:
        frame = _frame(message)
        if frame.get("type") == "ping":
            await self._relay.send_safe({"pong": True})
        elif frame.get("type") == "typing":
            thread = frame.get("thread_root_id")
            is_thread = isinstance(thread, str) and 0 < len(thread) <= MAX_THREAD_ID_CHARS
            await self._report(bool(frame.get("typing")), thread if is_thread else None)
        return True

    async def _report(self, is_typing: bool, thread: str | None) -> None:
        now = time.monotonic()
        if not self._is_worth_sending(is_typing, thread, now):
            return
        self._is_typing = is_typing
        self._thread = thread if is_typing else None
        if is_typing:
            self._last_started = now
        else:
            self._last_stopped = now
        report: dict[str, Any] = {"principal_id": self._relay.user, "typing": is_typing}
        if thread:
            report["thread_root_id"] = thread
        try:
            await svc.core("POST", self._path, json=report)
        except (Upstream, httpx.HTTPError, OSError):
            pass

    def _is_worth_sending(self, is_typing: bool, thread: str | None, now: float) -> bool:
        if not is_typing:
            return self._is_typing and now - self._last_stopped >= SECONDS_BETWEEN_CHANGES
        is_change = not self._is_typing or thread != self._thread
        wait = SECONDS_BETWEEN_CHANGES if is_change else SECONDS_BETWEEN_REPEATS
        return now - self._last_started >= wait
