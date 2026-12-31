from __future__ import annotations

import math
import re
import zipfile
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from edge_api.uploads.xml_stream import _iter_zip_xml

_XLSX_FMT_NUMBER = 0


_XLSX_FMT_DATE = 1


_XLSX_FMT_DATETIME = 2


_XLSX_FMT_TIME = 3


_XLSX_FMT_DURATION = 4


_XLSX_FMT_PERCENT = 5


_XLSX_DEFAULT_FMT = (_XLSX_FMT_NUMBER, 0, 0)


_XLSX_DATE_FMT_IDS = frozenset({14, 15, 16, 17, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58})


_XLSX_TIME_FMT_IDS = frozenset({18, 19, 20, 21, 32, 33, 34, 35, 45, 47})


_XLSX_FMT_LITERAL_RE = re.compile(r'"[^"]*"|\\.|_.|\*.')


_XLSX_FMT_DURATION_RE = re.compile(r"\[[hms]+\]", re.IGNORECASE)


_XLSX_FMT_BRACKET_RE = re.compile(r"\[[^\]]*\]")


_XLSX_FMT_DEC_RE = re.compile(r"\.([0#?]+)")


_EXCEL_1900_ORD = date(1899, 12, 30).toordinal()


_EXCEL_1904_ORD = date(1904, 1, 1).toordinal()


_DEC_QUANTS = tuple(Decimal(1) if d == 0 else Decimal("0." + "0" * (d - 1) + "1") for d in range(11))


def _classify_xlsx_format_code(code: str) -> tuple[int, int, int]:
    """Classify an Excel number format code into date/datetime/time/duration/percent/number."""
    cleaned = _XLSX_FMT_LITERAL_RE.sub("", code).split(";", 1)[0]
    has_duration = bool(_XLSX_FMT_DURATION_RE.search(cleaned))
    plain = _XLSX_FMT_BRACKET_RE.sub("", cleaned).lower()
    if "%" in plain:
        m = _XLSX_FMT_DEC_RE.search(plain)
        if m:
            frac = m.group(1)
            return (_XLSX_FMT_PERCENT, frac.count("0"), min(len(frac), 10))
        return (_XLSX_FMT_PERCENT, 0, 0)
    has_time = has_duration or "h" in plain or "s" in plain or "am/pm" in plain or "a/p" in plain
    has_date = (
        "y" in plain
        or "d" in plain
        or ("m" in plain and not has_time and "#" not in plain and "0" not in plain)
    )
    if has_date and has_time:
        return (_XLSX_FMT_DATETIME, 0, 0)
    if has_date:
        return (_XLSX_FMT_DATE, 0, 0)
    if has_time:
        return (_XLSX_FMT_DURATION if has_duration else _XLSX_FMT_TIME, 0, 0)
    return _XLSX_DEFAULT_FMT


def _classify_xlsx_numfmt(num_fmt_id: int, custom_fmts: dict[int, str]) -> tuple[int, int, int]:
    if num_fmt_id in custom_fmts:
        return _classify_xlsx_format_code(custom_fmts[num_fmt_id])
    if num_fmt_id == 9:
        return (_XLSX_FMT_PERCENT, 0, 0)
    if num_fmt_id == 10:
        return (_XLSX_FMT_PERCENT, 2, 2)
    if num_fmt_id == 22:
        return (_XLSX_FMT_DATETIME, 0, 0)
    if num_fmt_id == 46:
        return (_XLSX_FMT_DURATION, 0, 0)
    if num_fmt_id in _XLSX_DATE_FMT_IDS:
        return (_XLSX_FMT_DATE, 0, 0)
    if num_fmt_id in _XLSX_TIME_FMT_IDS:
        return (_XLSX_FMT_TIME, 0, 0)
    return _XLSX_DEFAULT_FMT


def _read_xlsx_styles(zf: zipfile.ZipFile, budget: list[int]) -> dict[str, tuple[int, int, int]]:
    """Stream ``xl/styles.xml`` and return a map from ``cellXfs`` string index to non-default format specs."""
    custom_fmts: dict[int, str] = {}
    style_xfs: list[int] = []
    raw_cell_xfs: list[tuple[int | None, int | None, bool]] = []
    in_style_xfs = False
    in_cell_xfs = False

    for event, tag, attrs, _txt in _iter_zip_xml(zf, "xl/styles.xml", budget, "XLSX", text_tags=frozenset()):
        if event == "start":
            if tag == "numFmt":
                nf_id = attrs.get("numFmtId", "")
                if nf_id.isdigit():
                    custom_fmts[int(nf_id)] = attrs.get("formatCode", "")
            elif tag == "cellStyleXfs":
                in_style_xfs = True
            elif tag == "cellXfs":
                in_cell_xfs = True
            elif tag == "xf":
                nf_str = attrs.get("numFmtId")
                nf_val = int(nf_str) if nf_str is not None and nf_str.isdigit() else None
                if in_style_xfs:
                    style_xfs.append(nf_val or 0)
                elif in_cell_xfs:
                    xf_str = attrs.get("xfId")
                    xf_val = int(xf_str) if xf_str is not None and xf_str.isdigit() else None
                    apply_nf = attrs.get("applyNumberFormat", "").lower() not in ("0", "false")
                    raw_cell_xfs.append((nf_val, xf_val, apply_nf))
        else:
            if tag == "cellStyleXfs":
                in_style_xfs = False
            elif tag == "cellXfs":
                in_cell_xfs = False

    resolved: dict[str, tuple[int, int, int]] = {}
    for idx, (nf_val, xf_val, apply_nf) in enumerate(raw_cell_xfs):
        if (not apply_nf or nf_val is None) and xf_val is not None and xf_val < len(style_xfs):
            eff_id = style_xfs[xf_val]
        else:
            eff_id = nf_val or 0
        fmt = _classify_xlsx_numfmt(eff_id, custom_fmts)
        if fmt != _XLSX_DEFAULT_FMT:
            resolved[str(idx)] = fmt
    return resolved


def _serial_to_date(day_int: int, date1904: bool) -> date | None:
    if date1904:
        if 0 <= day_int <= 2_957_003:
            return date.fromordinal(_EXCEL_1904_ORD + day_int)
        return None
    if day_int == 60:
        return date(1900, 2, 28)
    if 1 <= day_int < 60:
        return date.fromordinal(_EXCEL_1900_ORD + 1 + day_int)
    if 61 <= day_int <= 2_958_465:
        return date.fromordinal(_EXCEL_1900_ORD + day_int)
    return None


def _clean_xlsx_number(raw: str) -> str:
    if not raw:
        return raw
    if raw.isdigit() or (len(raw) > 1 and raw[0] == "-" and raw[1:].isdigit()):
        return raw
    try:
        num = float(raw)
    except ValueError:
        return raw
    if not math.isfinite(num):
        return raw
    if num == 0:
        return "0"
    return f"{num:.15g}"


def _format_xlsx_numeric(raw: str, fmt: tuple[int, int, int] | None, date1904: bool) -> str:
    if not raw:
        return raw
    if fmt is None:
        return _clean_xlsx_number(raw)
    try:
        num = float(raw)
    except ValueError:
        return raw
    if not math.isfinite(num):
        return raw
    kind, min_d, max_d = fmt
    if kind == _XLSX_FMT_DATE:
        d = _serial_to_date(math.floor(num + 1e-9), date1904)
        return d.isoformat() if d is not None else _clean_xlsx_number(raw)
    if kind == _XLSX_FMT_DATETIME:
        day_int = math.floor(num)
        secs = round((num - day_int) * 86400)
        if secs >= 86400:
            day_int += 1
            secs -= 86400
        d = _serial_to_date(day_int, date1904)
        if d is None:
            return _clean_xlsx_number(raw)
        hh, rem = divmod(secs, 3600)
        mm, ss = divmod(rem, 60)
        return f"{d.isoformat()}T{hh:02d}:{mm:02d}:{ss:02d}"
    if kind == _XLSX_FMT_TIME:
        total_secs = round((num % 1.0) * 86400) % 86400
        hh, rem = divmod(total_secs, 3600)
        return f"{hh:02d}:{rem // 60:02d}"
    if kind == _XLSX_FMT_DURATION:
        total_secs = round(num * 86400)
        sign = "-" if total_secs < 0 else ""
        hh, rem = divmod(abs(total_secs), 3600)
        return f"{sign}{hh:02d}:{rem // 60:02d}"
    if kind == _XLSX_FMT_PERCENT:
        try:
            pct = Decimal(0) if num == 0 else Decimal(f"{num:.15g}") * 100
            quant = _DEC_QUANTS[max_d]
            q = pct.quantize(quant, rounding=ROUND_HALF_UP)
            if q == 0:
                q = Decimal(0).quantize(quant)
            s = f"{q:f}"
            if min_d < max_d and "." in s:
                head, tail = s.split(".", 1)
                tail = tail.rstrip("0")
                if len(tail) < min_d:
                    tail = tail.ljust(min_d, "0")
                s = f"{head}.{tail}" if tail else head
            return s + "%"
        except InvalidOperation:
            return _clean_xlsx_number(raw)
    return _clean_xlsx_number(raw)
