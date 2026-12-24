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
from edge_api.scenario_workbook import render
from openpyxl import load_workbook
from openpyxl.utils.datetime import to_excel
from session_svc.scenario_lang import Failure
from session_svc.scenario_model import Model, format_input, format_value, load, normalise
from session_svc.scenario_xlsx import workbook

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
        input=json.dumps(sent), capture_output=True, text=True, timeout=120, check=False,
    )  # fmt: skip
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


# ------------------------------------------------------------------------------------------- random calculators

INPUTS = [
    {"name": "amount", "type": "currency", "unit": "$m", "default": 120.5, "min": -500, "max": 2000},
    {"name": "rate", "type": "percent", "default": 6.25, "min": -20, "max": 40},
    {"name": "spread", "type": "bps", "default": 325, "min": 0, "max": 2000},
    {"name": "leverage", "type": "multiple", "default": 4.5, "min": 0, "max": 12},
    {"name": "years", "type": "number", "unit": "years", "default": 5, "min": 1, "max": 30, "step": 1},
    {"name": "closing_day", "type": "date", "default": "2026-06-30"},
    {"name": "rating", "type": "choice", "options": ["BB", "B", "CCC"], "default": "B"},
    {"name": "sweep", "type": "switch", "default": True},
    {"name": "growth", "type": "percent", "per_period": True, "default": [4, 3, -2, 0, 5], "min": -50, "max": 50},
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
            pool = [*self.scalars, *self.scalars, *(self.series * 3 if each else []), *(["period"] if each else []), "periods",
                    "0", "1", "2.5", "3%", "50bps", str(round(r.uniform(-20, 200), 2))]  # fmt: skip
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
            return r.choice([f"npv(rate, {b()}, {series})", f"last({series})", f"first({series})", f"at({series}, {r.randint(1, 5)})"])
        return r.choice(["yearfrac(closing_day, edate(closing_day, 18))", "year(edate(closing_day, years))", f"(-{a()})"
                         if not each else f"prev({r.choice(self.series)}, {b()})"])  # fmt: skip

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
    formulas.append({"name": "sales", "formula": "prev(sales, amount) * (1 + growth)", "format": "currency", "unit": "$m"})
    make.series.append("sales")
    for k in range(rng.randint(3, 7)):
        each = rng.random() < 0.5
        name = f"{'each' if each else 'one'}_{k}"
        body = make.number(3, each)
        if each and rng.random() < 0.4:
            body = f"prev({name}, {make.number(0, False)}) * 0.5 + {body}"
        elif each:
            body = f"{body} + period * 0"
        formulas.append({"name": name, "formula": body, "format": rng.choice(["number", "percent", "multiple", "bps"])})
        (make.series if each else make.scalars).append(name)
    ends = [f["name"] for f in formulas if f["name"].startswith("one_")]
    formulas.append({"name": "answer", "formula": f"sum({make.series[-1]}) + {ends[-1] if ends else 'amount'}"})
    doc = {
        "title": f"Random {seed}", "periods": 5, "inputs": INPUTS, "tables": TABLES, "formulas": formulas, "outputs": ["answer", *ends],
        "sensitivity": {"output": "answer", "rows": {"input": "amount"}, "columns": {"input": rng.choice(["rate", "leverage", "rating"])}},
        "cases": [{"name": "Other", "values": random_values(rng)}],
    }  # fmt: skip
    return load(normalise(doc)[0])


def random_values(rng: random.Random) -> dict:
    every = {
        "amount": round(rng.uniform(-100, 900), 2), "rate": rng.choice([0, 0, -5, 12.5, 33]), "leverage": rng.choice([0, 2.5, 6, 11.75]),
        "years": rng.randint(1, 30), "rating": rng.choice(["BB", "B", "CCC"]), "sweep": rng.random() < 0.5,
        "growth": [round(rng.uniform(-20, 20), 1) for _ in range(5)], "closing_day": rng.choice(["2028-02-29", "2025-12-31"]),
    }  # fmt: skip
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
            results = [{"name": r.name, "label": r.label, "text": r.text, "tone": r.tone, "reason": r.reason} for r in model.results(run)]
            assert results == [{k: v for k, v in r.items() if k != "value"} for r in found["results"]]
            assert [format_input(i, values.get(i["name"], i["default"])) for i in model.doc["inputs"]] == found["inputs"]
            for f, texts in zip(model.doc["formulas"], found["texts"], strict=True):
                v = run.values[f["name"]]
                assert texts == [format_value(x, f["format"], f.get("unit", "")) for x in (v if isinstance(v, list) else [v])]
            for row, other in zip(model.grid(base=run), found["grid"], strict=True):
                assert close(plain(row), other)
    assert answered > 5000 and failed > 100  # both sorts of answer were compared


# ------------------------------------------------------------------------------------------- the Excel file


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
    if isinstance(stored, str) or stored is None:  # an empty text reads back as nothing
        return (got.as_text() or "") == (stored or "")
    return got.is_number and math.isclose(stored, got.as_number(), rel_tol=1e-7, abs_tol=1e-7)


def check_workbook(model: Model, values: dict) -> int:
    stored, found = recalculated(model, values)
    wrong = [(at, found[at][0], str(found[at][1]), stored[at]) for at in stored if not same_in_excel(stored[at], found[at][1])]
    assert not wrong, (model.doc["title"], values, wrong[:5])
    return len(stored)


def test_the_workbook_recalculates_to_the_same_numbers(cases):
    for case in cases["documents"]:
        doc = {**case["document"], "cases": [{"name": "Rates up", "values": {"rate": 14}}, {"name": "Slower", "values": {"repay": 10}}],
               "sensitivity": {"output": "lowest_cover", "rows": {"input": "rate"}, "columns": {"input": "repay"}}}  # fmt: skip
        model = load(normalise(doc)[0])
        for run in case["runs"]:
            assert check_workbook(model, model.read_values(run["values"])) > 100


def test_random_calculators_recalculate_to_the_same_numbers_in_excel():
    rng = random.Random(11)
    checked = sum(check_workbook(random_calculator(seed), random_values(rng)) for seed in range(1000, 1060))
    assert checked > 10_000


# What duke-sheets does differently from Excel: it compares and rounds the last bits, and has no upper limit for a number.
NOT_LIKE_EXCEL = {"0.1 + 0.2 = 0.3", "0.1 + 0.2 > 0.3", "0.1 + 0.2 != 0.3", "round(1.005, 2)", "round(0.285 * 100, 0)",
                  "1e200 * 1e200", "1e300 * -1e300", "fv(1000%, 500, -1)"}  # fmt: skip
# Where the calculator refuses and Excel shows something: several rates that fit, a total loss, and years Excel reads otherwise.
WE_REFUSE = {"irr(-100, 230, -132)", "fv(-100%, 10, 0, -100)", "date(1850, 1, 1)", "date(2300, 1, 1)"}


def test_every_function_gives_the_reference_answer_in_excel(cases):
    checks = [c for c in cases["expressions"] if c[0] not in NOT_LIKE_EXCEL | WE_REFUSE]
    for start in range(0, len(checks), 70):
        doc = copy.deepcopy(cases["context"])
        doc["formulas"] += [{"name": f"x{k}", "formula": c[0]} for k, c in enumerate(checks[start : start + 70])]
        check_workbook(load(normalise({**doc, "outputs": ["x0"]})[0]), {})


def test_text_in_the_workbook_never_becomes_a_formula():
    evil = '=HYPERLINK("http://example.test","x")'
    doc = {
        "title": evil, "description": "+1+1", "outputs": [{"name": "total", "label": "@SUM(1)", "note": "-2+3"}],
        "inputs": [{"name": "a", "label": evil, "default": 2, "note": "=1+1", "group": "+x"},
                   {"name": "kind", "type": "choice", "options": ["=1+1", "Plain, with comma"], "default": "=1+1"}],
        "formulas": [{"name": "total", "label": "-1", "formula": 'if(kind = "=1+1", a, 0)', "note": evil}],
        "cases": [{"name": "=2+2", "values": {"a": 3}}],
    }  # fmt: skip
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
        "title": "Long", "periods": 60, "inputs": [{"name": "a", "default": 5}, {"name": "b", "default": 5}],
        "formulas": [{"name": "f0", "formula": "a + b * period"}, *({"name": f"f{k}", "formula": f"f{k - 1} * 1.01 + a"} for k in range(1, 9)),
                     {"name": "total", "formula": "sum(f8)"}],
        "outputs": ["total"], "sensitivity": {"output": "total", "rows": {"input": "a"}, "columns": {"input": "b"}},
        "cases": [{"name": "Up", "values": {"a": 6}}],
    }  # fmt: skip
    model = load(normalise(doc)[0])
    plan = workbook(model, {})
    assert not any(s["name"].endswith("workings") for s in plan["sheets"])
    ws = load_workbook(io.BytesIO(render(plan)))["Sensitivity"]
    grid = model.grid()
    assert close([[ws.cell(6 + r, 2 + c).value for c in range(5)] for r in range(5)], grid)
    check_workbook(model, {"a": 7})
