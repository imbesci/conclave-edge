from __future__ import annotations

import re
from collections.abc import Container
from typing import NamedTuple

from openpyxl.utils import get_column_letter

from edge_api.office.workbook_check.cells import _parse_cell_ref, _strip_strings
from edge_api.office.workbook_check.limits import _AGG_FUNC_RE, _EXT_LINK_RE, _REF_RE


class Reference(NamedTuple):
    """A cell or a range that a formula refers to. `text` is how the formula writes it."""

    sheet: str
    first_row: int
    first_col: int
    last_row: int
    last_col: int
    text: str = ""

    @property
    def area(self) -> tuple[str, int, int, int, int]:
        return self[:5]

    @property
    def is_range(self) -> bool:
        return ":" in self.text

    @property
    def is_down_a_column(self) -> bool:
        return self.first_col == self.last_col and self.last_row > self.first_row

    @property
    def is_along_a_row(self) -> bool:
        return self.first_row == self.last_row and self.last_col > self.first_col

    @property
    def size(self) -> int:
        return (self.last_row - self.first_row + 1) * (self.last_col - self.first_col + 1)

    def covers_row(self, sheet: str, row: int) -> bool:
        return self.sheet == sheet and self.first_row <= row <= self.last_row

    def covers_col(self, sheet: str, col: int) -> bool:
        return self.sheet == sheet and self.first_col <= col <= self.last_col

    def covers(self, sheet: str, row: int, col: int) -> bool:
        return self.covers_row(sheet, row) and self.covers_col(sheet, col)


def blank_out_links(formula: str) -> str:
    """The formula with links to other workbooks replaced by as many spaces."""
    return _EXT_LINK_RE.sub(lambda m: " " * len(m.group(0)), formula)


def _r1c1_signature(formula: str, row: int, col: int) -> str:
    """Normalize a formula into an R1C1-relative pattern so shifted copies share one signature."""
    stripped = _strip_strings(formula)

    def repl(m: re.Match[str]) -> str:
        q_sheet, u_sheet, start_tok, end_tok = m.groups()
        prefix = ""
        if q_sheet is not None:
            prefix = f"'{q_sheet}'!"
        elif u_sheet is not None:
            prefix = f"{u_sheet}!"

        def norm_one(tok: str) -> str:
            parsed = _parse_cell_ref(tok)
            if not parsed:
                return tok.upper()
            abs_c, c, abs_r, r = parsed
            c_part = f"${get_column_letter(c)}" if abs_c else f"C[{c - col:+d}]"
            r_part = f"${r}" if abs_r else f"R[{r - row:+d}]"
            return f"{r_part}{c_part}"

        if end_tok:
            return f"{prefix}{norm_one(start_tok)}:{norm_one(end_tok)}"
        return f"{prefix}{norm_one(start_tok)}"

    out = _REF_RE.sub(repl, stripped)
    return re.sub(r"\s+", "", out).upper()


def _parse_refs(formula: str, default_sheet: str, valid_sheets: Container[str]) -> list[Reference]:
    """Return every valid cell or range reference to a sheet of this workbook."""
    refs: list[Reference] = []
    for match in _REF_RE.finditer(blank_out_links(_strip_strings(formula))):
        quoted_sheet, plain_sheet, first, last = match.groups()
        sheet = quoted_sheet.replace("''", "'") if quoted_sheet is not None else plain_sheet or default_sheet
        start = _parse_cell_ref(first)
        end = _parse_cell_ref(last) if last else start
        if sheet not in valid_sheets or not start or not end:
            continue
        cols = sorted((start[1], end[1]))
        rows = sorted((start[3], end[3]))
        refs.append(Reference(sheet, rows[0], cols[0], rows[1], cols[1], match.group(0)))
    return refs


def _split_top_level_args(text: str) -> list[str]:
    masked = _strip_strings(text)
    args: list[str] = []
    depth = 0
    start = 0
    for at, char in enumerate(masked):
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)
        elif char == "," and depth == 0:
            args.append(text[start:at].strip())
            start = at + 1
    last = text[start:].strip()
    return [*args, last] if last else args


def _iter_agg_calls(formula: str) -> list[tuple[str, list[str]]]:
    """Find ``SUM(...)``, ``AVERAGE(...)`` and ``SUBTOTAL(...)`` calls with their top-level arguments."""
    cleaned = _strip_strings(formula)
    calls: list[tuple[str, list[str]]] = []
    for m in _AGG_FUNC_RE.finditer(cleaned):
        func = m.group(1).upper()
        pos = m.end()
        depth = 1
        while pos < len(cleaned) and depth > 0:
            if cleaned[pos] == "(":
                depth += 1
            elif cleaned[pos] == ")":
                depth -= 1
            pos += 1
        if depth == 0:
            inner = formula[m.end() : pos - 1]
            calls.append((func, _split_top_level_args(inner)))
    return calls
