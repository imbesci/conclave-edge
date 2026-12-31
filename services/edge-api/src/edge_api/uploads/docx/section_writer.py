from __future__ import annotations

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_CHUNK_CHARS
from edge_api.uploads.sections import _pack_chunks, _SectionSink


class SectionWriter:
    """Gathers lines under the current heading and page, and sends them on as sections."""

    def __init__(self, sink: _SectionSink, left_out: LeftOut) -> None:
        self.page = 1
        self.heading = "Document"
        self._sink = sink
        self._left_out = left_out
        self._lines: list[str] = []
        self._chars = 0

    @property
    def is_full(self) -> bool:
        return self._sink.capped

    def add(self, line: str) -> None:
        self._lines.append(line)
        self._chars += len(line) + 2
        if self._chars >= MAX_CHUNK_CHARS * 2:
            self.flush()

    def start_page(self) -> None:
        self.flush()
        self.page += 1

    def start_heading(self, heading: str) -> None:
        self.flush()
        self.heading = heading

    def flush(self) -> None:
        if not self._lines:
            return
        for chunk in _pack_chunks("\n\n".join(self._lines), page=self.page, heading=self.heading):
            if not self._sink.add(chunk, pages_read=self.page):
                self._left_out.add()
                break
        self._lines.clear()
        self._chars = 0
