from __future__ import annotations

import re
from typing import Any

from openpyxl.utils import get_column_letter

from edge_api.office.workbook_check.cells import _parse_cell_ref, _strip_strings
from edge_api.office.workbook_check.limits import _AGG_FUNC_RE, _EXT_LINK_RE, _REF_RE


def _r1c1_signature(formula: str, row: int, col: int) -> str:
    """Normalize a formula into an R1C1-relative pattern so shifted copies share one signature."""
    stripped = _strip_strings(formula)

    def repl(m: re.Match[str]) -> str:
        q_sheet, u_sheet, start_tok, end_tok = m.groups()
        prefix = ""
        if q_sheet is not None:
            prefix = f"'{q_sheet}'!"
        elif u_sheet is not None:
            prefix = f"{u_sheet}!"

        def norm_one(tok: str) -> str:
            parsed = _parse_cell_ref(tok)
            if not parsed:
                return tok.upper()
            abs_c, c, abs_r, r = parsed
            c_part = f"${get_column_letter(c)}" if abs_c else f"C[{c - col:+d}]"
            r_part = f"${r}" if abs_r else f"R[{r - row:+d}]"
            return f"{r_part}{c_part}"

        if end_tok:
            return f"{prefix}{norm_one(start_tok)}:{norm_one(end_tok)}"
        return f"{prefix}{norm_one(start_tok)}"

    out = _REF_RE.sub(repl, stripped)
    return re.sub(r"\s+", "", out).upper()


def _parse_refs(
    formula: str, default_sheet: str, valid_sheets: set[str]
) -> list[tuple[str, int, int, int, int, str]]:
    """Return ``(sheet, r1, c1, r2, c2, raw_match)`` for every valid in-workbook cell/range ref."""
    cleaned = _EXT_LINK_RE.sub(lambda m: " " * len(m.group(0)), _strip_strings(formula))
    refs: list[tuple[str, int, int, int, int, str]] = []
    for m in _REF_RE.finditer(cleaned):
        q_sheet, u_sheet, start_tok, end_tok = m.groups()
        if q_sheet is not None:
            sname = q_sheet.replace("''", "'")
        elif u_sheet is not None:
            sname = u_sheet
        else:
            sname = default_sheet
        if sname not in valid_sheets:
            continue
        p1 = _parse_cell_ref(start_tok)
        if not p1:
            continue
        _, c1, _, r1 = p1
        if end_tok:
            p2 = _parse_cell_ref(end_tok)
            if not p2:
                continue
            _, c2, _, r2 = p2
            r_lo, r_hi = min(r1, r2), max(r1, r2)
            c_lo, c_hi = min(c1, c2), max(c1, c2)
        else:
            r_lo = r_hi = r1
            c_lo = c_hi = c1
        refs.append((sname, r_lo, c_lo, r_hi, c_hi, m.group(0)))
    return refs


def _split_top_level_args(text: str) -> list[str]:
    args: list[str] = []
    depth = 0
    in_str = False
    start = 0
    i = 0
    while i < len(text):
        ch = text[i]
        if in_str:
            if ch == '"':
                if i + 1 < len(text) and text[i + 1] == '"':
                    i += 2
                    continue
                in_str = False
        elif ch == '"':
            in_str = True
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        elif ch == "," and depth == 0:
            args.append(text[start:i].strip())
            start = i + 1
        i += 1
    tail = text[start:].strip()
    if tail:
        args.append(tail)
    return args


def _iter_agg_calls(formula: str) -> list[tuple[str, list[str]]]:
    """Find ``SUM(...)``, ``AVERAGE(...)`` and ``SUBTOTAL(...)`` calls with their top-level arguments."""
    cleaned = _strip_strings(formula)
    calls: list[tuple[str, list[str]]] = []
    for m in _AGG_FUNC_RE.finditer(cleaned):
        func = m.group(1).upper()
        pos = m.end()
        depth = 1
        while pos < len(cleaned) and depth > 0:
            if cleaned[pos] == "(":
                depth += 1
            elif cleaned[pos] == ")":
                depth -= 1
            pos += 1
        if depth == 0:
            inner = formula[m.end() : pos - 1]
            calls.append((func, _split_top_level_args(inner)))
    return calls


def _tarjan_cycles(
    adj: dict[tuple[str, int, int], set[tuple[str, int, int]]],
) -> list[list[tuple[str, int, int]]]:
    """Iterative Tarjan SCC returning every cycle (SCC of size > 1 or self-loop)."""
    index_counter = 0
    indices: dict[tuple[str, int, int], int] = {}
    lowlink: dict[tuple[str, int, int], int] = {}
    on_stack: set[tuple[str, int, int]] = set()
    stack: list[tuple[str, int, int]] = []
    cycles: list[list[tuple[str, int, int]]] = []

    for start in adj:
        if start in indices:
            continue
        call_stack: list[tuple[tuple[str, int, int], Any]] = [(start, iter(adj.get(start, ())))]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        stack.append(start)
        on_stack.add(start)

        while call_stack:
            v, it = call_stack[-1]
            try:
                w = next(it)
                if w not in indices:
                    indices[w] = lowlink[w] = index_counter
                    index_counter += 1
                    stack.append(w)
                    on_stack.add(w)
                    call_stack.append((w, iter(adj.get(w, ()))))
                elif w in on_stack:
                    lowlink[v] = min(lowlink[v], indices[w])
            except StopIteration:
                call_stack.pop()
                if lowlink[v] == indices[v]:
                    scc: list[tuple[str, int, int]] = []
                    while True:
                        w = stack.pop()
                        on_stack.remove(w)
                        scc.append(w)
                        if w == v:
                            break
                    if len(scc) > 1 or v in adj.get(v, ()):
                        cycles.append(scc)
                if call_stack:
                    parent = call_stack[-1][0]
                    lowlink[parent] = min(lowlink[parent], lowlink[v])
    return cycles
