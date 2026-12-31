from __future__ import annotations

import math
import re
from collections.abc import Callable, Container
from typing import Protocol

from edge_api.office.workbook_check.references import Reference, _parse_refs

_TOK_RE = re.compile(
    r"""
    \s*(?:
      (?P<num>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?)
      |(?P<qref>'(?:[^']|'')+'!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)
      |(?P<uref>[A-Za-z_][A-Za-z0-9_.]*!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)
      |(?P<range>\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+)
      |(?P<func>[A-Za-z_][A-Za-z0-9_.]*(?=\s*\())
      |(?P<cell>\$?[A-Za-z]{1,3}\$?\d+)
      |(?P<op>[+\-*/^(),])
      |(?P<bad>.)
    )
    """,
    re.VERBOSE,
)
_REFERENCES = ("cell", "range", "qref", "uref")
_MAX_FORMULA_CHARS = 400


class _CantEval(Exception):
    pass


class CellNumbers(Protocol):
    """Where the evaluator gets its numbers. None means that a value is not known, so neither is the result."""

    def number(self, ref: Reference) -> float | None: ...

    def numbers(self, ref: Reference, *, skip_hidden: bool, subtotal: bool) -> list[float] | None: ...


def _average(numbers: list[float]) -> float:
    if not numbers:
        raise _CantEval
    return sum(numbers) / len(numbers)


_AGGREGATES: dict[str, Callable[[list[float]], float]] = {
    "SUM": sum,
    "AVERAGE": _average,
    "MIN": lambda numbers: min(numbers, default=0.0),
    "MAX": lambda numbers: max(numbers, default=0.0),
    "COUNT": lambda numbers: float(len(numbers)),
}
_SUBTOTALS = {9: "SUM", 1: "AVERAGE", 2: "COUNT", 4: "MAX", 5: "MIN"}


def _whole(number: float) -> int:
    if not float(number).is_integer():
        raise _CantEval
    return int(number)


def _round_like_excel(number: float, digits: float) -> float:
    if abs(digits) > 15:
        raise _CantEval
    shift = 10 ** _whole(digits)
    return math.copysign(math.floor(float(f"{abs(number) * shift:.15g}") + 0.5), number) / shift


def _tokens(expression: str) -> list[tuple[str, str]] | None:
    tokens = [(match.lastgroup or "bad", match.group(0).strip()) for match in _TOK_RE.finditer(expression)]
    return None if any(kind == "bad" for kind, _ in tokens) else tokens


class FormulaEvaluator:
    """Reads arithmetic and aggregates from left to right; each `_read_…` method returns the value of one part."""

    def __init__(
        self, tokens: list[tuple[str, str]], sheet: str, valid_sheets: Container[str], cells: CellNumbers
    ) -> None:
        self.tokens = tokens
        self.sheet = sheet
        self.valid_sheets = valid_sheets
        self.cells = cells
        self.at = 0

    def value(self) -> float:
        result = self._read_sum()
        if self.at != len(self.tokens) or not math.isfinite(result):
            raise _CantEval
        return result

    def _peek(self, ahead: int = 0) -> tuple[str, str]:
        position = self.at + ahead
        return self.tokens[position] if position < len(self.tokens) else ("", "")

    def _take(self, expected: str | None = None) -> str:
        kind, text = self._peek()
        if not kind or (expected is not None and text != expected):
            raise _CantEval
        self.at += 1
        return text

    def _take_one_of(self, *signs: str) -> str | None:
        return self._take() if self._peek()[1] in signs else None

    def _read_sum(self) -> float:
        value = self._read_product()
        while sign := self._take_one_of("+", "-"):
            other = self._read_product()
            value = value + other if sign == "+" else value - other
        return value

    def _read_product(self) -> float:
        value = self._read_power()
        while sign := self._take_one_of("*", "/"):
            other = self._read_power()
            value = value * other if sign == "*" else value / other
        return value

    def _read_power(self) -> float:
        value = self._read_signed()
        if self._take_one_of("^"):
            exponent = self._read_signed()
            if abs(exponent) > 100 or (value < 0 and not float(exponent).is_integer()):
                raise _CantEval
            value = value**exponent
        return value

    def _read_signed(self) -> float:
        sign = self._take_one_of("+", "-")
        if sign:
            value = self._read_signed()
            return -value if sign == "-" else value
        return self._read_single()

    def _read_single(self) -> float:
        kind, text = self._peek()
        if kind == "num":
            self._take()
            return float(text[:-1]) / 100.0 if text.endswith("%") else float(text)
        if text == "(":
            return self._read_in_brackets()
        if kind == "func":
            return self._read_function()
        if kind in _REFERENCES and ":" not in text:
            number = self.cells.number(self._take_reference())
            if number is None:
                raise _CantEval
            return number
        raise _CantEval

    def _read_in_brackets(self) -> float:
        self._take("(")
        value = self._read_sum()
        self._take(")")
        return value

    def _take_reference(self) -> Reference:
        refs = _parse_refs(self._take(), self.sheet, self.valid_sheets)
        if len(refs) != 1:
            raise _CantEval
        return refs[0]

    def _read_function(self) -> float:
        name = self._take().upper()
        if name == "ABS":
            return abs(self._read_in_brackets())
        if name == "ROUND":
            return self._read_round()
        if name == "SUBTOTAL":
            return self._read_subtotal()
        if name not in _AGGREGATES:
            raise _CantEval
        self._take("(")
        numbers: list[float] = []
        if self._peek()[1] != ")":
            numbers += self._read_numbers()
            numbers += self._read_more_numbers()
        self._take(")")
        return _AGGREGATES[name](numbers)

    def _read_round(self) -> float:
        self._take("(")
        value = self._read_sum()
        self._take(",")
        digits = self._read_sum()
        self._take(")")
        return _round_like_excel(value, digits)

    def _read_subtotal(self) -> float:
        self._take("(")
        code = _whole(self._read_sum())
        skip_hidden = code >= 100
        numbers = self._read_more_numbers(skip_hidden=skip_hidden, subtotal=True)
        self._take(")")
        name = _SUBTOTALS.get(code - 100 if skip_hidden else code)
        if name is None:
            raise _CantEval
        return _AGGREGATES[name](numbers)

    def _read_more_numbers(self, **how: bool) -> list[float]:
        numbers: list[float] = []
        while self._take_one_of(","):
            numbers += self._read_numbers(**how)
        return numbers

    def _read_numbers(self, *, skip_hidden: bool = False, subtotal: bool = False) -> list[float]:
        """The numbers of one argument: those in a range, or one that is worked out."""
        if self._peek()[0] not in _REFERENCES or self._peek(1)[1] not in (",", ")"):
            return [self._read_sum()]
        numbers = self.cells.numbers(self._take_reference(), skip_hidden=skip_hidden, subtotal=subtotal)
        if numbers is None:
            raise _CantEval
        return numbers


def _eval_excel_formula(
    formula: str, sheet: str, valid_sheets: Container[str], cells: CellNumbers
) -> float | None:
    """Safely evaluate basic arithmetic and aggregate Excel formulas without ``eval``."""
    expression = formula.lstrip().removeprefix("=").strip()
    if not expression or len(expression) > _MAX_FORMULA_CHARS or '"' in expression or "[" in expression:
        return None
    tokens = _tokens(expression)
    if not tokens:
        return None
    try:
        return FormulaEvaluator(tokens, sheet, valid_sheets, cells).value()
    except (_CantEval, ZeroDivisionError, OverflowError, ValueError):
        return None
