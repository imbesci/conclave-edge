from __future__ import annotations

from edge_api.office.workbook_check.cells import _coord, _fmt_num, _is_number
from edge_api.office.workbook_check.evaluating import _eval_excel_formula
from edge_api.office.workbook_check.findings import FindingList
from edge_api.office.workbook_check.limits import _SUBTOTAL_RE, MAX_RANGE_EXPAND
from edge_api.office.workbook_check.references import Reference
from edge_api.office.workbook_check.workbook import Workbook


class ShownNumbers:
    """The numbers that the workbook shows, for working out a formula again."""

    def __init__(self, book: Workbook) -> None:
        self.book = book

    def number(self, ref: Reference) -> float | None:
        sheet = self.book.sheets[ref.sheet]
        cell = (ref.first_row, ref.first_col)
        if sheet.was_left_out(*cell):
            return None
        value = sheet.shown.get(cell) if cell in sheet.formulas else sheet.typed.get(cell)
        if cell not in sheet.formulas and value in (None, ""):
            return 0.0
        return float(value) if _is_number(value) else None

    def numbers(self, ref: Reference, *, skip_hidden: bool, subtotal: bool) -> list[float] | None:
        """The numbers in a range. None if one of them is not known, or if a filter decides which ones count."""
        if ref.size > MAX_RANGE_EXPAND:
            return None
        sheet = self.book.sheets[ref.sheet]
        numbers: list[float] = []
        for row in range(ref.first_row, ref.last_row + 1):
            if row in sheet.hidden_rows:
                if subtotal and sheet.is_filtered:
                    return None
                if skip_hidden:
                    continue
            for col in range(ref.first_col, ref.last_col + 1):
                if sheet.was_left_out(row, col):
                    return None
                formula = sheet.formulas.get((row, col))
                value = sheet.typed.get((row, col)) if formula is None else sheet.shown.get((row, col))
                if formula is not None and subtotal and _SUBTOTAL_RE.search(formula):
                    continue
                if _is_number(value):
                    numbers.append(float(value))
                elif formula is not None:
                    return None
        return numbers


def check_stale_values(book: Workbook, findings: FindingList, circular: set[tuple[str, int, int]]) -> None:
    cells = ShownNumbers(book)
    for sheet, cell, formula in book.formulas():
        shown = sheet.shown.get(cell)
        if (sheet.name, *cell) in circular or not _is_number(shown):
            continue
        result = _eval_excel_formula(formula, sheet.name, book.sheets, cells)
        if result is None or abs(result - shown) <= max(1e-6, 1e-4 * max(abs(result), abs(shown))):
            continue
        label = _coord(*cell)
        message = (
            f"{label} shows cached value {_fmt_num(float(shown))}, "
            f"but its formula recalculates to {_fmt_num(result)}."
        )
        findings.add("stale_cached_value", "medium", sheet.name, label, message)
