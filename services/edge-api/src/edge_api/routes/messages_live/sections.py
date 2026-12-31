from __future__ import annotations

import hashlib
import json
from typing import Any

SECTIONS = ("messages", "approvals", "files", "memories")

_CHANGED_BY: dict[str | None, tuple[str, ...]] = {
    "approval": ("messages", "approvals"),
    "artifact": ("messages", "files"),
    "upload": ("messages", "files"),
    "diagram": ("messages", "files"),
    "file_text": ("messages", "files"),
    "comment": ("messages", "files"),
    "review": ("messages", "files"),
    "memory": ("memories",),
    "question": ("messages",),
    "grid": (),
    "renamed": (),
}


def sections_changed_by(event: dict[str, Any]) -> tuple[str, ...]:
    """The parts of a room to read again after a room event; all of them when the event is not one we know."""
    kind = event.get("kind")
    if kind != "message":
        return _CHANGED_BY.get(kind, SECTIONS)
    if event.get("reason") == "access":
        return SECTIONS
    return ("messages", "approvals") if event.get("task_id") else ("messages",)


def state_of(message: dict) -> tuple:
    """What can change about a message that is already there: its replies, whether its question is still open, and whom its
    approval waits for."""
    changes = {"question": "status", "approval": "waiting_for"}.get(message.get("kind") or "")
    return (
        message.get("reply_count", 0),
        message.get("last_reply_at"),
        (message.get("body") or {}).get(changes) if changes else None,
    )


def digest(rows: list[dict[str, Any]]) -> str:
    return hashlib.sha256(
        json.dumps(rows, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    ).hexdigest()


def files_digest(files: list[dict[str, Any]]) -> str:
    return digest([{k: v for k, v in file.items() if k != "inline_content"} for file in files])
