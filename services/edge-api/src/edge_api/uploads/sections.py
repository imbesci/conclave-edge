from __future__ import annotations

import re
from typing import Any

from edge_api.uploads.limits import MAX_CHUNK_CHARS, MAX_SECTION_CHARS, MAX_SECTIONS
from edge_api.uploads.models import BatchCallback
from edge_api.uploads.patterns import _CELL_COL_RE


def _col_index(cell_ref: str) -> int | None:
    m = _CELL_COL_RE.match(cell_ref)
    if not m:
        return None
    idx = 0
    for ch in m.group(1).upper():
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


class _SectionSink:
    """Collects sections and flushes them in batches while enforcing ``max_sections``."""

    def __init__(
        self,
        *,
        on_batch: BatchCallback | None = None,
        batch_size: int = 50,
        max_sections: int = MAX_SECTIONS,
        leave_scans: bool = False,
        stop_at_scan: bool = False,
    ) -> None:
        self._on_batch = on_batch
        self._batch_size = max(1, batch_size)
        self.max_sections = max_sections
        self.total = 0
        self.pages_read = 0
        self.capped = False
        self._buf: list[dict[str, Any]] = []
        self._buf_start = 0
        self.collected: list[dict[str, Any]] = []
        self.leave_scans = leave_scans
        self.stop_at_scan = stop_at_scan
        self.met_scan = False
        self._layouts: list[dict[str, Any]] = []

    def layout(self, page: int, lines: list[list[Any]]) -> None:
        """Where the lines of a scanned page are, sent along with its words."""
        if self._on_batch is not None:
            self._layouts.append({"page": page, "lines": lines})

    def add(self, section: dict[str, Any], *, pages_read: int | None = None) -> bool:
        if pages_read is not None and pages_read > self.pages_read:
            self.pages_read = pages_read
        if self.total >= self.max_sections:
            self.capped = True
            return False
        text = str(section.get("text") or "").replace("\x00", "")
        if not text.strip():
            return True
        item = {
            "page": section.get("page"),
            "heading": str(section.get("heading") or "").replace("\x00", "")[:240],
            "text": text[:MAX_SECTION_CHARS],
        }
        self.total += 1
        if self._on_batch is None:
            self.collected.append(item)
        else:
            self._buf.append(item)
            if len(self._buf) >= self._batch_size:
                self.flush()
        return True

    def heartbeat(self, pages_read: int) -> None:
        self.pages_read = max(self.pages_read, pages_read)
        if self._on_batch is not None:
            self.flush(force_heartbeat=True)

    def flush(self, *, force_heartbeat: bool = False) -> None:
        if self._on_batch is None:
            return
        if self._buf or self._layouts or force_heartbeat:
            batch, layouts, start = self._buf, self._layouts, self._buf_start
            self._buf, self._layouts = [], []
            self._buf_start = start + len(batch)
            self._on_batch(start, batch, self.pages_read, layouts)


def _pack_chunks(
    text: str, *, page: int | None = None, heading: str = "", max_chars: int = MAX_CHUNK_CHARS
) -> list[dict[str, Any]]:
    clean = text.replace("\x00", "").strip()
    if not clean:
        return []
    paras = [p.strip() for p in re.split(r"\n{2,}", clean) if p.strip()]
    out: list[str] = []
    cur = ""
    for p in paras:
        if len(p) > max_chars:
            if cur:
                out.append(cur)
                cur = ""
            for i in range(0, len(p), max_chars):
                out.append(p[i : i + max_chars])
        elif cur and len(cur) + len(p) + 2 > max_chars:
            out.append(cur)
            cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        out.append(cur)
    return [{"page": page, "heading": heading, "text": c} for c in out]
