from __future__ import annotations

import json
import re
import time
from typing import Any

from edge_api.routes.diagrams.cursor import cursor_operation
from edge_api.routes.diagrams.operations import DiagramOperations
from edge_api.routes.diagrams.rate_limit import TokenBucket
from edge_api.routes.diagrams.sign_in_checks import SignInChecks
from edge_api.ws_relay import WsRelay

MAX_WS_FRAME_BYTES = 1_100_000
ELEMENTS_OPS_PER_SEC = 8.0
ELEMENTS_OPS_BURST = 15.0
ELEMENTS_BYTES_PER_SEC = 1_500_000.0
ELEMENTS_BYTES_BURST = 2_500_000.0
CURSOR_MIN_INTERVAL_SECONDS = 0.10

_BATCH_ID = re.compile(r'"batch_id"\s*:\s*"([^"]{1,64})"')


class BrowserMessages:
    """Handles what the browser sends while a diagram is open: cursor moves, edited elements, and that it moved on to
    another version. A step returns False when the connection must end."""

    def __init__(self, relay: WsRelay, operations: DiagramOperations, sign_in: SignInChecks) -> None:
        self._relay = relay
        self._operations = operations
        self._sign_in = sign_in
        self._edits = TokenBucket(ELEMENTS_OPS_PER_SEC, ELEMENTS_OPS_BURST)
        self._edited_bytes = TokenBucket(ELEMENTS_BYTES_PER_SEC, ELEMENTS_BYTES_BURST)
        self._last_cursor = 0.0

    async def handle(self, message: dict[str, Any]) -> bool:
        text = message.get("text")
        if not text:
            return True
        size = len(text.encode("utf-8"))
        if size > MAX_WS_FRAME_BYTES:
            await self._reject_oversized(text)
            return True
        try:
            frame = json.loads(text)
        except json.JSONDecodeError:
            return True
        if not isinstance(frame, dict):
            return True
        kind = frame.get("type")
        if kind == "cursor":
            await self._move_cursor(frame)
        elif kind == "elements" and isinstance(frame.get("elements"), list):
            return await self._edit_elements(frame, size)
        elif kind == "sync_version" and isinstance(frame.get("diagram_id"), str):
            await self._operations.follow_version_of_same_diagram(frame["diagram_id"])
        return True

    async def _reject_oversized(self, text: str) -> None:
        batch = _BATCH_ID.search(text[:4096])
        await self._operations.reject(
            "live update exceeds maximum frame size",
            batch_id=batch.group(1) if batch else None,
            retryable=False,
        )

    async def _move_cursor(self, frame: dict[str, Any]) -> None:
        operation = cursor_operation(frame)
        now = time.monotonic()
        if operation is None or now - self._last_cursor < CURSOR_MIN_INTERVAL_SECONDS:
            return
        self._last_cursor = now
        await self._operations.send(operation)

    async def _edit_elements(self, frame: dict[str, Any], size: int) -> bool:
        if not await self._sign_in.allows_edit():
            return False
        batch_id = str(frame.get("batch_id") or "")[:64] or None
        if not (self._edits.allow() and self._edited_bytes.allow(float(size))):
            await self._operations.reject(
                "Too many live edits — slowing down sync.", batch_id=batch_id, retryable=True
            )
            return True
        operation = {"op": "elements", "elements": frame["elements"]}
        saved = await self._operations.send(operation, batch_id=batch_id)
        if saved is not None and batch_id:
            await self._acknowledge(batch_id, saved)
        return True

    async def _acknowledge(self, batch_id: str, saved: dict[str, Any]) -> None:
        notice: dict[str, Any] = {"type": "ack", "batch_id": batch_id, "seq": int(saved.get("seq") or 0)}
        if saved.get("sync_elements"):
            notice["sync_elements"] = saved["sync_elements"]
        await self._relay.send_safe(notice)
