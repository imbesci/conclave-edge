"""Shared Excel workbook safety and institutional style tokens for review grids and scenario calculators.

Untrusted text starting with ``=``, ``+``, ``-``, ``@`` (or leading control whitespace) is always neutralized so Excel
never evaluates user or document text as a formula. Illegal XML control characters are stripped before writing cells.
"""

from __future__ import annotations

import re
from typing import Any

from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

_ILLEGAL_XML_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_FORMULA_TRIGGERS = ("=", "+", "-", "@")

# Shared institutional palette & styles
FONT_FAMILY = "Calibri"
INK = "09090B"
SUB_INK = "52525B"
MUTED_INK = "71717A"
ACCENT_BLUE = "1D4ED8"

HEADER_FILL = PatternFill("solid", fgColor="18181B")
SUBHEADER_FILL = PatternFill("solid", fgColor="F4F4F5")
TOTAL_FILL = PatternFill("solid", fgColor="F4F4F5")
INPUT_FILL = PatternFill("solid", fgColor="FEF9E7")
FLAG_FILL = PatternFill("solid", fgColor="FEF3C7")
CHECK_FLAG_FILL = PatternFill("solid", fgColor="FEE2E2")
ZEBRA_FILL = PatternFill("solid", fgColor="FAFAFA")

_THIN = Side(style="thin", color="E4E4E7")
_MED_TOP = Side(style="medium", color="A1A1AA")
_HEAD_LINE = Side(style="thin", color="D1D5DB")
THIN_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
TOTAL_BORDER = Border(left=_THIN, right=_THIN, top=_MED_TOP, bottom=_THIN)
HEAD_UNDERLINE = Border(bottom=_HEAD_LINE)

FONT_TITLE = Font(name=FONT_FAMILY, size=14, bold=True, color=INK)
FONT_SUB = Font(name=FONT_FAMILY, size=10, color=SUB_INK)
FONT_HEADER = Font(name=FONT_FAMILY, size=10, bold=True, color="FFFFFF")
FONT_BOLD = Font(name=FONT_FAMILY, size=10, bold=True, color=INK)
FONT_BODY = Font(name=FONT_FAMILY, size=10, color=INK)
FONT_LINK = Font(name=FONT_FAMILY, size=10, color=ACCENT_BLUE, underline="single")
FONT_INPUT = Font(name=FONT_FAMILY, size=10, color=ACCENT_BLUE)
FONT_MUTED = Font(name=FONT_FAMILY, size=10, italic=True, color=MUTED_INK)
FONT_FLAG = Font(name=FONT_FAMILY, size=10, color="92400E")
FONT_CHECK_FLAG = Font(name=FONT_FAMILY, size=10, color="991B1B")


def clean_excel_text(value: Any, *, max_len: int = 32_000) -> str:
    """Strip illegal XML 1.0 control characters and cap length."""
    raw = _ILLEGAL_XML_CHARS.sub(" ", str(value or ""))
    if len(raw) > max_len:
        raw = raw[: max_len - 1] + "…"
    return raw


def needs_formula_escape(text: str) -> bool:
    """True when ``text`` could be interpreted as a spreadsheet formula."""
    stripped = text.lstrip(" \t\r\n")
    return stripped.startswith(_FORMULA_TRIGGERS) or text.startswith(("\t", "\r", "\n"))


def safe_excel_text(value: Any, *, max_len: int = 32_000) -> str:
    """Clean illegal XML control chars and neutralize formula-triggering prefixes (`=`, `+`, `-`, `@`)."""
    raw = clean_excel_text(value, max_len=max_len)
    if needs_formula_escape(raw):
        return "'" + raw
    return raw


def write_text_cell(cell, text: Any, *, quote_prefix: bool = False, max_len: int = 32_000) -> None:
    """Write a text cell explicitly as ``data_type='s'``, neutralizing formula triggers.

    With ``quote_prefix=True`` the cell keeps its display text and sets Excel's ``quotePrefix`` flag when formula-like;
    otherwise it prefixes a leading apostrophe via ``safe_excel_text``.
    """
    if quote_prefix:
        cleaned = clean_excel_text(text, max_len=max_len)
        cell.value = cleaned
        cell.data_type = "s"
        cell.quotePrefix = needs_formula_escape(cleaned)
    else:
        cell.value = safe_excel_text(text, max_len=max_len)
        cell.data_type = "s"


def set_col_widths(ws, widths: dict[int, float], *, min_w: float = 10, max_w: float = 60) -> None:
    for col_idx, w in widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = max(min_w, min(w, max_w))


ALIGN_TOP_WRAP = Alignment(wrap_text=True, vertical="top")
ALIGN_TOP_LEFT = Alignment(horizontal="left", vertical="top")
ALIGN_TOP_RIGHT = Alignment(horizontal="right", vertical="top")
