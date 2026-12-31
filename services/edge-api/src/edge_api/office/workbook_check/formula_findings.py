from __future__ import annotations

from collections import defaultdict
from typing import Any

from openpyxl.utils import column_index_from_string

from edge_api.office.workbook_check.cells import _coord, _is_number, _strip_strings
from edge_api.office.workbook_check.limits import _EXT_LINK_RE, EXCEL_ERRORS, MAX_COLS, MAX_RANGE_EXPAND
from edge_api.office.workbook_check.references import _parse_refs, _tarjan_cycles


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
