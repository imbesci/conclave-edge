"""Excel (.xlsx) formula and integrity checker.

Checks uploaded or generated workbooks for common spreadsheet mistakes before decisions are made on them:
error values, formulas that break the pattern of their row or column, typed-over numbers inside a block
of formulas, totals that miss adjacent rows or columns, arithmetic referencing empty or text cells,
circular references, links to other workbooks, hidden sheets or rows feeding totals, and stale cached
values where the formula can be safely recalculated.

Reuses the OOXML zip-bomb and XML safety guards from ``uploads.py`` before handing bytes to ``openpyxl``.
"""

from __future__ import annotations

import re

from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED

MAX_WORKBOOK_UNCOMPRESSED = min(MAX_OOXML_UNCOMPRESSED, 30 * 1024 * 1024)


MAX_SHEETS = 30


MAX_ROWS = 5_000


MAX_COLS = 100


MAX_CELLS = 100_000


MAX_FINDINGS = 300


MAX_RANGE_EXPAND = 1_000


EXCEL_ERRORS = frozenset(
    {"#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!", "#NULL!", "#SPILL!", "#CALC!"}
)


_SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}


_DTD_RE = re.compile(rb"<!(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)


_STRING_LIT_RE = re.compile(r'"(?:""|[^"])*"')


_EXT_LINK_RE = re.compile(r"(?:'[^']*\[[^\]]+\][^']*'!|\[[^\]]+\][^!\s,()+\-*/^=<>]*!)")


_REF_RE = re.compile(
    r"(?<![A-Za-z0-9_!\]])"
    r"(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!)?"
    r"(\$?[A-Za-z]{1,3}\$?\d+)"
    r"(?::(\$?[A-Za-z]{1,3}\$?\d+))?"
    r"(?![A-Za-z0-9_(])"
)


_SINGLE_CELL_RE = re.compile(r"^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$")


_AGG_FUNC_RE = re.compile(r"\b(SUM|AVERAGE|SUBTOTAL)\s*\(", re.IGNORECASE)


_SUBTOTAL_RE = re.compile(r"\b(?:SUBTOTAL|AGGREGATE)\s*\(", re.IGNORECASE)


_SUMMARY_START_RE = re.compile(r"^\s*=\s*(?:SUM|SUBTOTAL|AVERAGE|MEDIAN)\s*\(", re.IGNORECASE)


_PURE_FIXED_LINK_RE = re.compile(
    r"^\s*=\s*(?:'(?:[^']|'')+'!|[A-Za-z_][A-Za-z0-9_.]*!)?\$[A-Za-z]{1,3}\$\d+\s*$"
)


_STEP_ONE_FORMULA_RE = re.compile(r"^\s*=\s*(\$?[A-Za-z]{1,3}\$?\d+)\s*\+\s*1\s*$")


_SWITCH_LABEL_RE = re.compile(
    r"\b(switch|flag|toggle|active|case|scenario|include|enable|on/off|1/0)\b", re.IGNORECASE
)


_SAFE_REF_FUNCS = frozenset(
    {
        "IF",
        "IFS",
        "IFERROR",
        "IFNA",
        "ISBLANK",
        "ISTEXT",
        "ISNUMBER",
        "ISERROR",
        "ISNA",
        "LEN",
        "TRIM",
        "CONCAT",
        "CONCATENATE",
        "TEXTJOIN",
        "TEXT",
        "LEFT",
        "RIGHT",
        "MID",
        "FIND",
        "SEARCH",
        "SUBSTITUTE",
        "REPLACE",
        "LOWER",
        "UPPER",
        "PROPER",
        "EXACT",
        "COUNT",
        "COUNTA",
        "COUNTBLANK",
        "COUNTIF",
        "COUNTIFS",
        "SUMIF",
        "SUMIFS",
        "AVERAGEIF",
        "AVERAGEIFS",
        "VLOOKUP",
        "HLOOKUP",
        "XLOOKUP",
        "LOOKUP",
        "INDEX",
        "MATCH",
        "XMATCH",
        "CHOOSE",
        "SWITCH",
        "HYPERLINK",
        "OFFSET",
        "INDIRECT",
        "ROW",
        "COLUMN",
        "ROWS",
        "COLUMNS",
    }
)
