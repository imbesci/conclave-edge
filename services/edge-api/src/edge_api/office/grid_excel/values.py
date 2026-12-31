"""Build an institutional Excel workbook from a review grid's exported data.

Includes four sheets:
- Summary: per-column live Excel formulas (counts, Not stated, COUNTIF flags, AVERAGE/MIN/MAX/SUM for numbers,
  Yes/No counts, earliest/latest dates) that recalculate when any cell in Answers or Flags changes.
- Answers: typed values with Excel number/date formats, frozen File column and header row, flag fills, per-row
  live flag counts, and internal hyperlinks (`#Sources!A<row>`) to each answer's source row.
- Sources: the quoted passages, page/sheet/cell locations, confidence, flags, and person corrections.
- Flags: matching row×column grid of flag reasons, powering live COUNTIF formulas on Summary and Answers.

Untrusted text starting with `=`, `+`, `-`, `@` (or control characters) is neutralized so it never becomes a formula.
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from edge_api.office.excel_common import clean_excel_text


def _decimals(values: list[Any], least: int) -> int:
    """Enough decimals to show every figure as it was read, up to four."""
    nums = [v for v in values if isinstance(v, (int, float)) and not isinstance(v, bool)]
    return max([least, *(len(f"{v:.4f}".rstrip("0").partition(".")[2]) for v in nums)])


def _number_format(unit: str, values: list[Any] = (), least: int = 0) -> str:
    """Excel number format for a column's stored numeric unit (core stores % as e.g. 4.5, not 0.045)."""

    def digits(usual: int) -> str:
        d = _decimals(values, max(usual, least))
        return "0." + "0" * d if d else "0"

    u = " ".join(clean_excel_text(unit, max_len=20).split())
    if not u:
        return f"#,##{digits(0)}"
    low = u.casefold().replace(" ", "")
    if low in ("%", "percent", "pct"):
        return f'{digits(2)}"%"'
    if low in ("bps", "bp", "basispoints"):
        return f'#,##{digits(0)}" bps"'
    if low in ("x", "times"):
        return f'{digits(2)}"x"'
    if u[0] in "$€£¥":
        sym = u[0]
        rest = u[1:].strip().replace('"', "")
        return f'"{sym}"#,##{digits(1)}"{rest}"' if rest else f'"{sym}"#,##{digits(2)}'
    clean_unit = u.replace('"', "")
    return f'#,##{digits(0)}" {clean_unit}"'


def _parse_iso_date(val: Any) -> dt.date | None:
    if not isinstance(val, str):
        return None
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", val.strip())
    if not m:
        return None
    try:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def _source_location(src: dict[str, Any]) -> str:
    if src.get("cell"):
        return f"{src['sheet']}!{src['cell']}" if src.get("sheet") else str(src["cell"])
    if src.get("page"):
        return f"Page {src['page']}"
    return str(src.get("sheet") or "")
