"""Totals that miss a number next to their range, or that include what is hidden."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass

from openpyxl.utils import get_column_letter

from edge_api.office.workbook_check.cells import _coord, _is_number
from edge_api.office.workbook_check.findings import FindingList
from edge_api.office.workbook_check.headings import is_header_row, is_side_of_table, is_top_of_table
from edge_api.office.workbook_check.limits import _SUMMARY_START_RE, MAX_RANGE_EXPAND
from edge_api.office.workbook_check.references import Reference, _iter_agg_calls, _parse_refs
from edge_api.office.workbook_check.workbook import Cell, Sheet, Workbook

_KIND_OF_SUBTOTAL = {9: ("sum", False), 109: ("sum", True), 1: ("average", False), 101: ("average", True)}
_MOST_SHOWN = 5
_MOST_CELLS_ACROSS = 50


@dataclass(frozen=True)
class Total:
    """A SUM, AVERAGE or SUBTOTAL in a formula, with what it adds up."""

    sheet: Sheet
    cell: Cell
    function: str
    kind: str
    skips_hidden_rows: bool
    refs: list[Reference]

    @property
    def label(self) -> str:
        return _coord(*self.cell)


def _kind_of_total(function: str, args: list[str]) -> tuple[str, bool, list[str]] | None:
    """Whether it is a sum or an average, whether it skips hidden rows, and its ranges."""
    if function != "SUBTOTAL":
        return ("sum" if function == "SUM" else "average"), False, args
    try:
        kind, skips_hidden_rows = _KIND_OF_SUBTOTAL[int(args[0].strip())]
    except (ValueError, KeyError, IndexError):
        return None
    return kind, skips_hidden_rows, args[1:]


def _totals_in(book: Workbook, sheet: Sheet, cell: Cell, formula: str) -> Iterator[Total]:
    for function, args in _iter_agg_calls(formula):
        about = _kind_of_total(function, args)
        if about:
            kind, skips_hidden_rows, ranges = about
            refs = [ref for text in ranges for ref in _parse_refs(text, sheet.name, book.sheets)]
            yield Total(sheet, cell, function, kind, skips_hidden_rows, refs)


class NearbyTotals:
    """The ranges of all totals, to see whether another total already includes a number that one misses.

    That is so for a total of the same kind in the same row or column, or beside the range itself.
    """

    def __init__(self, totals: Iterable[Total]) -> None:
        self._ranges: dict[tuple, list[Reference]] = defaultdict(list)
        for total in totals:
            for ref in total.refs:
                if ref.is_range and (ref.is_along_a_row or ref.is_down_a_column):
                    self._add(total, ref)

    def _add(self, total: Total, ref: Reference) -> None:
        row, col = total.cell
        about = (total.sheet.name, total.kind, ref.is_along_a_row)
        self._ranges[(*about, "in row", row)].append(ref)
        self._ranges[(*about, "in column", col)].append(ref)

    def include(self, total: Total, ref: Reference, cell: Cell) -> bool:
        row, col = total.cell
        about = (total.sheet.name, total.kind, ref.is_along_a_row)
        beside_range = (
            (ref.sheet, total.kind, True, "in row", ref.first_row)
            if ref.is_along_a_row
            else (ref.sheet, total.kind, False, "in column", ref.first_col)
        )
        return (
            self._any_covers((*about, "in row", row), ref, cell)
            or self._any_covers((*about, "in column", col), ref, cell)
            or self._any_covers(beside_range, ref, cell)
        )

    def _any_covers(self, place: tuple, ref: Reference, cell: Cell) -> bool:
        return any(
            other.area != ref.area and other.covers(ref.sheet, *cell) for other in self._ranges.get(place, ())
        )


def check_totals(book: Workbook, findings: FindingList) -> None:
    totals = {
        (sheet.name, cell): list(_totals_in(book, sheet, cell, formula))
        for sheet, cell, formula in book.formulas()
    }
    nearby = NearbyTotals(total for found in totals.values() for total in found)
    for sheet, cell, _formula in book.formulas():
        _check_hidden_sheets(book, findings, sheet, cell)
        for total in totals[(sheet.name, cell)]:
            for ref in total.refs:
                if total.function != "AVERAGE" and not total.skips_hidden_rows:
                    _check_hidden_rows_and_columns(book, findings, total, ref)
                if ref.is_range:
                    _check_for_missed_cells(book, findings, total, ref, nearby)


def _check_hidden_sheets(book: Workbook, findings: FindingList, sheet: Sheet, cell: Cell) -> None:
    if sheet.is_hidden:
        return
    used = {ref.sheet for ref in book.references(sheet.name, cell)}
    label = _coord(*cell)
    for name in sorted(name for name in used if book.sheets[name].is_hidden):
        message = f"{label} pulls values from hidden sheet '{name}'."
        findings.add("hidden_in_total", "medium", sheet.name, label, message)


def _counts(sheet: Sheet, row: int, col: int) -> bool:
    """Whether the cell adds something to a total: a number that is not zero, or a formula without a known value."""
    value = sheet.shown.get((row, col))
    if value is None:
        return (row, col) in sheet.formulas
    return _is_number(value) and value != 0


def _shortened(labels: list[str]) -> str:
    return ", ".join(labels[:_MOST_SHOWN]) + ("..." if len(labels) > _MOST_SHOWN else "")


def _check_hidden_rows_and_columns(
    book: Workbook, findings: FindingList, total: Total, ref: Reference
) -> None:
    sheet = book.sheets[ref.sheet]
    rows = range(ref.first_row, ref.last_row + 1)
    cols = range(ref.first_col, ref.last_col + 1)
    hidden_rows = [
        str(row)
        for row in rows[: MAX_RANGE_EXPAND + 1]
        if row in sheet.hidden_rows
        and any(_counts(sheet, row, col) for col in cols[: _MOST_CELLS_ACROSS + 1])
    ]
    hidden_cols = [
        get_column_letter(col)
        for col in cols[: MAX_RANGE_EXPAND + 1]
        if col in sheet.hidden_cols
        and any(_counts(sheet, row, col) for row in rows[: _MOST_CELLS_ACROSS + 1])
    ]
    for what, hidden in (("row(s)", hidden_rows), ("column(s)", hidden_cols)):
        if hidden:
            message = f"{total.label} includes hidden {what} {_shortened(hidden)} in its total."
            findings.add("hidden_in_total", "medium", total.sheet.name, total.label, message)


def _check_for_missed_cells(
    book: Workbook, findings: FindingList, total: Total, ref: Reference, nearby: NearbyTotals
) -> None:
    if ref.is_down_a_column:
        around = CellsAroundRange(book, total, ref).above_and_below()
    elif ref.is_along_a_row:
        around = CellsAroundRange(book, total, ref).left_and_right()
    else:
        return
    all_refs = book.references(total.sheet.name, total.cell)
    missed = [
        _coord(*cell)
        for cell in around
        if not any(other.covers(ref.sheet, *cell) for other in all_refs)
        and not nearby.include(total, ref, cell)
    ]
    if missed:
        verb = "averages" if total.function == "AVERAGE" else "sums"
        message = f"{total.label} {verb} {ref.text}, missing adjacent cell(s) {_shortened(missed)}."
        findings.add("incomplete_total", "high", total.sheet.name, total.label, message)


class CellsAroundRange:
    """The numbers right before and after a range that look like they belong to it."""

    def __init__(self, book: Workbook, total: Total, ref: Reference) -> None:
        self.book = book
        self.total = total
        self.ref = ref
        self.sheet = book.sheets[ref.sheet]

    def above_and_below(self) -> Iterator[Cell]:
        ref = self.ref
        col = ref.first_col
        inside = [(row, col) for row in range(ref.first_row, ref.last_row + 1)]
        formulas = [cell for cell in inside if cell in self.sheet.formulas]
        adds_up_above = any(self._uses_cells_above(cell) for cell in formulas)

        def ends_below(cell: Cell) -> bool:
            return not formulas and cell in self.sheet.formulas

        def ends_above(cell: Cell) -> bool:
            if is_header_row(self.sheet, cell[0]) or is_top_of_table(self.sheet, *cell):
                return True
            if cell not in self.sheet.formulas:
                return False
            return not formulas or (not adds_up_above and self._uses_cells_above(cell))

        yield from self._numbers_until(ends_below, ref.last_row + 1, col, down=1)
        yield from self._numbers_until(ends_above, ref.first_row - 1, col, down=-1)

    def left_and_right(self) -> Iterator[Cell]:
        ref = self.ref
        row = ref.first_row
        formulas = self.sheet.formulas
        are_all_formulas = all((row, col) in formulas for col in range(ref.first_col, ref.last_col + 1))

        def ends_left(cell: Cell) -> bool:
            return is_side_of_table(self.sheet, *cell) or (are_all_formulas and cell not in formulas)

        yield from self._numbers_until(lambda _cell: False, row, ref.last_col + 1, right=1)
        yield from self._numbers_until(ends_left, row, ref.first_col - 1, right=-1)

    def _numbers_until(
        self, ends_at: Callable[[Cell], bool], row: int, col: int, *, down: int = 0, right: int = 0
    ) -> Iterator[Cell]:
        own_cell = self.total.cell if self.total.sheet is self.sheet else None
        while (row, col) != own_cell and self._is_a_number_to_add(row, col) and not ends_at((row, col)):
            yield row, col
            row, col = row + down, col + right

    def _is_a_number_to_add(self, row: int, col: int) -> bool:
        formula = self.sheet.formulas.get((row, col))
        if formula is not None:
            return not _SUMMARY_START_RE.match(formula)
        return self.sheet.has_typed_number(row, col)

    def _uses_cells_above(self, cell: Cell) -> bool:
        """Whether the formula uses a cell higher up in the same column, as a running balance does."""
        row, col = cell
        return any(
            ref.covers_col(self.sheet.name, col) and ref.last_row < row
            for ref in self.book.references(self.sheet.name, cell)
        )
