from __future__ import annotations

import io
import math
import random

import duke_sheets
from edge_api.office.scenario_workbook import render
from openpyxl import load_workbook
from session_svc.calculators.formula.finance import _FACTORS, _LOG_RATES
from session_svc.calculators.formula.grammar import FUNCTIONS, Failure
from session_svc.calculators.model.normalising import load, normalise
from session_svc.calculators.workbook.layout.workbook import workbook

from tests.calculators.engines.helpers import check_workbook, close, in_browser, plain, recalculated


def test_xirr_with_leading_zeros_matches_across_python_browser_and_excel():
    for cfs, dates in [
        ([0, -100, 121], ["2025-01-01", "2026-01-01", "2027-01-01"]),
        ([0, 0, -100, 121], ["2025-01-01", "2025-06-01", "2026-01-01", "2027-01-01"]),
    ]:
        doc = {
            "title": "XIRR leading zero",
            "periods": len(cfs),
            "inputs": [
                {
                    "name": "cf",
                    "type": "currency",
                    "per_period": True,
                    "min": -500,
                    "max": 500,
                    "default": cfs,
                },
                {"name": "dt", "type": "date", "per_period": True, "default": dates},
            ],
            "formulas": [{"name": "r", "formula": "xirr(cf, dt)", "format": "percent"}],
            "outputs": ["r"],
        }
        model = load(normalise(doc)[0])
        py_val = model.run().values["r"]
        ts_val = in_browser([(model, [{}])])[0][0]["values"]["r"]
        assert math.isclose(py_val, 0.21, rel_tol=1e-6)
        assert math.isclose(ts_val, 0.21, rel_tol=1e-6)

        _, found = recalculated(model, {})
        excel_cell = found["Summary!B5"][1]
        assert excel_cell.is_number and math.isclose(excel_cell.as_number(), 0.21, rel_tol=1e-6), (
            f"Excel XIRR diverged from Python ({py_val:.6f}) and TS ({ts_val:.6f}): Summary!B5={excel_cell}"
        )
        assert check_workbook(model, {}) > 0


def test_xirr_and_irr_grid_edge_cases_match_in_browser_and_excel():
    x0 = _FACTORS[200]
    cfs_grid = [-x0 * 1000.0, 1000.0, -x0 * 1000.0, 1000.0]
    val = 0.0
    for v in cfs_grid[::-1]:
        val = val * x0 + v
    cfs_grid[0] -= val

    u0 = _LOG_RATES[200]
    cfs_xgrid = [-1000.0, 1000.0 * math.exp(u0), -1000.0, 1000.0 * math.exp(u0)]
    origin = 3.0 if u0 < 0 else 0.0
    val_x = sum(v * math.exp(-u0 * (k - origin)) for k, v in enumerate(cfs_xgrid))
    cfs_xgrid[0] -= val_x * math.exp(-u0 * origin)

    docs = [
        {
            "title": "Same day offsetting",
            "periods": 2,
            "inputs": [
                {
                    "name": "cf",
                    "type": "currency",
                    "per_period": True,
                    "min": -500,
                    "max": 500,
                    "default": [-100, 100],
                },
                {"name": "dt", "type": "date", "per_period": True, "default": ["2025-01-01", "2025-01-01"]},
            ],
            "formulas": [{"name": "r", "formula": "xirr(cf, dt)", "format": "percent"}],
            "outputs": ["r"],
        },
        {
            "title": "Lead zero same day offsetting",
            "periods": 3,
            "inputs": [
                {
                    "name": "cf",
                    "type": "currency",
                    "per_period": True,
                    "min": -500,
                    "max": 500,
                    "default": [0, -100, 100],
                },
                {
                    "name": "dt",
                    "type": "date",
                    "per_period": True,
                    "default": ["2025-01-01", "2026-01-01", "2026-01-01"],
                },
            ],
            "formulas": [{"name": "r", "formula": "xirr(cf, dt)", "format": "percent"}],
            "outputs": ["r"],
        },
        {
            "title": "IRR interior grid root",
            "periods": 4,
            "inputs": [
                {
                    "name": "cf",
                    "type": "number",
                    "per_period": True,
                    "min": -5000,
                    "max": 5000,
                    "default": cfs_grid,
                }
            ],
            "formulas": [{"name": "r", "formula": "irr(cf)", "format": "percent"}],
            "outputs": ["r"],
        },
        {
            "title": "XIRR interior grid root",
            "periods": 4,
            "inputs": [
                {
                    "name": "cf",
                    "type": "number",
                    "per_period": True,
                    "min": -50000,
                    "max": 50000,
                    "default": cfs_xgrid,
                },
                {
                    "name": "dt",
                    "type": "date",
                    "per_period": True,
                    "default": ["2025-01-01", "2026-01-01", "2027-01-01", "2028-01-01"],
                },
            ],
            "formulas": [{"name": "r", "formula": "xirr(cf, dt)", "format": "percent"}],
            "outputs": ["r"],
        },
    ]
    models = [load(normalise(d)[0]) for d in docs]
    ts_runs = in_browser([(m, [{}]) for m in models])
    expected = [None, None, 1.0 / x0 - 1.0, math.exp(u0) - 1.0]
    for model, ts_run, want in zip(models, ts_runs, expected, strict=True):
        py_v = plain(model.run().values["r"])
        ts_v = ts_run[0]["values"]["r"]
        assert close(py_v, want) and close(ts_v, want), (model.doc["title"], py_v, ts_v, want)
        check_workbook(model, {})


def test_generated_edge_cases_agree_across_python_browser_and_excel():
    """Generated 3-way parity check across every function: zeros, blanks, one value, same date, out-of-order dates,
    negative rates, no answer, several answers, very large and very small numbers.
    """
    rng = random.Random(20260708)
    covered: set[str] = set()

    def mk(
        title: str,
        formulas: list[str],
        *,
        inputs=None,
        tables=None,
        periods: int | None = None,
        per_period: list[tuple[str, str]] = (),
    ):
        f_list = [{"name": n, "label": f"Step {n}", "formula": expr} for n, expr in per_period]
        f_list += [
            {"name": f"f{i}", "label": f"Check {i}", "formula": expr} for i, expr in enumerate(formulas)
        ]
        doc = {
            "title": title,
            "inputs": inputs or [{"name": "x", "default": 1}],
            "formulas": f_list,
            "outputs": ["f0"],
        }
        if tables:
            doc["tables"] = tables
        if periods is not None:
            doc["periods"] = periods
        return doc

    def note(fn: str, expr: str) -> str:
        covered.add(fn)
        return expr

    edge_nums = [
        "0",
        "1",
        "-1",
        "0.5",
        "-0.5",
        "1e-15",
        "-1e-15",
        "1e-12",
        "1e-8",
        "1e-4",
        "100",
        "-100",
        "1e8",
        "1e15",
        "1e100",
        "-1e100",
        "1e200",
        "1e-200",
    ]
    edge_rates = [
        "-1.5",
        "-1",
        "-0.99",
        "-0.5",
        "-1e-12",
        "0",
        "1e-15",
        "1e-12",
        "1e-8",
        "0.05",
        "0.5",
        "10",
        "1e6",
    ]
    edge_ns = ["-5", "0", "0.5", "1", "5", "10", "50", "500"]
    edge_days = ["-10", "0", "60", "61", "45351", "45658", "45658.7", "109574", "109575", "1e6"]

    scalar_formulas = [
        note("if", "if(true, 1, 1 / 0)"),
        note("if", "if(false, 1 / 0, 2)"),
        note("if", "if(1 / 0 > 0, 1, 2)"),
        note("and", "and(true)"),
        note("and", "and(true, false)"),
        note("and", "and(false, 1 / 0 > 0)"),
        note("or", "or(false)"),
        note("or", "or(true, 1 / 0 > 0)"),
        note("not", "not(false)"),
        note("not", "not(1 / 0 > 0)"),
        note("sum", "sum(0)"),
        note("avg", "avg(0)"),
        note("min", "min(0)"),
        note("max", "max(0)"),
        note("sum", "sum(1e308, 1e308)"),
        note("avg", "avg(1e308, 1e308)"),
        note("round", "round(1e300, 12)"),
        note("round", "round(0, 2)"),
        note("exp", "exp(709.5)"),
        note("exp", "exp(709.78)"),
        note("exp", "exp(709.79)"),
        note("pmt", "pmt(1e-15, 10, 1000)"),
        note("pmt", "pmt(1e-12, 10, 1e12, -1e12)"),
        note("pv", "pv(1e-15, 10, 100, 1000)"),
        note("fv", "fv(1e-15, 10, 100, 1000)"),
        note("npv", "npv(1e200, 100, 200)"),
        note("npv", "npv(0, 0)"),
        note("date", "date(1900, 3, 1)"),
        note("date", "date(1900, 1, 61)"),
        note("date", "date(2100, 2, 29)"),
        note("date", "date(2025, 1, 0.1 + 0.2 + 0.7)"),
        note("edate", "edate(45658, 0.1 + 0.2 + 0.7)"),
        note("irr", "irr(0)"),
        note("irr", "irr(-100)"),
        note("irr", "irr(-100, 1)"),
        note("irr", "irr(-100, 0.5)"),
        note("irr", "irr(-100, 1e8)"),
        note("irr", "irr(-1e-12, 1.21e-12)"),
        note("irr", "irr(-1e12, 1.21e12)"),
        note("irr", "irr(-100, 230, -132)"),
        note("irr", "irr(-100, 230, -140)"),
    ]

    for _ in range(30):
        a, b = rng.choice(edge_nums), rng.choice(edge_nums)
        scalar_formulas += [
            note("pow", f"pow({a}, {rng.choice(['-3', '-1', '-0.5', '0', '0.5', '1', '2', '3', '100'])})"),
            note("sqrt", f"sqrt({a})"),
            note("ln", f"ln({a})"),
            note(
                "exp",
                f"exp({rng.choice(['-1000', '-10', '-1e-12', '0', '1e-12', '10', '700', '709.5', '710', '1000'])})",
            ),
            note("abs", f"abs({a})"),
            note("floor", f"floor({a})"),
            note("ceil", f"ceil({a})"),
            note("round", f"round({a}, {rng.choice([-2, 0, 2, 6, 12])})"),
            note("sum", f"sum({a}, {b})"),
            note("avg", f"avg({a}, {b})"),
            note("min", f"min({a}, {b})"),
            note("max", f"max({a}, {b})"),
        ]
        r, n, x, y = (
            rng.choice(edge_rates),
            rng.choice(edge_ns),
            rng.choice(edge_nums[:13]),
            rng.choice(edge_nums[:13]),
        )
        scalar_formulas += [
            note("pmt", f"pmt({r}, {n}, {x}, {y})"),
            note("pv", f"pv({r}, {n}, {x}, {y})"),
            note("fv", f"fv({r}, {n}, {x}, {y})"),
            note("npv", f"npv({r}, {x}, {y}, {rng.choice(edge_nums[:13])})"),
        ]
        d = rng.choice(edge_days)
        scalar_formulas += [
            note("year", f"year({d})"),
            note("month", f"month({d})"),
            note("day", f"day({d})"),
            note("edate", f"edate({d}, {rng.choice(['-12', '-1', '0', '1', '1.5', '12', '48', '5000'])})"),
            note("yearfrac", f"yearfrac({d}, {rng.choice(edge_days)})"),
            note(
                "date",
                f"date({rng.choice(['1850', '1900', '2024', '2025.5', '2100', '2199', '2200'])}, {rng.choice(['-1', '0', '1', '1.5', '2', '3', '12', '14'])}, {rng.choice(['-1', '0', '1', '1.5', '28', '29', '31', '61'])})",
            ),
        ]

    docs = [mk(f"scalar_edges_{i}", scalar_formulas[i : i + 70]) for i in range(0, len(scalar_formulas), 70)]

    docs.append(
        mk(
            "lookup_edges",
            [
                note("lookup", f"lookup(tnum, {k})")
                for k in (
                    "-100",
                    "-10.0001",
                    "-10 - 1e-13",
                    "-10",
                    "-1e-13",
                    "0",
                    "1e-13",
                    "2.9999999999999",
                    "3",
                    "1000000 - 1e-7",
                    "1000000",
                    "1e12",
                )
            ]
            + [note("lookup", "lookup(tstr, c)")],
            inputs=[{"name": "c", "type": "choice", "options": ["A", "B"], "default": "A"}],
            tables=[
                {"name": "tnum", "type": "number", "keys": [-10, 0, 3, 1000000], "values": [5, 10, 20, 30]},
                {"name": "tstr", "type": "bps", "keys": ["A", "B"], "values": [150, 250]},
            ],
        )
    )

    docs.append(
        mk(
            "one_period_edges",
            [
                note("sum", "sum(s)"),
                note("avg", "avg(s)"),
                note("min", "min(s)"),
                note("max", "max(s)"),
                note("first", "first(s)"),
                note("last", "last(s)"),
                note("at", "at(s, 1)"),
                note("at", "at(s, 0)"),
                note("at", "at(s, 2)"),
                note("irr", "irr(s)"),
                note("xirr", "xirr(s, d)"),
                note("npv", "npv(0.1, s)"),
                note("last", "last(acc)"),
            ],
            inputs=[
                {"name": "s", "per_period": True, "default": [-100]},
                {"name": "d", "type": "date", "per_period": True, "default": ["2025-01-01"]},
            ],
            per_period=[("acc", note("prev", "prev(acc, 10) + s"))],
            periods=1,
        )
    )

    docs.append(
        mk(
            "series_edges",
            [
                note("first", "first(1 / (2 - period))"),
                note("last", "last(1 / (2 - period))"),
                note("at", "at(1 / (2 - period), 1)"),
                note("at", "at(1 / (2 - period), 2)"),
                note("at", "at(s, 0)"),
                note("at", "at(s, 4)"),
                note("at", "at(s, 1.5)"),
                note("at", "at(s, 0.1 + 0.2 + 2.7)"),
                note("sum", "sum(acc)"),
                note("last", "last(acc)"),
            ],
            inputs=[{"name": "s", "per_period": True, "default": [0, 10, -20]}],
            per_period=[("acc", note("prev", "prev(acc, 5) * 2 + s"))],
            periods=3,
        )
    )

    fixed_schedules = [
        ([0, -100, 121], ["2025-01-01", "2026-01-01", "2027-01-01"]),
        ([0, 0, -100, 121], ["2025-01-01", "2025-06-01", "2026-01-01", "2027-01-01"]),
        ([0, 0, 0], ["2025-01-01", "2026-01-01", "2027-01-01"]),
        ([-100, 100], ["2025-01-01", "2025-01-01"]),
        ([0, -100, 100], ["2025-01-01", "2026-01-01", "2026-01-01"]),
        ([-100, 100, 0], ["2025-01-01", "2025-01-01", "2026-01-01"]),
        ([-100, 100, 50], ["2025-01-01", "2025-01-01", "2026-01-01"]),
        ([-100, 100, 50, -50], ["2025-01-01", "2025-01-01", "2026-01-01", "2026-01-01"]),
        ([-100, 50, -50, 121], ["2025-01-01", "2025-06-01", "2025-06-01", "2026-01-01"]),
        ([-100, 121, 50], ["2025-01-01", "2027-01-01", "2026-01-01"]),
        ([-100, 121, 50], ["2026-01-01", "2025-01-01", "2027-01-01"]),
        ([0, -100, 121], ["2026-01-01", "2025-01-01", "2027-01-01"]),
        ([-100, 1], ["2025-01-01", "2026-01-01"]),
        ([-100, 0.5], ["2025-01-01", "2026-01-01"]),
        ([-100, 110], ["2025-01-01", "2025-01-02"]),
        ([-100, 230, -132], ["2025-01-01", "2026-01-01", "2027-01-01"]),
        ([-100, 230, -140], ["2025-01-01", "2026-01-01", "2027-01-01"]),
        ([-1e-12, 1.21e-12], ["2025-01-01", "2026-01-01"]),
        ([-1e12, 1.21e12], ["2025-01-01", "2026-01-01"]),
    ]
    cf_pool = [0, 0, -100, -50, -1, 1, 50, 100, 121, 230, -132, 1e-8, -1e-8, 1e8, -1e8]
    dt_pool = [
        "2025-01-01",
        "2025-01-01",
        "2025-01-02",
        "2025-06-01",
        "2026-01-01",
        "2026-01-01",
        "2027-01-01",
        "2024-06-01",
    ]
    gen_schedules = []
    for k in range(75):
        n = rng.choice([2, 3, 4, 5])
        cfs = [rng.choice(cf_pool) for _ in range(n)]
        dts = [rng.choice(dt_pool) for _ in range(n)]
        if k % 3 == 0:
            dts.sort()
        if k % 5 == 0:
            cfs[0] = 0
        gen_schedules.append((cfs, dts))

    for k, (cfs, dts) in enumerate([*fixed_schedules, *gen_schedules]):
        docs.append(
            mk(
                f"schedule_{k}",
                [
                    note("irr", "irr(cf)"),
                    note("xirr", "xirr(cf, dt)"),
                    note("npv", "npv(0.05, cf)"),
                    note("npv", "npv(-0.5, cf)"),
                    note("sum", "sum(cf)"),
                    note("avg", "avg(cf)"),
                    note("min", "min(cf)"),
                    note("max", "max(cf)"),
                    note("first", "first(cf)"),
                    note("last", "last(cf)"),
                ],
                inputs=[
                    {"name": "cf", "per_period": True, "default": cfs},
                    {"name": "dt", "type": "date", "per_period": True, "default": dts},
                ],
                periods=len(cfs),
            )
        )

    assert covered == set(FUNCTIONS), f"Uncovered functions: {set(FUNCTIONS) - covered}"

    models = [load(normalise(d)[0]) for d in docs]
    ts_runs = in_browser([(m, [{}]) for m in models])
    checked = answered = failed = multi_root_refused = 0
    for model, ts_run in zip(models, ts_runs, strict=True):
        py_run = model.run()
        ts_vals = ts_run[0]["values"]
        data = render(workbook(model, {}))
        live = load_workbook(io.BytesIO(data))
        book = duke_sheets.Workbook.from_bytes(data)
        book.calculate()
        ws_live = live["Workings"]
        ws_calc = book.get_sheet(live.sheetnames.index("Workings"))
        row_by_label = {
            ws_live.cell(r, 1).value: r for r in range(5, ws_live.max_row + 1) if ws_live.cell(r, 1).value
        }
        for f in model.doc["formulas"]:
            name = f["name"]
            if name in model.per_period:
                continue
            checked += 1
            py_v = py_run.values[name]
            ts_v = ts_vals[name]
            ex_v = ws_calc.get_calculated_value(f"D{row_by_label[f['label']]}")
            py_err = isinstance(py_v, Failure)
            ts_err = ts_v is None
            ex_err = ex_v.is_error or (ex_v.is_number and not math.isfinite(ex_v.as_number()))

            assert py_err == ts_err, ("py!=ts err", model.doc["title"], f["formula"], py_v, ts_v)
            if py_err:
                failed += 1
                if "more than one rate" in py_v.reason:
                    multi_root_refused += 1
                    continue
                assert ex_err, ("py!=excel err", model.doc["title"], f["formula"], py_v, str(ex_v))
            else:
                answered += 1
                if isinstance(py_v, bool):
                    assert ts_v is py_v and ex_v.as_boolean() is py_v, (
                        model.doc["title"],
                        f["formula"],
                        py_v,
                        ts_v,
                        str(ex_v),
                    )
                else:
                    assert isinstance(ts_v, (int, float)) and math.isclose(
                        py_v, ts_v, rel_tol=1e-9, abs_tol=1e-9
                    ), (
                        "py!=ts val",
                        model.doc["title"],
                        f["formula"],
                        py_v,
                        ts_v,
                    )
                    assert ex_v.is_number and math.isclose(
                        py_v, ex_v.as_number(), rel_tol=1e-6, abs_tol=1e-6
                    ), (
                        "py!=excel val",
                        model.doc["title"],
                        f["formula"],
                        py_v,
                        str(ex_v),
                    )
    assert checked > 1600 and answered > 1000 and failed > 300 and multi_root_refused >= 2
