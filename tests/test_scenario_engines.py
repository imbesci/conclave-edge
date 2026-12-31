"""The calculator gives the same answer in the browser, on the server and in the Excel file.

The reference answers are conclave-core's `tests/scenario_cases.json`. Random calculators cover what nobody thought to write.
"""

from __future__ import annotations

import copy
import datetime as dt
import io
import json
import math
import random
import shutil
import subprocess
from pathlib import Path

import duke_sheets
import pytest
import session_svc
from edge_api.office.scenario_workbook import render
from openpyxl import load_workbook
from openpyxl.utils.datetime import to_excel
from session_svc.calculators.formula.finance import _FACTORS, _LOG_RATES
from session_svc.calculators.formula.grammar import FUNCTIONS, Failure
from session_svc.calculators.model.document import Model
from session_svc.calculators.model.formats import format_input, format_value
from session_svc.calculators.model.normalising import load, normalise
from session_svc.calculators.workbook.layout.workbook import workbook

HERE = Path(__file__).parent
CASES_FILE = Path(session_svc.__file__).parents[4] / "tests" / "scenario_cases.json"


@pytest.fixture(scope="module")
def cases() -> dict:
    if not CASES_FILE.exists():
        pytest.skip("needs a checkout of conclave-core beside this one")
    return json.loads(CASES_FILE.read_text())


def in_browser(jobs: list[tuple[Model, list[dict]]]) -> list[list[dict]]:
    """Run each model for each set of values with the web app's own engine."""
    node = shutil.which("node")
    if not node:
        pytest.skip("needs Node")
    sent = [{"document": m.doc, "order": m.order, "runs": runs} for m, runs in jobs]
    done = subprocess.run(
        [node, "--experimental-strip-types", "--no-warnings", str(HERE / "scenario_engine_runner.mjs")],
        input=json.dumps(sent),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if "bad option" in done.stderr:
        pytest.skip("needs Node 22 or later")
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout)


def close(a, b, rel: float = 1e-9) -> bool:
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(close(x, y, rel) for x, y in zip(a, b, strict=True))
    if isinstance(a, (bool, str)) or isinstance(b, (bool, str)) or a is None or b is None:
        return a is b or a == b and type(a) is type(b)
    return math.isclose(a, b, rel_tol=rel, abs_tol=1e-9)


def plain(v):
    return [plain(x) for x in v] if isinstance(v, list) else None if isinstance(v, Failure) else v


def test_both_engines_give_the_reference_answers(cases):
    models, wanted = [], []
    for case in cases["expressions"]:
        doc = copy.deepcopy(cases["context"])
        doc["formulas"].append({"name": "answer", "formula": case[0]})
        models.append((load(normalise({**doc, "outputs": ["answer"]})[0]), [{}]))
        wanted.append([{"answer": case[1]}])
    for case in cases["documents"]:
        models.append((load(normalise(case["document"])[0]), [r["values"] for r in case["runs"]]))
        wanted.append([r["expect"] for r in case["runs"]])
    for (model, runs), want, got in zip(models, wanted, in_browser(models), strict=True):
        for values, expect, found in zip(runs, want, got, strict=True):
            here = model.run(model.read_values(values)).values
            for name, answer in expect.items():
                about = (model.formulas[name]["formula"], values)
                assert close(plain(here[name]), answer), ("server", about, here[name], answer)
                assert close(found["values"][name], answer), ("browser", about, found["values"][name], answer)


INPUTS = [
    {"name": "amount", "type": "currency", "unit": "$m", "default": 120.5, "min": -500, "max": 2000},
    {"name": "rate", "type": "percent", "default": 6.25, "min": -20, "max": 40},
    {"name": "spread", "type": "bps", "default": 325, "min": 0, "max": 2000},
    {"name": "leverage", "type": "multiple", "default": 4.5, "min": 0, "max": 12},
    {"name": "years", "type": "number", "unit": "years", "default": 5, "min": 1, "max": 30, "step": 1},
    {"name": "closing_day", "type": "date", "default": "2026-06-30"},
    {"name": "rating", "type": "choice", "options": ["BB", "B", "CCC"], "default": "B"},
    {"name": "sweep", "type": "switch", "default": True},
    {
        "name": "growth",
        "type": "percent",
        "per_period": True,
        "default": [4, 3, -2, 0, 5],
        "min": -50,
        "max": 50,
    },
]
TABLES = [
    {"name": "advance", "type": "percent", "keys": ["BB", "B", "CCC"], "values": [70, 55.5, 20]},
    {"name": "grid", "type": "bps", "keys": [0, 2.5, 4, 6], "values": [200, 275, 350.5, 500]},
]


class Maker:
    """Writes random formulas that pass the checks, out of the names made so far."""

    def __init__(self, rng: random.Random) -> None:
        self.rng = rng
        self.scalars = ["amount", "rate", "spread", "leverage", "years"]
        self.series = ["growth"]

    def number(self, depth: int, each: bool) -> str:
        r = self.rng
        if depth <= 0 or r.random() < 0.15:
            pool = [
                *self.scalars,
                *self.scalars,
                *(self.series * 3 if each else []),
                *(["period"] if each else []),
                "periods",
                "0",
                "1",
                "2.5",
                "3%",
                "50bps",
                str(round(r.uniform(-20, 200), 2)),
            ]
            pick = r.choice(pool)
            return f"({pick})" if pick.startswith("-") else pick
        a, b = (lambda: self.number(depth - 1, each)), (lambda: self.number(depth - 2, each))
        kind = r.randrange(16)
        if kind < 6:
            return f"({a()} {r.choice('+-*/+-*')} {b()})"
        if kind == 6:
            return f"if({self.test(depth - 1, each)}, {a()}, {b()})"
        if kind == 7:
            return f"{r.choice(['min', 'max', 'sum', 'avg'])}({a()}, {b()}, {b()})"
        if kind == 8:
            whole = self.number(depth - 1, True)
            return f"{r.choice(['min', 'max', 'sum', 'avg'])}({whole})"
        if kind == 9:
            return f"{r.choice(['abs', 'floor', 'ceil', 'sqrt', 'ln'])}({a()})"
        if kind == 10:
            return f"round({a()}, {r.choice([0, 1, 2, 4, -1])})"
        if kind == 11:
            return f"({a()} ^ {r.choice([2, 3, 0.5, 0, 1])})"
        if kind == 12:
            return r.choice([f"lookup(grid, {a()})", "lookup(advance, rating)", f"exp({b()} / 100)"])
        if kind == 13:
            fn = r.choice(["pmt", "pv", "fv"])
            return f"{fn}({r.choice(['rate', 'rate / 12', 'spread'])}, years, {b()}, {b()})"
        if kind == 14:
            series = r.choice(self.series)
            return r.choice(
                [
                    f"npv(rate, {b()}, {series})",
                    f"last({series})",
                    f"first({series})",
                    f"at({series}, {r.randint(1, 5)})",
                ]
            )
        return r.choice(
            [
                "yearfrac(closing_day, edate(closing_day, 18))",
                "year(edate(closing_day, years))",
                f"(-{a()})" if not each else f"prev({r.choice(self.series)}, {b()})",
            ]
        )

    def test(self, depth: int, each: bool) -> str:
        r = self.rng
        kind = r.randrange(6)
        if depth <= 0 or kind < 3:
            return f"{self.number(depth - 1, each)} {r.choice(['<', '<=', '>', '>=', '=', '!='])} {self.number(depth - 1, each)}"
        if kind == 3:
            return r.choice(["sweep", 'rating = "BB"', "rating != 'CCC'", "not sweep"])
        joined = f"{self.test(depth - 2, each)} {r.choice(['and', 'or'])} {self.test(depth - 2, each)}"
        return joined if kind == 4 else f"not ({joined})"


def random_calculator(seed: int) -> Model:
    rng = random.Random(seed)
    make, formulas = Maker(rng), []
    formulas.append(
        {"name": "sales", "formula": "prev(sales, amount) * (1 + growth)", "format": "currency", "unit": "$m"}
    )
    make.series.append("sales")
    for k in range(rng.randint(3, 7)):
        each = rng.random() < 0.5
        name = f"{'each' if each else 'one'}_{k}"
        body = make.number(3, each)
        if each and rng.random() < 0.4:
            body = f"prev({name}, {make.number(0, False)}) * 0.5 + {body}"
        elif each:
            body = f"{body} + period * 0"
        formulas.append(
            {"name": name, "formula": body, "format": rng.choice(["number", "percent", "multiple", "bps"])}
        )
        (make.series if each else make.scalars).append(name)
    ends = [f["name"] for f in formulas if f["name"].startswith("one_")]
    formulas.append(
        {"name": "answer", "formula": f"sum({make.series[-1]}) + {ends[-1] if ends else 'amount'}"}
    )
    doc = {
        "title": f"Random {seed}",
        "periods": 5,
        "inputs": INPUTS,
        "tables": TABLES,
        "formulas": formulas,
        "outputs": ["answer", *ends],
        "sensitivity": {
            "output": "answer",
            "rows": {"input": "amount"},
            "columns": {"input": rng.choice(["rate", "leverage", "rating"])},
        },
        "cases": [{"name": "Other", "values": random_values(rng)}],
    }
    return load(normalise(doc, saved=True)[0])


def random_values(rng: random.Random) -> dict:
    every = {
        "amount": round(rng.uniform(-100, 900), 2),
        "rate": rng.choice([0, 0, -5, 12.5, 33]),
        "leverage": rng.choice([0, 2.5, 6, 11.75]),
        "years": rng.randint(1, 30),
        "rating": rng.choice(["BB", "B", "CCC"]),
        "sweep": rng.random() < 0.5,
        "growth": [round(rng.uniform(-20, 20), 1) for _ in range(5)],
        "closing_day": rng.choice(["2028-02-29", "2025-12-31"]),
    }
    return {k: v for k, v in every.items() if rng.random() < 0.6}


def test_both_engines_agree_on_random_calculators():
    rng = random.Random(7)
    jobs = [(random_calculator(seed), [{}, *(random_values(rng) for _ in range(3))]) for seed in range(150)]
    answered = failed = 0
    for (model, runs), got in zip(jobs, in_browser(jobs), strict=True):
        for values, found in zip(runs, got, strict=True):
            values = model.read_values(values)
            run = model.run(values)
            for name, f in model.formulas.items():
                here = plain(run.values[name])
                about = (model.doc["title"], name, f["formula"], values)
                assert close(here, found["values"][name]), (about, here, found["values"][name])
                for v in here if isinstance(here, list) else [here]:
                    answered, failed = answered + (v is not None), failed + (v is None)
            results = [
                {"name": r.name, "label": r.label, "text": r.text, "tone": r.tone, "reason": r.reason}
                for r in model.results(run)
            ]
            assert results == [{k: v for k, v in r.items() if k != "value"} for r in found["results"]]
            assert [
                format_input(i, values.get(i["name"], i["default"])) for i in model.doc["inputs"]
            ] == found["inputs"]
            for f, texts in zip(model.doc["formulas"], found["texts"], strict=True):
                v = run.values[f["name"]]
                assert texts == [
                    format_value(x, f["format"], f.get("unit", ""))
                    for x in (v if isinstance(v, list) else [v])
                ]
            for row, other in zip(model.grid(base=run), found["grid"], strict=True):
                assert close(plain(row), other)
    assert answered > 5000 and failed > 100


def recalculated(model: Model, values: dict) -> tuple[dict, dict]:
    """The workbook for ``values``: every formula cell's stored value, and what a spreadsheet makes of it."""
    data = render(workbook(model, values))
    shown, live = load_workbook(io.BytesIO(data), data_only=True), load_workbook(io.BytesIO(data))
    book = duke_sheets.Workbook.from_bytes(data)
    book.calculate()
    stored, found = {}, {}
    for index, name in enumerate(live.sheetnames):
        sheet = book.get_sheet(index)
        for row in live[name].iter_rows():
            for cell in row:
                if cell.data_type == "f":
                    at = f"{name}!{cell.coordinate}"
                    value = shown[name][cell.coordinate].value
                    stored[at] = to_excel(value) if isinstance(value, dt.datetime) else value
                    got = sheet.get_calculated_value(cell.coordinate)
                    found[at] = (cell.value, got)
    return stored, found


def same_in_excel(stored, got) -> bool:
    if stored == "#N/A":
        return got.is_error
    if isinstance(stored, bool):
        return got.as_boolean() is stored
    if isinstance(stored, str) or stored is None:
        return (got.as_text() or "") == (stored or "")
    return got.is_number and math.isclose(stored, got.as_number(), rel_tol=1e-7, abs_tol=1e-7)


def check_workbook(model: Model, values: dict) -> int:
    stored, found = recalculated(model, values)
    wrong = [
        (at, found[at][0], str(found[at][1]), stored[at])
        for at in stored
        if not same_in_excel(stored[at], found[at][1])
    ]
    assert not wrong, (model.doc["title"], values, wrong[:5])
    return len(stored)


def test_the_workbook_recalculates_to_the_same_numbers(cases):
    for case in cases["documents"]:
        doc = {
            **case["document"],
            "cases": [
                {"name": "Rates up", "values": {"rate": 14}},
                {"name": "Slower", "values": {"repay": 10}},
            ],
            "sensitivity": {
                "output": "lowest_cover",
                "rows": {"input": "rate"},
                "columns": {"input": "repay"},
            },
        }
        model = load(normalise(doc)[0])
        for run in case["runs"]:
            assert check_workbook(model, model.read_values(run["values"])) > 100


def test_random_calculators_recalculate_to_the_same_numbers_in_excel():
    rng = random.Random(11)
    checked = sum(check_workbook(random_calculator(seed), random_values(rng)) for seed in range(1000, 1060))
    assert checked > 10_000


NOT_LIKE_EXCEL = {
    "0.1 + 0.2 = 0.3",
    "0.1 + 0.2 > 0.3",
    "0.1 + 0.2 != 0.3",
    "round(1.005, 2)",
    "round(0.285 * 100, 0)",
    "1e200 * 1e200",
    "1e300 * -1e300",
    "fv(1000%, 500, -1)",
}
WE_REFUSE = {"irr(-100, 230, -132)"}


def test_every_function_gives_the_reference_answer_in_excel(cases):
    checks = [c for c in cases["expressions"] if c[0] not in NOT_LIKE_EXCEL | WE_REFUSE]
    for start in range(0, len(checks), 70):
        doc = copy.deepcopy(cases["context"])
        doc["formulas"] += [
            {"name": f"x{k}", "formula": c[0]} for k, c in enumerate(checks[start : start + 70])
        ]
        check_workbook(load(normalise({**doc, "outputs": ["x0"]})[0]), {})


def test_text_in_the_workbook_never_becomes_a_formula():
    evil = '=HYPERLINK("http://example.test","x")'
    doc = {
        "title": evil,
        "description": "+1+1",
        "outputs": [{"name": "total", "label": "@SUM(1)", "note": "-2+3"}],
        "inputs": [
            {"name": "a", "label": evil, "default": 2, "note": "=1+1", "group": "+x"},
            {"name": "kind", "type": "choice", "options": ["=1+1", "Plain, with comma"], "default": "=1+1"},
        ],
        "formulas": [{"name": "total", "label": "-1", "formula": 'if(kind = "=1+1", a, 0)', "note": evil}],
        "cases": [{"name": "=2+2", "values": {"a": 3}}],
    }
    model = load(normalise(doc)[0])
    data = render(workbook(model, {}))
    book = load_workbook(io.BytesIO(data))
    texts = 0
    for ws in book:
        for row in ws.iter_rows():
            for cell in row:
                if isinstance(cell.value, str) and cell.value[:1] in tuple("=+-@"):
                    if cell.data_type == "f":
                        assert "HYPERLINK" not in cell.value and "2+2" not in cell.value
                    else:
                        texts += 1
                        assert cell.data_type == "s" and cell.quotePrefix
    assert texts >= 8
    assert load_workbook(io.BytesIO(data), data_only=True)["Summary"]["B5"].value == 2


def test_a_calculator_too_long_to_repeat_keeps_fixed_results():
    doc = {
        "title": "Long",
        "periods": 60,
        "inputs": [{"name": "a", "default": 5}, {"name": "b", "default": 5}],
        "formulas": [
            {"name": "f0", "formula": "a + b * period"},
            *({"name": f"f{k}", "formula": f"f{k - 1} * 1.01 + a"} for k in range(1, 9)),
            {"name": "total", "formula": "sum(f8)"},
        ],
        "outputs": ["total"],
        "sensitivity": {"output": "total", "rows": {"input": "a"}, "columns": {"input": "b"}},
        "cases": [{"name": "Up", "values": {"a": 6}}],
    }
    model = load(normalise(doc)[0])
    plan = workbook(model, {})
    assert not any(s["name"].endswith("workings") for s in plan["sheets"])
    ws = load_workbook(io.BytesIO(render(plan)))["Sensitivity"]
    grid = model.grid()
    assert close([[ws.cell(6 + r, 2 + c).value for c in range(5)] for r in range(5)], grid)
    check_workbook(model, {"a": 7})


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
