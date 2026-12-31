from __future__ import annotations

import math
from typing import Any

from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.formula import ArrayFormula

from edge_api.office.workbook_check.limits import (
    _DTD_RE,
    _SINGLE_CELL_RE,
    _STRING_LIT_RE,
    MAX_WORKBOOK_UNCOMPRESSED,
)
from edge_api.uploads.archives import _open_ooxml_zip, _read_zip_member_bounded
from edge_api.uploads.limits import MAX_UPLOAD_BYTES


def _preflight_ooxml(data: bytes) -> None:
    """Validate zip structure, actual decompressed byte budget, and absence of DTD/XXE before openpyxl reads."""
    if not data:
        raise ValueError("workbook file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"workbook exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    zf = _open_ooxml_zip(data, "XLSX")
    budget = [MAX_WORKBOOK_UNCOMPRESSED]
    try:
        with zf:
            for name in zf.namelist():
                raw = _read_zip_member_bounded(zf, name, budget, "XLSX")
                if name.lower().endswith((".xml", ".rels")) and _DTD_RE.search(raw):
                    raise ValueError("unsafe XML in XLSX archive: DTD/entity declarations are forbidden")
    except (ValueError, MemoryError):
        raise
    except Exception as exc:
        raise ValueError(f"corrupt or unsupported XLSX archive: {exc}") from exc


def _coord(row: int, col: int) -> str:
    return f"{get_column_letter(col)}{row}"


def _parse_cell_ref(token: str) -> tuple[bool, int, bool, int] | None:
    m = _SINGLE_CELL_RE.match(token)
    if not m:
        return None
    abs_c, col_str, abs_r, row_str = m.groups()
    try:
        col = column_index_from_string(col_str.upper())
        row = int(row_str)
    except ValueError:
        return None
    if row < 1 or row > 1_048_576 or col < 1 or col > 16_384:
        return None
    return bool(abs_c), col, bool(abs_r), row


def _strip_strings(formula: str) -> str:
    return _STRING_LIT_RE.sub(lambda m: " " * len(m.group(0)), formula)


def _extract_formula_str(value: Any) -> str | None:
    if isinstance(value, ArrayFormula):
        txt = value.text
        return txt if isinstance(txt, str) and txt.startswith("=") else None
    if isinstance(value, str) and value.startswith("="):
        return value
    return None


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _is_year_header(val: Any) -> bool:
    return _is_number(val) and float(val).is_integer() and 1990 <= int(val) <= 2100


def _fmt_num(v: float) -> str:
    if abs(v - round(v)) < 1e-9 and abs(v) < 1e15:
        return f"{round(v):,}"
    return f"{v:,.4g}" if abs(v) < 1e-2 or abs(v) >= 1e9 else f"{v:,.2f}".rstrip("0").rstrip(".")
