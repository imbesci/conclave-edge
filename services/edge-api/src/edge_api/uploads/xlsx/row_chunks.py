from __future__ import annotations

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_SECTION_CHARS, SHEET_ROWS_PER_CHUNK
from edge_api.uploads.sections import _SectionSink


class RowChunks:
    """Groups neighbouring rows of a sheet into sections that say which rows they hold."""

    def __init__(self, sheet_number: int, sheet_name: str, sink: _SectionSink, left_out: LeftOut) -> None:
        self._sheet_number = sheet_number
        self._sheet_name = sheet_name
        self._sink = sink
        self._left_out = left_out
        self._lines: list[str] = []
        self._chars = 0
        self._first_row = 0
        self._last_row = 0

    def add(self, line: str, row_number: int) -> bool:
        """Add a row. False when the file has reached its limit on sections."""
        if self._lines and not self._has_room_for(line, row_number) and not self.flush():
            return False
        if not self._lines:
            self._first_row = row_number
        self._last_row = row_number
        self._lines.append(line)
        self._chars += len(line) + 1
        return True

    def flush(self) -> bool:
        if not self._lines:
            return True
        rows = f"{self._first_row}-{self._last_row}" if self._last_row > self._first_row else self._first_row
        section = {
            "page": self._sheet_number,
            "heading": f"Sheet: {self._sheet_name} · rows {rows}",
            "text": "\n".join(self._lines),
        }
        self._lines.clear()
        self._chars = 0
        if self._sink.add(section, pages_read=self._sheet_number):
            return True
        self._left_out.add()
        return False

    def _has_room_for(self, line: str, row_number: int) -> bool:
        return (
            row_number == self._last_row + 1
            and len(self._lines) < SHEET_ROWS_PER_CHUNK
            and self._chars + len(line) + 1 <= MAX_SECTION_CHARS
        )
