from __future__ import annotations

import io
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from functools import cached_property
from typing import Any

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

from edge_api.office.workbook_check import limits
from edge_api.office.workbook_check.cells import _extract_formula_str, _is_number
from edge_api.office.workbook_check.limits import MAX_COLS, MAX_ROWS, MAX_SHEETS
from edge_api.office.workbook_check.references import Reference, _parse_refs

type Cell = tuple[int, int]


@dataclass
class Sheet:
    """What a sheet holds, by (row, column): its formulas, the values that were typed in, and the values it shows.

    `read_to` is the first cell that was not read, because the workbook is too large; None if all were.
    """

    name: str
    source: Any
    formulas: dict[Cell, str] = field(default_factory=dict)
    typed: dict[Cell, Any] = field(default_factory=dict)
    shown: dict[Cell, Any] = field(default_factory=dict)
    cols_in_row: dict[int, list[int]] = field(default_factory=lambda: defaultdict(list))
    read_to: Cell | None = (0, 0)

    @property
    def was_reached(self) -> bool:
        return self.read_to != (0, 0)

    @cached_property
    def is_hidden(self) -> bool:
        return self.was_reached and self.source.sheet_state in ("hidden", "veryHidden")

    @cached_property
    def is_filtered(self) -> bool:
        has_filter = any(table.autoFilter for table in self.source.tables.values())
        return bool(self.source.auto_filter.ref or has_filter)

    @cached_property
    def hidden_rows(self) -> set[int]:
        if not self.was_reached:
            return set()
        return {int(row) for row, about in self.source.row_dimensions.items() if about.hidden}

    @cached_property
    def hidden_cols(self) -> set[int]:
        hidden: set[int] = set()
        for letter, about in self.source.column_dimensions.items():
            if not about.hidden:
                continue
            if isinstance(about.min, int) and isinstance(about.max, int) and about.min <= about.max:
                hidden.update(range(about.min, min(about.max, MAX_COLS) + 1))
            elif isinstance(letter, str) and letter.isalpha():
                hidden.add(column_index_from_string(letter))
        return hidden

    @cached_property
    def last_row(self) -> int:
        return max(self.cols_in_row, default=0)

    @cached_property
    def last_col(self) -> int:
        return max((col for cols in self.cols_in_row.values() for col in cols), default=0)

    def add(self, cell: Cell, entered: Any, shown: Any) -> None:
        self.cols_in_row[cell[0]].append(cell[1])
        formula = _extract_formula_str(entered)
        if formula is None:
            self.typed[cell] = entered
            self.shown[cell] = entered if shown is None else shown
        else:
            self.formulas[cell] = formula
            if shown is not None:
                self.shown[cell] = shown

    def was_left_out(self, row: int, col: int) -> bool:
        """Whether this cell holds something that the limits kept from being read."""
        was_read = row <= MAX_ROWS and col <= MAX_COLS and (self.read_to is None or (row, col) < self.read_to)
        if was_read:
            return False
        cell = self.source._cells.get((row, col))
        return cell is not None and cell.value is not None

    def has_typed_number(self, row: int, col: int) -> bool:
        return _is_number(self.typed.get((row, col)))


@dataclass
class Workbook:
    sheet_count: int
    sheets: dict[str, Sheet]
    has_external_links: bool
    truncated: bool = False

    @property
    def sheet_names(self) -> list[str]:
        return list(self.sheets)

    @property
    def formula_count(self) -> int:
        return sum(len(sheet.formulas) for sheet in self.sheets.values())

    def formulas(self) -> Iterator[tuple[Sheet, Cell, str]]:
        for sheet in self.sheets.values():
            for cell, formula in sheet.formulas.items():
                yield sheet, cell, formula

    @cached_property
    def _references(self) -> dict[tuple[str, Cell], list[Reference]]:
        return {
            (sheet.name, cell): _parse_refs(formula, sheet.name, self.sheets)
            for sheet, cell, formula in self.formulas()
        }

    def references(self, sheet: str, cell: Cell) -> list[Reference]:
        """What the formula in this cell refers to. Nothing if there is no formula."""
        return self._references.get((sheet, cell), [])


def _read_cells(book: Workbook, with_values: Any) -> None:
    cells_left = limits.MAX_CELLS
    for sheet in book.sheets.values():
        entered = sheet.source._cells
        shown = with_values[sheet.name]._cells if sheet.name in with_values.sheetnames else {}
        sheet.read_to = None
        if (sheet.source.max_row or 0) > MAX_ROWS or (sheet.source.max_column or 0) > MAX_COLS:
            book.truncated = True
        for row, col in sorted({*entered, *shown}):
            if row > MAX_ROWS or col > MAX_COLS:
                book.truncated = True
                continue
            entered_value = getattr(entered.get((row, col)), "value", None)
            shown_value = getattr(shown.get((row, col)), "value", None)
            if entered_value is None and shown_value is None:
                continue
            if cells_left == 0:
                book.truncated = True
                sheet.read_to = (row, col)
                return
            cells_left -= 1
            sheet.add((row, col), entered_value, shown_value)


@contextmanager
def opened_workbook(data: bytes) -> Iterator[Workbook]:
    opened: list[Any] = []
    try:
        try:
            opened.append(load_workbook(io.BytesIO(data), data_only=False, keep_links=True))
            opened.append(load_workbook(io.BytesIO(data), data_only=True))
        except MemoryError:
            raise
        except Exception as exc:
            raise ValueError(f"could not read Excel workbook: {exc}") from exc
        with_formulas, with_values = opened
        names = with_formulas.sheetnames
        book = Workbook(
            sheet_count=len(names),
            sheets={name: Sheet(name, with_formulas[name]) for name in names[:MAX_SHEETS]},
            has_external_links=bool(with_formulas._external_links),
            truncated=len(names) > MAX_SHEETS,
        )
        _read_cells(book, with_values)
        yield book
    finally:
        for workbook in opened:
            workbook.close()
