"""Formulas in review edits: which are allowed, what cells they read, and how a shared one looks in another cell."""

from __future__ import annotations

import re
from bisect import bisect_left

from openpyxl.formula import Tokenizer
from openpyxl.formula.tokenizer import Token
from openpyxl.formula.translate import Translator, TranslatorError
from openpyxl.utils import column_index_from_string, get_column_letter

# Calculations only. Anything that could reach a file, a site or another program is left out, and so is any function
# this list doesn't know.
_ALLOWED = frozenset(
    re.findall(
        r"[A-Z0-9.]+",
        """
        SUM SUMIF SUMIFS SUMPRODUCT AVERAGE AVERAGEIF AVERAGEIFS COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS MIN MAX MINIFS MAXIFS
        MEDIAN MODE LARGE SMALL RANK RANK.EQ PERCENTILE PERCENTILE.INC PERCENTILE.EXC QUARTILE QUARTILE.INC STDEV STDEV.S STDEV.P
        STDEVP VAR VAR.S VAR.P VARP CORREL COVARIANCE.S COVARIANCE.P SLOPE INTERCEPT RSQ FORECAST FORECAST.LINEAR TREND GROWTH LINEST
        NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV
        ROUND ROUNDUP ROUNDDOWN MROUND CEILING CEILING.MATH FLOOR FLOOR.MATH INT TRUNC ABS SIGN SQRT POWER EXP LN LOG LOG10 MOD
        PRODUCT QUOTIENT SUBTOTAL AGGREGATE PI RADIANS SIN COS TAN
        IF IFS IFERROR IFNA AND OR NOT XOR TRUE FALSE SWITCH CHOOSE LET LAMBDA NA
        ISBLANK ISNUMBER ISTEXT ISERROR ISERR ISNA ISLOGICAL ISEVEN ISODD ISFORMULA N T
        VLOOKUP HLOOKUP XLOOKUP LOOKUP INDEX MATCH XMATCH OFFSET ROW ROWS COLUMN COLUMNS TRANSPOSE FILTER SORT SORTBY UNIQUE SEQUENCE
        LEFT RIGHT MID LEN TRIM UPPER LOWER PROPER CLEAN FIND SEARCH SUBSTITUTE REPLACE REPT CONCATENATE CONCAT TEXTJOIN TEXT VALUE
        EXACT CHAR FIXED DOLLAR
        DATE DATEVALUE TODAY NOW YEAR MONTH DAY HOUR MINUTE SECOND TIME WEEKDAY WEEKNUM ISOWEEKNUM EOMONTH EDATE DATEDIF DAYS DAYS360
        YEARFRAC NETWORKDAYS NETWORKDAYS.INTL WORKDAY WORKDAY.INTL
        NPV XNPV IRR XIRR MIRR PV FV PMT IPMT PPMT CUMIPMT CUMPRINC NPER RATE EFFECT NOMINAL SLN DB DDB SYD VDB RRI PDURATION
        PRICE YIELD DURATION MDURATION ACCRINT COUPNUM COUPDAYS DISC INTRATE RECEIVED TBILLPRICE TBILLYIELD
        """,
    )
)
_CELL = r"\$?([A-Z]{1,3})\$?([1-9]\d{0,6})"
_AREA_RE = re.compile(rf"^(?:(?P<sheet>'(?:[^']|'')+'|[^!':]+)!)?(?:{_CELL}(?::{_CELL})?|\$?([A-Z]{{1,3}}):\$?([A-Z]{{1,3}})|\$?(\d+):\$?(\d+))$")
_LAST_ROW, _LAST_COL = 1_048_576, 16_384

Area = tuple[str, int, int, int, int]  # sheet, first row, first column, last row, last column


def _tokens(formula: str) -> list[Token] | None:
    try:
        return Tokenizer(formula).items
    except Exception:  # noqa: BLE001 - the tokenizer raises several types on malformed input
        return None


def problem(formula: str, sheets: set[str], names: set[str]) -> str:
    """Why a formula somebody wants to put in a cell isn't allowed, or an empty string."""
    broken = "The new formula isn't one Excel can read."
    tokens = _tokens(formula)
    if tokens is None or len(formula) > 8_000 or not tokens:
        return broken
    depth = 0
    for t in tokens:
        if t.subtype == Token.OPEN:
            depth += 1
        elif t.subtype == Token.CLOSE:
            depth -= 1
        if depth < 0 or depth > 60:
            return broken
        if t.type == Token.FUNC and t.subtype == Token.OPEN:
            name = re.sub(r"^(_XLFN\.|_XLWS\.)+", "", t.value[:-1].upper())
            if name not in _ALLOWED:
                return f"The new formula uses {name[:40]}, which can't be added here."
        elif t.type == Token.OPERAND and t.subtype == Token.RANGE:
            if re.search(r"[\[\]|\\]|://", t.value):
                return "The new formula refers to another file or a table, which can't be added here."
            area = _AREA_RE.match(t.value.upper())
            if area is None:
                if t.value.upper() not in names and not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", t.value):
                    return broken
                if t.value.upper() not in names and "LET(" not in formula.upper() and "LAMBDA(" not in formula.upper():
                    return f"The new formula uses a name this workbook doesn't have: {t.value[:40]}."
            elif area["sheet"] and _sheet(area["sheet"]) not in {s.upper() for s in sheets}:
                return "The new formula refers to a sheet this workbook doesn't have."
        elif t.type not in (
            Token.OPERAND, Token.FUNC, Token.SEP, Token.PAREN, Token.OP_IN, Token.OP_PRE, Token.OP_POST, Token.WSPACE, Token.ARRAY,
        ):
            return broken
    return broken if depth else ""


def _sheet(text: str) -> str:
    return (text[1:-1].replace("''", "'") if text.startswith("'") else text).upper()


def shifted(formula: str, origin: str, cell: str) -> str:
    """A shared formula as it applies in ``cell``. Raises ValueError when it can't be worked out."""
    try:
        return Translator(formula, origin=origin).translate_formula(cell)
    except (TranslatorError, ValueError, TypeError, IndexError) as exc:
        raise ValueError("formula") from exc


def reads(formula: str, sheet: str) -> list[Area] | None:
    """The cells a formula reads, or None when that isn't certain (names, tables, offsets)."""
    tokens = _tokens(formula)
    if not tokens:
        return None
    out: list[Area] = []
    for t in tokens:
        if t.type == Token.FUNC and t.subtype == Token.OPEN and re.search(r"(INDIRECT|OFFSET)\($", t.value.upper()):
            return None
        if t.type != Token.OPERAND or t.subtype != Token.RANGE:
            continue
        m = _AREA_RE.match(t.value.upper())
        if m is None:
            return None
        where = _sheet(m["sheet"]) if m["sheet"] else sheet.upper()
        c1, r1, c2, r2, only_c1, only_c2, only_r1, only_r2 = m.groups()[1:]
        if c1:
            a, b = column_index_from_string(c1), column_index_from_string(c2 or c1)
            top, bottom = int(r1), int(r2 or r1)
            out.append((where, min(top, bottom), min(a, b), max(top, bottom), max(a, b)))
        elif only_c1:
            a, b = column_index_from_string(only_c1), column_index_from_string(only_c2)
            out.append((where, 1, min(a, b), _LAST_ROW, max(a, b)))
        else:
            out.append((where, min(int(only_r1), int(only_r2)), 1, max(int(only_r1), int(only_r2)), _LAST_COL))
    return out


def split_cell(ref: str) -> tuple[int, int] | None:
    """``C14`` as ``(row, column)``."""
    m = re.fullmatch(_CELL, ref.strip().upper())
    if not m:
        return None
    row, col = int(m[2]), column_index_from_string(m[1])
    return (row, col) if row <= _LAST_ROW and col <= _LAST_COL else None


def cell_name(row: int, col: int) -> str:
    return f"{get_column_letter(col)}{row}"


def stale_cells(formulas: dict[tuple[str, int, int], str], changed: set[tuple[str, int, int]]) -> set[tuple[str, int, int]]:
    """The formula cells whose saved result may be wrong after ``changed`` cells changed, directly or through others."""
    if len(formulas) > 20_000:
        return set(formulas)
    known: dict[tuple[str, int, int], list[Area]] = {}
    stale: set[tuple[str, int, int]] = set()
    for at, formula in formulas.items():
        areas = reads(formula, at[0])
        if areas is None:
            stale.add(at)
        else:
            known[at] = areas

    def by_column(cells: set[tuple[str, int, int]]) -> dict[str, dict[int, list[int]]]:
        out: dict[str, dict[int, list[int]]] = {}
        for s, r, c in cells:
            out.setdefault(s.upper(), {}).setdefault(c, []).append(r)
        for columns in out.values():
            for rows in columns.values():
                rows.sort()
        return out

    def touches(areas: list[Area], cells: dict[str, dict[int, list[int]]]) -> bool:
        for sheet, top, left, bottom, right in areas:
            for col, rows in cells.get(sheet, {}).items():
                if left <= col <= right:
                    at = bisect_left(rows, top)
                    if at < len(rows) and rows[at] <= bottom:
                        return True
        return False

    frontier = by_column(changed | stale)
    for _round in range(60):
        fresh = {at for at, areas in known.items() if at not in stale and touches(areas, frontier)}
        if not fresh:
            return stale
        stale |= fresh
        frontier = by_column(fresh)
    return set(formulas)
