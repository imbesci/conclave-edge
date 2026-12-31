from __future__ import annotations

import io
import re
from collections import Counter, defaultdict
from typing import Any

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string, get_column_letter

from edge_api.office.workbook_check.cells import (
    _coord,
    _extract_formula_str,
    _fmt_num,
    _is_number,
    _is_year_header,
    _parse_cell_ref,
    _preflight_ooxml,
    _strip_strings,
)
from edge_api.office.workbook_check.evaluating import _eval_excel_formula
from edge_api.office.workbook_check.findings import Finding, WorkbookReport
from edge_api.office.workbook_check.limits import (
    _EXT_LINK_RE,
    _PURE_FIXED_LINK_RE,
    _REF_RE,
    _SAFE_REF_FUNCS,
    _SEVERITY_ORDER,
    _STEP_ONE_FORMULA_RE,
    _SUBTOTAL_RE,
    _SUMMARY_START_RE,
    _SWITCH_LABEL_RE,
    EXCEL_ERRORS,
    MAX_CELLS,
    MAX_COLS,
    MAX_FINDINGS,
    MAX_RANGE_EXPAND,
    MAX_ROWS,
    MAX_SHEETS,
)
from edge_api.office.workbook_check.references import (
    _iter_agg_calls,
    _parse_refs,
    _r1c1_signature,
    _tarjan_cycles,
)


def _record_hidden_cells(
    hidden_rows: dict[str, set[int]], hidden_cols: dict[str, set[int]], sname, ws_f
) -> None:
    hidden_rows[sname] = {int(r) for r, dim in ws_f.row_dimensions.items() if getattr(dim, "hidden", False)}
    hcols: set[int] = set()
    for col_key, dim in ws_f.column_dimensions.items():
        if not getattr(dim, "hidden", False):
            continue
        cmin = getattr(dim, "min", None)
        cmax = getattr(dim, "max", None)
        if isinstance(cmin, int) and isinstance(cmax, int) and cmin <= cmax:
            for c_idx in range(cmin, min(cmax, MAX_COLS) + 1):
                hcols.add(c_idx)
        elif isinstance(col_key, str) and col_key.isalpha():
            try:
                hcols.add(column_index_from_string(col_key))
            except ValueError:
                pass
    hidden_cols[sname] = hcols


def _find_circular_references(
    wb_f,
    sheet_names,
    valid_sheets,
    formulas: dict[str, dict[tuple[int, int], str]],
    cached_vals: dict[str, dict[tuple[int, int], Any]],
    add,
):
    has_ext_link_finding = False
    for sname in sheet_names:
        for (r, c), v in cached_vals[sname].items():
            if isinstance(v, str) and v.strip().upper() in EXCEL_ERRORS:
                err = v.strip().upper()
                cell_name = _coord(r, c)
                if (r, c) in formulas[sname]:
                    add("error_value", "high", sname, cell_name, f"{cell_name} evaluates to {err}.")
                else:
                    add("error_value", "high", sname, cell_name, f"{cell_name} contains error {err}.")
        for (r, c), f_str in formulas[sname].items():
            stripped = _strip_strings(f_str)
            ext = _EXT_LINK_RE.search(stripped)
            if ext:
                cell_name = _coord(r, c)
                ref = ext.group(0).rstrip("!")
                has_ext_link_finding = True
                add(
                    "external_link",
                    "high",
                    sname,
                    cell_name,
                    f"{cell_name} links to another workbook ({ref}), so its value can go stale or break.",
                )

    if not has_ext_link_finding and getattr(wb_f, "_external_links", None):
        add(
            "external_link",
            "high",
            sheet_names[0] if sheet_names else "",
            "",
            "This workbook contains external links to another workbook.",
        )

    adj: dict[tuple[str, int, int], set[tuple[str, int, int]]] = defaultdict(set)
    parsed_cache: dict[tuple[str, int, int], list[tuple[str, int, int, int, int, str]]] = {}
    for sname in sheet_names:
        for (r, c), f_str in formulas[sname].items():
            refs = _parse_refs(f_str, sname, valid_sheets)
            parsed_cache[(sname, r, c)] = refs
            node = (sname, r, c)
            adj.setdefault(node, set())
            for rs, r1, c1, r2, c2, _ in refs:
                size = (r2 - r1 + 1) * (c2 - c1 + 1)
                if size > MAX_RANGE_EXPAND:
                    continue
                for rr in range(r1, r2 + 1):
                    for cc in range(c1, c2 + 1):
                        if (rr, cc) in formulas[rs]:
                            adj[node].add((rs, rr, cc))

    cycles = _tarjan_cycles(adj)
    circular_nodes: set[tuple[str, int, int]] = set()
    for scc in cycles:
        circular_nodes.update(scc)
        scc_sorted = sorted(scc, key=lambda x: (sheet_names.index(x[0]), x[1], x[2]))
        first_s, first_r, first_c = scc_sorted[0]
        first_cell = _coord(first_r, first_c)
        if len(scc_sorted) == 1:
            add(
                "circular_reference",
                "high",
                first_s,
                first_cell,
                f"{first_cell} references itself in a circular formula.",
            )
        else:
            labels = [
                (_coord(rr, cc) if ss == first_s else f"{ss}!{_coord(rr, cc)}")
                for ss, rr, cc in scc_sorted[:6]
            ]
            suffix = " -> ..." if len(scc_sorted) > 6 else ""
            add(
                "circular_reference",
                "high",
                first_s,
                first_cell,
                f"{first_cell} is part of a circular reference ({' -> '.join(labels)}{suffix}).",
            )
    return parsed_cache, circular_nodes


def _find_inconsistent_formula_runs(
    sheet_names,
    formulas: dict[str, dict[tuple[int, int], str]],
    raw_vals: dict[str, dict[tuple[int, int], Any]],
    sheet_bounds: dict[str, tuple[int, int]],
    _check_run,
) -> None:
    for sname in sheet_names:
        max_r, max_c = sheet_bounds[sname]
        by_col: dict[int, list[int]] = defaultdict(list)
        by_row: dict[int, list[int]] = defaultdict(list)
        active_cells = set(formulas[sname]) | {rc for rc, v in raw_vals[sname].items() if _is_number(v)}
        for r, c in active_cells:
            by_col[c].append(r)
            by_row[r].append(c)
        for c, rows in by_col.items():
            if len(rows) < 4:
                continue
            rows.sort()
            run: list[tuple[int, int]] = [(rows[0], c)]
            for r in rows[1:]:
                if r == run[-1][0] + 1:
                    run.append((r, c))
                else:
                    if len(run) >= 4:
                        _check_run(sname, run, max_r, max_c, is_horizontal=False)
                    run = [(r, c)]
            if len(run) >= 4:
                _check_run(sname, run, max_r, max_c, is_horizontal=False)
        for r, cols in by_row.items():
            if len(cols) < 4:
                continue
            cols.sort()
            run = [(r, cols[0])]
            for c in cols[1:]:
                if c == run[-1][1] + 1:
                    run.append((r, c))
                else:
                    if len(run) >= 4:
                        _check_run(sname, run, max_r, max_c, is_horizontal=True)
                    run = [(r, c)]
            if len(run) >= 4:
                _check_run(sname, run, max_r, max_c, is_horizontal=True)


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


def analyze_workbook(data: bytes) -> WorkbookReport:
    """Inspect an ``.xlsx`` workbook for formula, reference, hidden-data, and cached-value issues."""
    _preflight_ooxml(data)
    wb_f = None
    wb_v = None
    try:
        try:
            wb_f = load_workbook(io.BytesIO(data), data_only=False, keep_links=True)
            wb_v = load_workbook(io.BytesIO(data), data_only=True)
        except MemoryError:
            raise
        except Exception as exc:
            raise ValueError(f"could not read Excel workbook: {exc}") from exc

        all_sheet_names = list(wb_f.sheetnames)
        truncated = len(all_sheet_names) > MAX_SHEETS
        sheet_names = all_sheet_names[:MAX_SHEETS]
        valid_sheets = set(sheet_names)

        formulas: dict[str, dict[tuple[int, int], str]] = {s: {} for s in sheet_names}
        raw_vals: dict[str, dict[tuple[int, int], Any]] = {s: {} for s in sheet_names}
        cached_vals: dict[str, dict[tuple[int, int], Any]] = {s: {} for s in sheet_names}
        sheet_hidden: dict[str, bool] = dict.fromkeys(sheet_names, False)
        hidden_rows: dict[str, set[int]] = {s: set() for s in sheet_names}
        hidden_cols: dict[str, set[int]] = {s: set() for s in sheet_names}
        stopped_at: dict[str, tuple[int, int] | None] = dict.fromkeys(sheet_names, (0, 0))
        sheet_bounds: dict[str, tuple[int, int]] = dict.fromkeys(sheet_names, (0, 0))
        row_cols: dict[str, dict[int, list[int]]] = {s: defaultdict(list) for s in sheet_names}

        def _left_out(sname: str, r: int, c: int) -> bool:
            """Whether this cell holds something that the limits kept from being read."""
            stop = stopped_at[sname]
            if r <= MAX_ROWS and c <= MAX_COLS and (stop is None or (r, c) < stop):
                return False
            cell = getattr(wb_f[sname], "_cells", {}).get((r, c))
            return cell is not None and cell.value is not None

        total_cells = 0
        formula_count = 0

        for sname in sheet_names:
            ws_f = wb_f[sname]
            ws_v = wb_v[sname] if sname in wb_v.sheetnames else None
            sheet_hidden[sname] = ws_f.sheet_state in ("hidden", "veryHidden")
            _record_hidden_cells(hidden_rows, hidden_cols, sname, ws_f)

            f_cells_map = getattr(ws_f, "_cells", {})
            v_cells_map = getattr(ws_v, "_cells", {}) if ws_v is not None else {}
            coords = sorted(set(f_cells_map) | set(v_cells_map))
            actual_max_r = 0
            actual_max_c = 0
            stopped_at[sname] = None
            if (ws_f.max_row or 0) > MAX_ROWS or (ws_f.max_column or 0) > MAX_COLS:
                truncated = True

            for r, c in coords:
                if r < 1 or c < 1:
                    continue
                if r > MAX_ROWS or c > MAX_COLS:
                    truncated = True
                    continue
                cell_f = f_cells_map.get((r, c))
                cell_v = v_cells_map.get((r, c))
                v_f = cell_f.value if cell_f is not None else None
                v_c = cell_v.value if cell_v is not None else None
                if v_f is None and v_c is None:
                    continue
                total_cells += 1
                if total_cells > MAX_CELLS:
                    truncated = True
                    stopped_at[sname] = (r, c)
                    break
                actual_max_r = max(actual_max_r, r)
                actual_max_c = max(actual_max_c, c)
                row_cols[sname][r].append(c)
                f_str = _extract_formula_str(v_f)
                if f_str is not None:
                    formulas[sname][(r, c)] = f_str
                    formula_count += 1
                    if v_c is not None:
                        cached_vals[sname][(r, c)] = v_c
                else:
                    raw_vals[sname][(r, c)] = v_f
                    cached_vals[sname][(r, c)] = v_c if v_c is not None else v_f
            sheet_bounds[sname] = (actual_max_r, actual_max_c)
            if total_cells > MAX_CELLS:
                break

        findings: list[Finding] = []
        seen_keys: set[tuple[str, str, str]] = set()

        def add(kind: str, severity: str, sheet: str, cell: str, message: str) -> None:
            key = (kind, sheet, cell)
            if key in seen_keys:
                return
            seen_keys.add(key)
            findings.append(Finding(kind, severity, sheet, cell, message))

        parsed_cache, circular_nodes = _find_circular_references(
            wb_f, sheet_names, valid_sheets, formulas, cached_vals, add
        )

        def _is_header_row(sname: str, r: int, _max_c: int = 0) -> bool:
            texts = 0
            years = 0
            nums: list[float] = []
            step_formulas = 0
            other_formulas = 0
            cached_years = 0
            has_switch_label = False
            for cc in row_cols[sname].get(r, ()):
                f_str = formulas[sname].get((r, cc))
                if f_str is not None:
                    m_step = _STEP_ONE_FORMULA_RE.match(f_str)
                    if m_step:
                        parsed = _parse_cell_ref(m_step.group(1))
                        if parsed and parsed[3] == r and parsed[1] == cc - 1:
                            step_formulas += 1
                            continue
                    if _is_year_header(cached_vals[sname].get((r, cc))):
                        cached_years += 1
                        continue
                    other_formulas += 1
                    continue
                val = raw_vals[sname].get((r, cc))
                if isinstance(val, str) and val.strip():
                    texts += 1
                    if cc <= 2 and _SWITCH_LABEL_RE.search(val):
                        has_switch_label = True
                elif _is_year_header(val):
                    years += 1
                elif _is_number(val):
                    nums.append(float(val))
            if other_formulas:
                return False
            if step_formulas >= 2 and (
                (years >= 1 and not nums)
                or (not years and len(nums) == 1 and nums[0].is_integer() and 0 <= int(nums[0]) <= 10)
            ):
                return True
            if cached_years >= 2 and not nums:
                return True
            if step_formulas or cached_years:
                return False
            if (texts >= 2 and not nums) or (years >= 2 and not nums):
                return True
            if (
                not years
                and len(nums) >= (2 if texts >= 1 else 3)
                and all(v.is_integer() and 0 <= int(v) <= 100 for v in nums)
                and all(int(nums[k + 1]) - int(nums[k]) == 1 for k in range(len(nums) - 1))
            ):
                return True
            return bool(
                has_switch_label and not years and len(nums) >= 2 and all(v in (0.0, 1.0) for v in nums)
            )

        def _is_numeric_axis_row(sname: str, r: int, c: int, max_c: int) -> bool:
            """Row of plain numbers forming the top axis of a 2D formula grid (e.g., sensitivity column headers)."""
            c_lo = c
            while (
                c_lo > 1
                and (r, c_lo - 1) not in formulas[sname]
                and _is_number(raw_vals[sname].get((r, c_lo - 1)))
            ):
                c_lo -= 1
            c_hi = c
            while (
                c_hi < max_c
                and (r, c_hi + 1) not in formulas[sname]
                and _is_number(raw_vals[sname].get((r, c_hi + 1)))
            ):
                c_hi += 1
            if c_hi - c_lo + 1 < 2:
                return False
            below_formulas = sum(1 for cc in range(c_lo, c_hi + 1) if (r + 1, cc) in formulas[sname])
            above_formulas = sum(
                1 for cc in range(c_lo, c_hi + 1) if r > 1 and (r - 1, cc) in formulas[sname]
            )
            return below_formulas >= 2 and above_formulas == 0

        def _is_numeric_axis_col(sname: str, r: int, c: int, max_r: int) -> bool:
            """Column of plain numbers forming the left axis or input column beside a 2D formula grid."""
            r_lo = r
            while (
                r_lo > 1
                and (r_lo - 1, c) not in formulas[sname]
                and _is_number(raw_vals[sname].get((r_lo - 1, c)))
            ):
                r_lo -= 1
            r_hi = r
            while (
                r_hi < max_r
                and (r_hi + 1, c) not in formulas[sname]
                and _is_number(raw_vals[sname].get((r_hi + 1, c)))
            ):
                r_hi += 1
            if r_hi - r_lo + 1 < 2:
                return False
            right_formulas = sum(1 for rr in range(r_lo, r_hi + 1) if (rr, c + 1) in formulas[sname])
            left_formulas = sum(1 for rr in range(r_lo, r_hi + 1) if c > 1 and (rr, c - 1) in formulas[sname])
            return right_formulas >= 2 and left_formulas == 0

        def _is_opening_seed_number(
            sname: str, r: int, c: int, next_rc: tuple[int, int], is_horizontal: bool
        ) -> bool:
            """Whether a plain number at the start of a period run seeds a same-row or cross-row roll-forward."""
            next_refs = parsed_cache.get((sname, *next_rc), [])
            if any(rs == sname and r1 <= r <= r2 and c1 <= c <= c2 for rs, r1, c1, r2, c2, _ in next_refs):
                return True
            if is_horizontal:
                if any(rs == sname and c1 <= c <= c2 for rs, _r1, c1, _r2, c2, _ in next_refs):
                    for fr, fc in formulas[sname]:
                        if fc == c and any(
                            rs == sname and r1 <= r <= r2 and c1 <= c <= c2
                            for rs, r1, c1, r2, c2, _ in parsed_cache.get((sname, fr, fc), [])
                        ):
                            return True
            else:
                if any(rs == sname and r1 <= r <= r2 for rs, r1, _c1, r2, _c2, _ in next_refs):
                    for fr, fc in formulas[sname]:
                        if fr == r and any(
                            rs == sname and r1 <= r <= r2 and c1 <= c <= c2
                            for rs, r1, c1, r2, c2, _ in parsed_cache.get((sname, fr, fc), [])
                        ):
                            return True
            return False

        def _check_run(
            sname: str, run: list[tuple[int, int]], max_r: int, max_c: int, *, is_horizontal: bool
        ) -> None:
            while len(run) >= 4:
                tail = run[-1]
                tail_f = formulas[sname].get(tail)
                if tail_f and _SUMMARY_START_RE.match(tail_f):
                    other_non_sum = sum(
                        1
                        for rc in run[:-1]
                        if rc in formulas[sname] and not _SUMMARY_START_RE.match(formulas[sname][rc])
                    )
                    if other_non_sum >= 2:
                        run = run[:-1]
                        continue
                break
            if len(run) < 4:
                return
            f_positions = [i for i, rc in enumerate(run) if rc in formulas[sname]]
            if len(f_positions) < 3:
                return
            f_cells = [run[i] for i in f_positions]
            sigs = {rc: _r1c1_signature(formulas[sname][rc], rc[0], rc[1]) for rc in f_cells}
            dom_sig, dom_count = Counter(sigs.values()).most_common(1)[0]
            dom_sample = next(formulas[sname][rc] for rc in f_cells if sigs[rc] == dom_sig)
            end_lbl = _coord(*run[-1])

            has_formula_pattern = (
                dom_count >= 3
                and dom_count / len(f_cells) >= 0.6
                and not _PURE_FIXED_LINK_RE.match(dom_sample)
            )
            first_f = f_positions[0]
            block_start = first_f if first_f >= 2 else 0
            block_len = len(run) - block_start
            block_start_lbl = _coord(*run[block_start])
            if has_formula_pattern and len(f_positions) / block_len >= 0.6:
                for i in range(block_start, len(run)):
                    r, c = run[i]
                    if (r, c) in formulas[sname]:
                        continue
                    val = raw_vals[sname].get((r, c))
                    if not _is_number(val):
                        continue
                    if i == 0:
                        if run[1] in formulas[sname] and _is_opening_seed_number(
                            sname, r, c, run[1], is_horizontal
                        ):
                            continue
                        if not is_horizontal and (
                            _is_header_row(sname, r, max_c) or _is_numeric_axis_row(sname, r, c, max_c)
                        ):
                            continue
                        if is_horizontal and _is_numeric_axis_col(sname, r, c, max_r):
                            continue
                    has_before = any(run[j] in formulas[sname] for j in range(block_start, i))
                    has_after = any(run[j] in formulas[sname] for j in range(i + 1, len(run)))
                    if has_before and has_after:
                        cell_lbl = _coord(r, c)
                        add(
                            "typed_over",
                            "high",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} is a typed number, but {block_start_lbl} to {end_lbl} are formulas.",
                        )
                    elif (
                        (i == 0 and run[1] in formulas[sname])
                        or (i == len(run) - 1 and run[-2] in formulas[sname])
                    ) and len(f_positions) >= 4:
                        cell_lbl = _coord(r, c)
                        add(
                            "typed_over",
                            "high",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} is a typed number, but {block_start_lbl} to {end_lbl} are formulas.",
                        )

            if len(f_positions) >= 4 and dom_count >= 3 and dom_count / len(f_cells) >= 0.7:
                dom_is_summary = bool(_SUMMARY_START_RE.match(dom_sample))
                f_start = _coord(*f_cells[0])
                f_end = _coord(*f_cells[-1])
                for idx, (r, c) in enumerate(f_cells):
                    if sigs[(r, c)] == dom_sig:
                        continue
                    f_str = formulas[sname][(r, c)]
                    if idx in (0, len(f_cells) - 1) and _SUMMARY_START_RE.match(f_str) and not dom_is_summary:
                        continue
                    if idx == 0:
                        next_refs = parsed_cache.get((sname, *f_cells[1]), [])
                        if any(
                            rs == sname and r1 <= r <= r2 and c1 <= c <= c2
                            for rs, r1, c1, r2, c2, _ in next_refs
                        ):
                            continue
                        if (
                            is_horizontal
                            and "C[-1]" in dom_sig
                            and any(rs == sname and c1 <= c <= c2 for rs, _r1, c1, _r2, c2, _ in next_refs)
                        ):
                            continue
                        if (
                            not is_horizontal
                            and "R[-1]" in dom_sig
                            and any(rs == sname and r1 <= r <= r2 for rs, r1, _c1, r2, _c2, _ in next_refs)
                        ):
                            continue
                        c0_refs = parsed_cache.get((sname, r, c), [])
                        if dom_is_summary and len(c0_refs) == 1:
                            rs0, r0a, c0a, r0b, c0b, _ = c0_refs[0]
                            if (
                                is_horizontal
                                and r0a == r0b
                                and c0a == c0b == c
                                and any(
                                    rs == rs0 and r1 == r0a == r2 and c1 == c < c2
                                    for rs, r1, c1, r2, c2, _ in next_refs
                                )
                            ):
                                continue
                            if (
                                not is_horizontal
                                and r0a == r0b == r
                                and c0a == c0b
                                and any(
                                    rs == rs0 and c1 == c0a == c2 and r1 == r < r2
                                    for rs, r1, c1, r2, c2, _ in next_refs
                                )
                            ):
                                continue
                    if is_horizontal and dom_is_summary and "/" in _strip_strings(f_str):
                        c_refs = parsed_cache.get((sname, r, c), [])
                        peer_sum_cells = {rc for rc in f_cells if sigs[rc] == dom_sig}
                        if (
                            c_refs
                            and all(rs == sname and r1 == r2 == r for rs, r1, _c1, r2, _c2, _ in c_refs)
                            and any(
                                (r, c1) in peer_sum_cells for _rs, _r1, c1, _r2, c2, _ in c_refs if c1 == c2
                            )
                        ):
                            continue
                    cell_lbl = _coord(r, c)
                    add(
                        "pattern_break",
                        "medium",
                        sname,
                        cell_lbl,
                        f"{cell_lbl} breaks the formula pattern of {f_start} to {f_end}.",
                    )

        _find_inconsistent_formula_runs(sheet_names, formulas, raw_vals, sheet_bounds, _check_run)

        def _cell_is_numeric_data(sname: str, r: int, c: int) -> bool:
            if (r, c) in formulas[sname]:
                return not bool(_SUMMARY_START_RE.match(formulas[sname][(r, c)]))
            return _is_number(raw_vals[sname].get((r, c)))

        def _cell_nonzero_numeric(sname: str, r: int, c: int) -> bool:
            v = cached_vals[sname].get((r, c))
            if _is_number(v) and float(v) != 0.0:
                return True
            return bool((r, c) in formulas[sname] and v is None)

        agg_by_row: dict[tuple[str, str, bool, int], list[tuple[str, int, int, int, int]]] = defaultdict(list)
        agg_by_col: dict[tuple[str, str, bool, int], list[tuple[str, int, int, int, int]]] = defaultdict(list)
        agg_on_target_row: dict[tuple[str, str, int], list[tuple[str, int, int, int, int]]] = defaultdict(
            list
        )
        agg_on_target_col: dict[tuple[str, str, int], list[tuple[str, int, int, int, int]]] = defaultdict(
            list
        )

        def _agg_family_and_args(func: str, args: list[str]) -> tuple[str, bool, list[str]] | None:
            if func == "SUBTOTAL":
                if len(args) < 2:
                    return None
                try:
                    code = int(args[0].strip())
                except ValueError:
                    return None
                if code in (9, 109):
                    return ("sum", code >= 100, args[1:])
                if code in (1, 101):
                    return ("avg", code >= 100, args[1:])
                return None
            if func == "SUM":
                return ("sum", False, args)
            if func == "AVERAGE":
                return ("avg", False, args)
            return None

        _index_aggregates(
            sheet_names,
            valid_sheets,
            formulas,
            agg_by_row,
            agg_by_col,
            agg_on_target_row,
            agg_on_target_col,
            _agg_family_and_args,
        )

        def _covered_by_peer_agg(
            sname: str,
            family: str,
            is_horiz: bool,
            r: int,
            c: int,
            this_rng: tuple[str, int, int, int, int],
            rs: str,
            tr: int,
            tc: int,
        ) -> bool:
            for rng in agg_by_row.get((sname, family, is_horiz, r), ()):
                if rng != this_rng and rng[0] == rs and rng[1] <= tr <= rng[3] and rng[2] <= tc <= rng[4]:
                    return True
            for rng in agg_by_col.get((sname, family, is_horiz, c), ()):
                if rng != this_rng and rng[0] == rs and rng[1] <= tr <= rng[3] and rng[2] <= tc <= rng[4]:
                    return True
            if is_horiz and (rs != sname or r != this_rng[1]):
                for rng in agg_on_target_row.get((rs, family, this_rng[1]), ()):
                    if rng != this_rng and rng[0] == rs and rng[1] <= tr <= rng[3] and rng[2] <= tc <= rng[4]:
                        return True
            if not is_horiz and (rs != sname or c != this_rng[2]):
                for rng in agg_on_target_col.get((rs, family, this_rng[2]), ()):
                    if rng != this_rng and rng[0] == rs and rng[1] <= tr <= rng[3] and rng[2] <= tc <= rng[4]:
                        return True
            return False

        for sname in sheet_names:
            _max_r, _max_c = sheet_bounds[sname]
            for (r, c), f_str in formulas[sname].items():
                cell_lbl = _coord(r, c)
                all_refs = parsed_cache.get((sname, r, c), [])
                if not sheet_hidden.get(sname):
                    for rs in sorted(
                        {ref_sheet for ref_sheet, *_ in all_refs if sheet_hidden.get(ref_sheet)}
                    ):
                        add(
                            "hidden_in_total",
                            "medium",
                            sname,
                            cell_lbl,
                            f"{cell_lbl} pulls values from hidden sheet '{rs}'.",
                        )
                for func, args in _iter_agg_calls(f_str):
                    parsed_agg = _agg_family_and_args(func, args)
                    if parsed_agg is None:
                        continue
                    agg_family, skip_hidden_rows, range_args = parsed_agg

                    for arg in range_args:
                        arg_refs = _parse_refs(arg, sname, valid_sheets)
                        for rs, r1, c1, r2, c2, raw_ref in arg_refs:
                            if not skip_hidden_rows and func in ("SUM", "SUBTOTAL"):
                                _check_hidden_in_range(
                                    hidden_rows,
                                    hidden_cols,
                                    sname,
                                    add,
                                    rs,
                                    r1,
                                    c1,
                                    r2,
                                    c2,
                                    cell_lbl,
                                    _cell_nonzero_numeric,
                                )

                            if ":" not in raw_ref:
                                continue
                            t_max_r, t_max_c = sheet_bounds[rs]
                            this_rng = (rs, r1, c1, r2, c2)
                            missed: list[str] = []
                            if c1 == c2 and r2 > r1:
                                range_has_formulas = any(
                                    (rr_i, c1) in formulas[rs] for rr_i in range(r1, r2 + 1)
                                )
                                range_refs_own_col = any(
                                    any(
                                        o_s == rs and o_c1 <= c1 <= o_c2 and o_r2 < rr_i
                                        for o_s, _o_r1, o_c1, o_r2, o_c2, _ in parsed_cache.get(
                                            (rs, rr_i, c1), []
                                        )
                                    )
                                    for rr_i in range(r1, r2 + 1)
                                    if (rr_i, c1) in formulas[rs]
                                )
                                rr = r2 + 1
                                while rr <= t_max_r and not (rs == sname and rr == r and c1 == c):
                                    if not _cell_is_numeric_data(rs, rr, c1):
                                        break
                                    if not range_has_formulas and (rr, c1) in formulas[rs]:
                                        break
                                    if not any(
                                        o_s == rs and o_r1 <= rr <= o_r2 and o_c1 <= c1 <= o_c2
                                        for o_s, o_r1, o_c1, o_r2, o_c2, _ in all_refs
                                    ) and not _covered_by_peer_agg(
                                        sname, agg_family, False, r, c, this_rng, rs, rr, c1
                                    ):
                                        missed.append(_coord(rr, c1))
                                    rr += 1
                                rr = r1 - 1
                                while rr >= 1 and not (rs == sname and rr == r and c1 == c):
                                    if (
                                        _is_header_row(rs, rr, t_max_c)
                                        or _is_numeric_axis_row(rs, rr, c1, t_max_c)
                                        or not _cell_is_numeric_data(rs, rr, c1)
                                    ):
                                        break
                                    if (rr, c1) in formulas[rs]:
                                        if not range_has_formulas:
                                            break
                                        if not range_refs_own_col and any(
                                            o_s == rs and o_c1 <= c1 <= o_c2 and o_r2 < rr
                                            for o_s, _o_r1, o_c1, o_r2, o_c2, _ in parsed_cache.get(
                                                (rs, rr, c1), []
                                            )
                                        ):
                                            break
                                    if not any(
                                        o_s == rs and o_r1 <= rr <= o_r2 and o_c1 <= c1 <= o_c2
                                        for o_s, o_r1, o_c1, o_r2, o_c2, _ in all_refs
                                    ) and not _covered_by_peer_agg(
                                        sname, agg_family, False, r, c, this_rng, rs, rr, c1
                                    ):
                                        missed.append(_coord(rr, c1))
                                    rr -= 1
                            elif r1 == r2 and c2 > c1:
                                range_all_formulas = all(
                                    (r1, cc_i) in formulas[rs] for cc_i in range(c1, c2 + 1)
                                )
                                cc = c2 + 1
                                while cc <= t_max_c and not (rs == sname and r1 == r and cc == c):
                                    if not _cell_is_numeric_data(rs, r1, cc):
                                        break
                                    if not any(
                                        o_s == rs and o_r1 <= r1 <= o_r2 and o_c1 <= cc <= o_c2
                                        for o_s, o_r1, o_c1, o_r2, o_c2, _ in all_refs
                                    ) and not _covered_by_peer_agg(
                                        sname, agg_family, True, r, c, this_rng, rs, r1, cc
                                    ):
                                        missed.append(_coord(r1, cc))
                                    cc += 1
                                cc = c1 - 1
                                while cc >= 1 and not (rs == sname and r1 == r and cc == c):
                                    if cc == 1 and isinstance(raw_vals[rs].get((r1, 1)), str):
                                        break
                                    if _is_numeric_axis_col(rs, r1, cc, t_max_r) or not _cell_is_numeric_data(
                                        rs, r1, cc
                                    ):
                                        break
                                    if range_all_formulas and (r1, cc) not in formulas[rs]:
                                        break
                                    if not any(
                                        o_s == rs and o_r1 <= r1 <= o_r2 and o_c1 <= cc <= o_c2
                                        for o_s, o_r1, o_c1, o_r2, o_c2, _ in all_refs
                                    ) and not _covered_by_peer_agg(
                                        sname, agg_family, True, r, c, this_rng, rs, r1, cc
                                    ):
                                        missed.append(_coord(r1, cc))
                                    cc -= 1

                            if missed:
                                shown = ", ".join(missed[:5]) + ("..." if len(missed) > 5 else "")
                                verb = "averages" if func == "AVERAGE" else "sums"
                                add(
                                    "incomplete_total",
                                    "high",
                                    sname,
                                    cell_lbl,
                                    f"{cell_lbl} {verb} {raw_ref}, missing adjacent cell(s) {shown}.",
                                )

        _check_mixed_units(sheet_names, valid_sheets, formulas, raw_vals, cached_vals, add, _left_out)

        _check_filtered_totals(
            wb_f,
            sheet_names,
            valid_sheets,
            formulas,
            raw_vals,
            cached_vals,
            hidden_rows,
            add,
            circular_nodes,
            _left_out,
        )

        sheet_rank = {s: i for i, s in enumerate(sheet_names)}
        findings.sort(
            key=lambda f: (_SEVERITY_ORDER.get(f.severity, 9), sheet_rank.get(f.sheet, 999), f.cell, f.kind)
        )
        if len(findings) > MAX_FINDINGS:
            truncated = True
            findings = findings[:MAX_FINDINGS]

        return WorkbookReport(
            findings=[f.to_dict() for f in findings],
            formulas=formula_count,
            sheets=len(all_sheet_names),
            truncated=truncated,
        )
    finally:
        if wb_f is not None:
            wb_f.close()
        if wb_v is not None:
            wb_v.close()
