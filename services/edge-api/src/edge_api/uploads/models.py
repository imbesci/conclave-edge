from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

BatchCallback = Callable[[int, list[dict[str, Any]], int, list[dict[str, Any]]], None]


@dataclass
class ParsedUpload:
    name: str
    kind: str
    page_count: int | None
    meta: dict[str, Any]
    chunks: list[dict[str, Any]]
    notice: str = ""


@dataclass
class ExtractSummary:
    name: str
    kind: str
    page_count: int | None
    meta: dict[str, Any]
    notice: str
    sections: int
    pages_read: int
