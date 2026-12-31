from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta

_MAX_EXCEL_NUMBER = 1e308


def _from_serial(v: str, epoch: date) -> str:
    try:
        num = float(v)
        if not math.isfinite(num):
            return ""
        return (epoch + timedelta(days=int(num))).isoformat()
    except (ValueError, OverflowError):
        return ""


def _to_serial(text: str, epoch: date) -> int | None:
    for pattern in ("%Y-%m-%d", "%d %b %Y", "%d %B %Y", "%b %d, %Y", "%B %d, %Y"):
        try:
            days = (datetime.strptime(text.strip(), pattern).date() - epoch).days
            return days if days >= 0 else None
        except ValueError:
            continue
    return None


def _parse_number_raw(text: str) -> tuple[bool, float | None]:
    """``(looks like a number, finite value within Excel's range or None)``."""
    plain = re.sub(r"[,\s$\u20ac\u00a3]", "", text)
    negative = plain.startswith("(") and plain.endswith(")")
    plain = plain[1:-1] if negative else plain
    m = re.fullmatch(r"([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d{1,3})?)(%|x)?", plain)
    if not m:
        return False, None
    value = float(m[1]) / (100 if m[2] == "%" else 1)
    if not math.isfinite(value) or abs(value) >= _MAX_EXCEL_NUMBER:
        return True, None
    return True, (-value if negative else value)


def parse_number(text: str) -> float | None:
    """A typed figure as a number: ``1,250``, ``$4.2``, ``(3.1)``, ``18%``, ``4.8x``."""
    return _parse_number_raw(text)[1]
