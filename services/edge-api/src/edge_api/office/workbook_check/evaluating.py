from __future__ import annotations

import math
import re

from edge_api.office.workbook_check.references import _parse_refs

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


_EVAL_FUNCS = frozenset({"SUM", "AVERAGE", "MIN", "MAX", "COUNT", "ABS", "ROUND", "SUBTOTAL"})


class _CantEval(Exception):
    pass


def _eval_excel_formula(
    formula: str,
    sheet: str,
    valid_sheets: set[str],
    get_cell_num,
    get_range_nums,
) -> float | None:
    """Safely evaluate basic arithmetic and aggregate Excel formulas without ``eval``."""
    expr = formula.lstrip()
    if not expr.startswith("="):
        return None
    expr = expr[1:].strip()
    if not expr or len(expr) > 400 or '"' in expr or "[" in expr:
        return None

    tokens: list[tuple[str, str]] = []
    for m in _TOK_RE.finditer(expr):
        kind = m.lastgroup
        if not kind or kind == "bad":
            return None
        tokens.append((kind, m.group(kind)))
    if not tokens:
        return None

    pos = 0

    def peek() -> tuple[str, str] | None:
        return tokens[pos] if pos < len(tokens) else None

    def take(expected: str | None = None) -> tuple[str, str]:
        nonlocal pos
        if pos >= len(tokens):
            raise _CantEval
        tok = tokens[pos]
        if expected is not None and tok[1] != expected:
            raise _CantEval
        pos += 1
        return tok

    def parse_ref_token(raw: str) -> tuple[str, int, int, int, int]:
        parsed = _parse_refs(raw, sheet, valid_sheets)
        if len(parsed) != 1:
            raise _CantEval
        s, r1, c1, r2, c2, _ = parsed[0]
        return s, r1, c1, r2, c2

    def parse_expr() -> float:
        val = parse_term()
        while (t := peek()) and t[0] == "op" and t[1] in ("+", "-"):
            op = take()[1]
            rhs = parse_term()
            val = val + rhs if op == "+" else val - rhs
        return val

    def parse_term() -> float:
        val = parse_power()
        while (t := peek()) and t[0] == "op" and t[1] in ("*", "/"):
            op = take()[1]
            rhs = parse_power()
            if op == "/":
                if rhs == 0:
                    raise _CantEval
                val = val / rhs
            else:
                val = val * rhs
        return val

    def parse_power() -> float:
        val = parse_unary()
        if (t := peek()) and t[0] == "op" and t[1] == "^":
            take()
            exp = parse_unary()
            if abs(exp) > 100 or (val < 0 and not float(exp).is_integer()):
                raise _CantEval
            val = val**exp
        return val

    def parse_unary() -> float:
        if (t := peek()) and t[0] == "op" and t[1] in ("+", "-"):
            op = take()[1]
            v = parse_unary()
            return -v if op == "-" else v
        return parse_atom()

    def parse_func_arg(skip_hidden: bool = False, subtotal: bool = False) -> list[float]:
        t = peek()
        nxt = tokens[pos + 1] if pos + 1 < len(tokens) else None
        if t and t[0] in ("range", "qref", "uref") and ":" in t[1] and nxt and nxt[1] in (",", ")"):
            take()
            s, r1, c1, r2, c2 = parse_ref_token(t[1])
            nums = get_range_nums(s, r1, c1, r2, c2, skip_hidden=skip_hidden, subtotal=subtotal)
            if nums is None:
                raise _CantEval
            return nums
        if t and t[0] in ("cell", "qref", "uref") and ":" not in t[1] and nxt and nxt[1] in (",", ")"):
            take()
            nums = get_range_nums(*parse_ref_token(t[1]), skip_hidden=skip_hidden, subtotal=subtotal)
            if nums is None:
                raise _CantEval
            return nums
        return [parse_expr()]

    def parse_atom() -> float:
        t = peek()
        if not t:
            raise _CantEval
        kind, val = t
        if kind == "num":
            take()
            if val.endswith("%"):
                return float(val[:-1]) / 100.0
            return float(val)
        if kind == "op" and val == "(":
            take("(")
            inner = parse_expr()
            take(")")
            return inner
        if kind == "func":
            fname = take()[1].upper()
            if fname not in _EVAL_FUNCS:
                raise _CantEval
            take("(")
            if fname == "SUBTOTAL":
                code_f = parse_expr()
                if not float(code_f).is_integer():
                    raise _CantEval
                code = int(code_f)
                skip_hidden = code >= 100
                base_code = code - 100 if skip_hidden else code
                nums: list[float] = []
                while (p := peek()) and p[1] == ",":
                    take(",")
                    nums.extend(parse_func_arg(skip_hidden=skip_hidden, subtotal=True))
                take(")")
                if base_code == 9:
                    return sum(nums)
                if base_code == 1:
                    if not nums:
                        raise _CantEval
                    return sum(nums) / len(nums)
                if base_code == 2:
                    return float(len(nums))
                if base_code == 4:
                    return max(nums) if nums else 0.0
                if base_code == 5:
                    return min(nums) if nums else 0.0
                raise _CantEval
            if fname == "ABS":
                v = parse_expr()
                take(")")
                return abs(v)
            if fname == "ROUND":
                v = parse_expr()
                take(",")
                digits = parse_expr()
                take(")")
                if not float(digits).is_integer() or abs(digits) > 15:
                    raise _CantEval
                shift = 10 ** int(digits)
                return math.copysign(math.floor(float(f"{abs(v) * shift:.15g}") + 0.5), v) / shift
            nums = []
            if (p := peek()) and p[1] != ")":
                nums.extend(parse_func_arg())
                while (p := peek()) and p[1] == ",":
                    take(",")
                    nums.extend(parse_func_arg())
            take(")")
            if fname == "SUM":
                return sum(nums)
            if fname == "AVERAGE":
                if not nums:
                    raise _CantEval
                return sum(nums) / len(nums)
            if fname == "MIN":
                return min(nums) if nums else 0.0
            if fname == "MAX":
                return max(nums) if nums else 0.0
            if fname == "COUNT":
                return float(len(nums))
            raise _CantEval
        if kind in ("cell", "qref", "uref") and ":" not in val:
            take()
            s, r1, c1, _, _ = parse_ref_token(val)
            num = get_cell_num(s, r1, c1)
            if num is None:
                raise _CantEval
            return num
        raise _CantEval

    try:
        out = parse_expr()
        if pos != len(tokens) or not math.isfinite(out):
            return None
        return out
    except (_CantEval, ZeroDivisionError, OverflowError, ValueError):
        return None
