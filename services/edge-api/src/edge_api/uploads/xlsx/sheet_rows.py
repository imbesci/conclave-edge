from __future__ import annotations

from collections.abc import Iterable

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_SECTION_CHARS, MAX_SHEET_COLS, MAX_SHEET_ROWS, MAX_SHEET_TEXT
from edge_api.uploads.sections import _col_index
from edge_api.uploads.xlsx.cells import CellReader
from edge_api.uploads.xlsx.row_chunks import RowChunks


class SheetFull(Exception):
    """The sheet, or the whole file, has reached a limit; the rest of the sheet is not read."""


class SheetReader:
    """Turns the XML of one sheet into lines of text, with each value in its own column."""

    def __init__(self, sheet_name: str, cell: CellReader, chunks: RowChunks, left_out: LeftOut) -> None:
        self.row_count = 0
        self._sheet_name = sheet_name
        self._cell = cell
        self._chunks = chunks
        self._left_out = left_out
        self._chars = 0
        self._in_row = False
        self._row_number = 0
        self._row: dict[int, str] = {}
        self._row_is_too_wide = False
        self._column = 0
        self._next_column = 0

    def read(self, events: Iterable[tuple]) -> None:
        cell = self._cell
        try:
            for event, tag, attrs, text in events:
                if event == "start":
                    if tag == "c":
                        self._open_cell(attrs)
                    elif tag == "row":
                        self._open_row(attrs)
                    elif tag == "is":
                        cell.open_inline_text()
                elif tag == "v":
                    cell.set_value(text)
                elif tag == "c":
                    self._close_cell()
                elif tag == "f":
                    cell.set_formula(text)
                elif tag == "t":
                    cell.add_inline_text(text)
                elif tag == "is":
                    cell.close_inline_text()
                elif tag == "row":
                    self._close_row()
        except SheetFull:
            pass
        self._chunks.flush()

    def _open_row(self, attrs: dict[str, str]) -> None:
        if self.row_count >= MAX_SHEET_ROWS:
            self._left_out.add(f"Sheet “{self._sheet_name}” was cut off after {MAX_SHEET_ROWS:,} rows.")
            raise SheetFull
        self.row_count += 1
        self._in_row = True
        number = attrs.get("r", "")
        self._row_number = int(number) if number.isdigit() and int(number) >= 1 else self._row_number + 1
        self._row.clear()
        self._row_is_too_wide = False
        self._next_column = 0

    def _open_cell(self, attrs: dict[str, str]) -> None:
        if not self._in_row:
            return
        self._cell.open(attrs)
        column = _col_index(attrs.get("r", ""))
        self._column = self._next_column if column is None else max(column, self._next_column)
        self._next_column = self._column + 1

    def _close_cell(self) -> None:
        if not self._cell.is_open:
            return
        text = self._cell.close()
        if self._column >= MAX_SHEET_COLS:
            self._row_is_too_wide = True
        elif text:
            self._row[self._column] = text

    def _close_row(self) -> None:
        if not self._in_row:
            return
        self._in_row = False
        if self._row_is_too_wide:
            self._left_out.add(f"Columns past {MAX_SHEET_COLS} in “{self._sheet_name}” were left out.")
        if self._row:
            self._add_line(" | ".join(self._row.get(column, "") for column in range(max(self._row) + 1)))
        self._row.clear()

    def _add_line(self, line: str) -> None:
        if len(line) > MAX_SECTION_CHARS:
            line = line[:MAX_SECTION_CHARS]
            self._left_out.add()
        if not self._chunks.add(line, self._row_number):
            raise SheetFull
        self._chars += len(line)
        if self._chars > MAX_SHEET_TEXT:
            self._left_out.add(f"Sheet “{self._sheet_name}” reached the text size limit.")
            raise SheetFull
