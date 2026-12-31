"""Arithmetic with cells that are empty or hold text."""

from __future__ import annotations

import re
from collections.abc import Iterator

from edge_api.office.workbook_check.cells import _coord, _strip_strings
from edge_api.office.workbook_check.findings import FindingList
from edge_api.office.workbook_check.limits import _REF_RE, _SAFE_REF_FUNCS, EXCEL_ERRORS
from edge_api.office.workbook_check.references import Reference, _parse_refs, blank_out_links
from edge_api.office.workbook_check.workbook import Sheet, Workbook

_SIGNS = tuple("+-*/^")
_OPENING_FUNCTION_RE = re.compile(r"([A-Za-z_][A-Za-z0-9_.]*)\s*$")


def _is_inside_safe_function(formula: str, end: int) -> bool:
    """Whether a function that can take text or an empty cell is still open at `end`."""
    closed = 0
    for at in range(end - 1, -1, -1):
        if formula[at] == ")":
            closed += 1
        elif formula[at] == "(" and closed:
            closed -= 1
        elif formula[at] == "(":
            function = _OPENING_FUNCTION_RE.search(formula[:at])
            if function and function.group(1).upper() in _SAFE_REF_FUNCS:
                return True
    return False


def _cells_in_arithmetic(book: Workbook, sheet: Sheet, formula: str) -> Iterator[Reference]:
    cleaned = blank_out_links(_strip_strings(formula))
    if not any(sign in cleaned[1:] for sign in _SIGNS):
        return
    for match in _REF_RE.finditer(cleaned):
        before = cleaned[: match.start()].rstrip()
        after = cleaned[match.end() :].lstrip()
        if not before.endswith(_SIGNS) and not after.startswith(_SIGNS):
            continue
        refs = _parse_refs(match.group(0), sheet.name, book.sheets)
        if refs and not refs[0].is_range and not _is_inside_safe_function(cleaned, match.start()):
            yield refs[0]


def _what_is_wrong(
    sheet: Sheet, cell: tuple[int, int], formula_cell: str, label: str
) -> tuple[str, str] | None:
    """How bad it is that the value is no number, and the message for it."""
    is_formula = cell in sheet.formulas
    value = sheet.shown.get(cell) if is_formula else sheet.typed.get(cell)
    text = value.strip() if isinstance(value, str) else ""
    if text and text.upper() not in EXCEL_ERRORS:
        verb = "evaluates to" if is_formula else "contains"
        return "medium", f"{formula_cell} uses {label} in arithmetic, but {label} {verb} text."
    if not is_formula and not text and (value is None or isinstance(value, str)):
        return "low", f"{formula_cell} references empty cell {label}."
    return None


def check_arithmetic(book: Workbook, findings: FindingList) -> None:
    for sheet, cell, formula in book.formulas():
        formula_cell = _coord(*cell)
        for ref in _cells_in_arithmetic(book, sheet, formula):
            other = book.sheets[ref.sheet]
            used = (ref.first_row, ref.first_col)
            if other.was_left_out(*used):
                continue
            label = _coord(*used) if other is sheet else f"{other.name}!{_coord(*used)}"
            problem = _what_is_wrong(other, used, formula_cell, label)
            if problem:
                severity, message = problem
                findings.add("empty_or_text_ref", severity, sheet.name, formula_cell, message)
