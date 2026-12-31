from __future__ import annotations

import re
from typing import Any

from openpyxl.utils import get_column_letter

from edge_api.office.workbook_check.cells import _coord, _fmt_num, _is_number, _parse_cell_ref, _strip_strings
from edge_api.office.workbook_check.evaluating import _eval_excel_formula
from edge_api.office.workbook_check.limits import (
    _EXT_LINK_RE,
    _REF_RE,
    _SAFE_REF_FUNCS,
    _SUBTOTAL_RE,
    EXCEL_ERRORS,
    MAX_RANGE_EXPAND,
)
from edge_api.office.workbook_check.references import _iter_agg_calls, _parse_refs


def _index_aggregates(
    sheet_names,
    valid_sheets,
    formulas: dict[str, dict[tuple[int, int], str]],
    agg_by_row: dict[tuple[str, str, bool, int], list[tuple[str, int, int, int, int]]],
    agg_by_col: dict[tuple[str, str, bool, int], list[tuple[str, int, int, int, int]]],
    agg_on_target_row: dict[tuple[str, str, int], list[tuple[str, int, int, int, int]]],
    agg_on_target_col: dict[tuple[str, str, int], list[tuple[str, int, int, int, int]]],
    _agg_family_and_args,
) -> None:
    for sname in sheet_names:
        for (r, c), f_str in formulas[sname].items():
            for func, args in _iter_agg_calls(f_str):
                parsed_agg = _agg_family_and_args(func, args)
                if parsed_agg is None:
                    continue
                family, _skip_h, range_args = parsed_agg
                for arg in range_args:
                    for rs, r1, c1, r2, c2, raw_ref in _parse_refs(arg, sname, valid_sheets):
                        if ":" not in raw_ref:
                            continue
                        rng = (rs, r1, c1, r2, c2)
                        if c1 == c2 and r2 > r1:
                            agg_by_row[(sname, family, False, r)].append(rng)
                            agg_by_col[(sname, family, False, c)].append(rng)
                            if rs == sname and c == c1:
                                agg_on_target_col[(sname, family, c1)].append(rng)
                        elif r1 == r2 and c2 > c1:
                            agg_by_row[(sname, family, True, r)].append(rng)
                            agg_by_col[(sname, family, True, c)].append(rng)
                            if rs == sname and r == r1:
                                agg_on_target_row[(sname, family, r1)].append(rng)


def _check_hidden_in_range(
    hidden_rows: dict[str, set[int]],
    hidden_cols: dict[str, set[int]],
    sname,
    add,
    rs,
    r1,
    c1,
    r2,
    c2,
    cell_lbl,
    _cell_nonzero_numeric,
) -> None:
    h_rows = (
        [
            rr
            for rr in range(r1, min(r2, r1 + MAX_RANGE_EXPAND) + 1)
            if rr in hidden_rows[rs]
            and any(_cell_nonzero_numeric(rs, rr, cc) for cc in range(c1, min(c2, c1 + 50) + 1))
        ]
        if hidden_rows[rs]
        else []
    )
    if h_rows:
        shown = ", ".join(str(x) for x in h_rows[:5]) + ("..." if len(h_rows) > 5 else "")
        add(
            "hidden_in_total",
            "medium",
            sname,
            cell_lbl,
            f"{cell_lbl} includes hidden row(s) {shown} in its total.",
        )
    h_cols = (
        [
            cc
            for cc in range(c1, min(c2, c1 + MAX_RANGE_EXPAND) + 1)
            if cc in hidden_cols[rs]
            and any(_cell_nonzero_numeric(rs, rr, cc) for rr in range(r1, min(r2, r1 + 50) + 1))
        ]
        if hidden_cols[rs]
        else []
    )
    if h_cols:
        shown = ", ".join(get_column_letter(x) for x in h_cols[:5]) + ("..." if len(h_cols) > 5 else "")
        add(
            "hidden_in_total",
            "medium",
            sname,
            cell_lbl,
            f"{cell_lbl} includes hidden column(s) {shown} in its total.",
        )


def _check_mixed_units(
    sheet_names,
    valid_sheets,
    formulas: dict[str, dict[tuple[int, int], str]],
    raw_vals: dict[str, dict[tuple[int, int], Any]],
    cached_vals: dict[str, dict[tuple[int, int], Any]],
    add,
    _left_out,
) -> None:
    _ARITH_OP_RE = re.compile(r"[+\-*/^]")

    def _inside_safe_func(text: str, index: int) -> bool:
        depth = 0
        i = index - 1
        while i >= 0:
            ch = text[i]
            if ch == ")":
                depth += 1
            elif ch == "(":
                if depth == 0:
                    m = re.search(r"([A-Za-z_][A-Za-z0-9_.]*)\s*$", text[:i])
                    if m and m.group(1).upper() in _SAFE_REF_FUNCS:
                        return True
                else:
                    depth -= 1
            i -= 1
        return False

    for sname in sheet_names:
        for (r, c), f_str in formulas[sname].items():
            cleaned = _EXT_LINK_RE.sub(lambda m: " " * len(m.group(0)), _strip_strings(f_str))
            if not _ARITH_OP_RE.search(cleaned[1:]):
                continue
            cell_lbl = _coord(r, c)
            for m in _REF_RE.finditer(cleaned):
                q_sheet, u_sheet, start_tok, end_tok = m.groups()
                if end_tok is not None:
                    continue
                if _inside_safe_func(cleaned, m.start()):
                    continue
                left_ch = cleaned[: m.start()].rstrip()[-1:] if m.start() > 0 else ""
                right_ch = cleaned[m.end() :].lstrip()[:1]
                if left_ch not in "+-*/^" and right_ch not in "+-*/^":
                    continue
                rs = q_sheet.replace("''", "'") if q_sheet is not None else (u_sheet or sname)
                if rs not in valid_sheets:
                    continue
                parsed = _parse_cell_ref(start_tok)
                if not parsed:
                    continue
                _, tc, _, tr = parsed
                if _left_out(rs, tr, tc):
                    continue
                ref_lbl = _coord(tr, tc) if rs == sname else f"{rs}!{_coord(tr, tc)}"
                if (tr, tc) in formulas[rs]:
                    val = cached_vals[rs].get((tr, tc))
                    if isinstance(val, str) and val.strip() and val.strip().upper() not in EXCEL_ERRORS:
                        add(
                            "empty_or_text_ref",
                            "medium",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} uses {ref_lbl} in arithmetic, but {ref_lbl} evaluates to text.",
                        )
                else:
                    val = raw_vals[rs].get((tr, tc))
                    if val is None or (isinstance(val, str) and not val.strip()):
                        add(
                            "empty_or_text_ref",
                            "low",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} references empty cell {ref_lbl}.",
                        )
                    elif isinstance(val, str) and val.strip().upper() not in EXCEL_ERRORS:
                        add(
                            "empty_or_text_ref",
                            "medium",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} uses {ref_lbl} in arithmetic, but {ref_lbl} contains text.",
                        )


def _check_filtered_totals(
    wb_f,
    sheet_names,
    valid_sheets,
    formulas: dict[str, dict[tuple[int, int], str]],
    raw_vals: dict[str, dict[tuple[int, int], Any]],
    cached_vals: dict[str, dict[tuple[int, int], Any]],
    hidden_rows: dict[str, set[int]],
    add,
    circular_nodes: set[tuple[str, int, int]],
    _left_out,
) -> None:
    filtered = {
        s
        for s in sheet_names
        if wb_f[s].auto_filter.ref or any(t.autoFilter for t in wb_f[s].tables.values())
    }

    def _get_cell_num(rs: str, rr: int, cc: int) -> float | None:
        if _left_out(rs, rr, cc):
            return None
        if (rr, cc) in formulas[rs]:
            v = cached_vals[rs].get((rr, cc))
            return float(v) if _is_number(v) else None
        v = raw_vals[rs].get((rr, cc))
        if v is None or v == "":
            return 0.0
        return float(v) if _is_number(v) else None

    def _get_range_nums(
        rs: str, r1: int, c1: int, r2: int, c2: int, *, skip_hidden: bool = False, subtotal: bool = False
    ) -> list[float] | None:
        if (r2 - r1 + 1) * (c2 - c1 + 1) > MAX_RANGE_EXPAND:
            return None
        out: list[float] = []
        for rr in range(r1, r2 + 1):
            if rr in hidden_rows[rs]:
                if subtotal and rs in filtered:
                    return None
                if skip_hidden:
                    continue
            for cc in range(c1, c2 + 1):
                if _left_out(rs, rr, cc):
                    return None
                if (rr, cc) in formulas[rs]:
                    if subtotal and _SUBTOTAL_RE.search(formulas[rs][(rr, cc)]):
                        continue
                    v = cached_vals[rs].get((rr, cc))
                    if not _is_number(v):
                        return None
                    out.append(float(v))
                else:
                    v = raw_vals[rs].get((rr, cc))
                    if _is_number(v):
                        out.append(float(v))
        return out

    for sname in sheet_names:
        for (r, c), f_str in formulas[sname].items():
            if (sname, r, c) in circular_nodes:
                continue
            cached = cached_vals[sname].get((r, c))
            if not _is_number(cached):
                continue
            calc = _eval_excel_formula(f_str, sname, valid_sheets, _get_cell_num, _get_range_nums)
            if calc is None:
                continue
            cached_f = float(cached)
            tol = max(1e-6, 1e-4 * max(abs(calc), abs(cached_f)))
            if abs(calc - cached_f) > tol:
                cell_lbl = _coord(r, c)
                add(
                    "stale_cached_value",
                    "medium",
                    sname,
                    cell_lbl,
                    f"{cell_lbl} shows cached value {_fmt_num(cached_f)}, but its formula recalculates to {_fmt_num(calc)}.",
                )
