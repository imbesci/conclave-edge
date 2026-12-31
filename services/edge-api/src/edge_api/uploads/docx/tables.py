from __future__ import annotations

from dataclasses import dataclass, field

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_SHEET_COLS


@dataclass
class _Table:
    rows: list[str] = field(default_factory=list)
    row: list[str] = field(default_factory=list)
    cell: list[str] = field(default_factory=list)
    in_row: bool = False
    in_cell: bool = False


class TableStack:
    """The tables that are open at this point of the document, the innermost last. A table inside a cell becomes part
    of that cell's text."""

    def __init__(self, left_out: LeftOut) -> None:
        self.count = 0
        self._left_out = left_out
        self._open: list[_Table] = []

    def __bool__(self) -> bool:
        return bool(self._open)

    @property
    def in_cell(self) -> bool:
        return bool(self._open) and self._open[-1].in_cell

    def add_to_cell(self, text: str) -> None:
        self._open[-1].cell.append(text)

    def open_table(self) -> None:
        if not self._open:
            self.count += 1
        self._open.append(_Table())

    def open_row(self) -> None:
        if self._open:
            self._open[-1].in_row = True
            self._open[-1].row = []

    def open_cell(self) -> None:
        if self._open and self._open[-1].in_row:
            self._open[-1].in_cell = True
            self._open[-1].cell = []

    def close_cell(self) -> None:
        if self.in_cell:
            table = self._open[-1]
            table.in_cell = False
            table.row.append(" ".join(table.cell).strip())
            table.cell = []

    def close_row(self) -> str | None:
        """The row as a line of the document, when it belongs to an outermost table and has any text."""
        if not (self._open and self._open[-1].in_row):
            return None
        table = self._open[-1]
        table.in_row = False
        row, table.row = table.row, []
        if len(row) > MAX_SHEET_COLS:
            self._left_out.add(f"Table columns past {MAX_SHEET_COLS} were left out.")
        if not any(row):
            return None
        if len(self._open) == 1:
            return " | ".join(row[:MAX_SHEET_COLS])
        table.rows.append(" | ".join(cell for cell in row[:MAX_SHEET_COLS] if cell))
        return None

    def close_table(self) -> str | None:
        """The text of a nested table that stands outside any cell, which is a line of the document of its own."""
        rows = self._open.pop().rows if self._open else []
        if not self._open or not rows:
            return None
        text = "; ".join(rows)
        if self.in_cell:
            self.add_to_cell(text)
            return None
        return text
