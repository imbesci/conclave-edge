from __future__ import annotations

import random

from session_svc.calculators.model.document import Model
from session_svc.calculators.model.formats import format_input, format_value
from session_svc.calculators.model.normalising import load, normalise

from tests.calculators.engines.helpers import check_workbook, close, in_browser, plain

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
