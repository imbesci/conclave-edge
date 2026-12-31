from __future__ import annotations

import re

from edge_api.office.office_xml import find_spans
from edge_api.office.xlsx_review.numbers import _parse_number_raw, _to_serial, parse_number
from edge_api.office.xlsx_review.workbook import Cell, Sheet, Style, Workbook

_FIGURE_RE = re.compile(
    r"\(?[+-]?[$\u20ac\u00a3]?(?!0\d)(?:\d{1,3}(?:,\d{3})+|\d{1,15})?(?:\.\d{1,15})?%?\)?"
)


def _is_figure(cell: Cell, entry: str) -> bool:
    """Whether a figure typed over text is a number now ("TBD" becomes 42.5), or still text (an ID such as "00123")."""
    return bool(_FIGURE_RE.fullmatch(entry)) and not _parse_number_raw(cell.value)[0]


def _unfit(book: Workbook, sheet: Sheet, at: tuple[int, int], cell: Cell | None, entry: str) -> str:
    """Why ``entry`` can't stand in a cell of this kind, or an empty string. Stored as text, it would drop out of every sum."""
    above = sheet.cells.get((at[0] - 1, at[1]))
    like = cell or above
    style, kind = book.style(like.node) if like else Style(), cell.kind if cell else "empty"
    if style.text:
        return ""
    if kind == "date" or (style.dated and (kind != "text" or re.search(r"\d", entry))):
        if _to_serial(entry, book.epoch) is None:
            return "This cell holds a date. Write it like 2026-05-15 or 15 May 2026, so that day and month can't be mixed up."
        return ""
    if kind == "text":
        return ""
    looks_num, parsed = _parse_number_raw(entry)
    if looks_num and parsed is None:
        return "This number is too large for an Excel cell."
    if kind != "number":
        return ""
    if parsed is None:
        return "This cell holds a number. Write a plain figure such as 4200000 or 2.5%, without words or units like m or bps."
    held, percent = parse_number(cell.value), entry.rstrip(" )").endswith("%")
    if percent and not style.percent and held is not None and abs(held) >= 1:
        return "This cell holds a plain number, not a percentage. Write the figure without the % sign."
    if style.percent and not percent and abs(parsed) >= 1 and not (held is not None and abs(held) >= 1):
        return "This cell shows a percentage. Write the figure with a % sign."
    return ""


def _matches(cell: Cell | None, old: str) -> tuple[int, int] | None:
    """Where in the cell's entry the old text is: all of it, or one stretch of a longer text."""
    entry = cell.text if cell else ""
    if not old.strip():
        return (0, 0) if not entry.strip() else None
    if entry.strip() == old.strip():
        return (0, len(entry))
    if cell and not cell.formula and cell.kind in ("number", "date"):
        typed, held = parse_number(old), parse_number(entry)
        same = typed is not None and held is not None and abs(typed - held) <= 1e-9 * max(1.0, abs(held))
        return (0, len(entry)) if same else None
    if cell and cell.value and cell.value.strip() == old.strip():
        return (0, len(entry))
    spans = find_spans(entry, old)
    return spans[0] if len(spans) == 1 else None
