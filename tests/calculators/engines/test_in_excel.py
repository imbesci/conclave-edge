from __future__ import annotations

import copy
import io

from edge_api.office.scenario_workbook import render
from openpyxl import load_workbook
from session_svc.calculators.model.normalising import load, normalise
from session_svc.calculators.workbook.layout.workbook import workbook

from tests.calculators.engines.helpers import check_workbook, close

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
