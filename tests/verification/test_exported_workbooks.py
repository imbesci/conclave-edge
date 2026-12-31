from __future__ import annotations

from pathlib import Path

import openpyxl
from edge_api.office.workbook_check.analyzing import analyze_workbook

from tests.verification.helpers import _xlsx_bytes


def test_workbook_check_clean_on_conclave_exported_workbooks():
    """Every workbook Conclave builds (all 4 calculator templates, LBO sensitivity export, grid export, tool fixture) has zero findings."""
    from edge_api.office import scenario_workbook
    from edge_api.office.grid_excel import workbook as grid_excel_workbook
    from session_svc.calculators.model import normalising
    from session_svc.calculators.templates import catalog as scenario_templates
    from session_svc.calculators.workbook.layout import workbook

    templates = scenario_templates.list_templates()
    assert len(templates) == 4
    for tmpl in templates:
        doc = scenario_templates.get_template(tmpl["template_id"])["document"]
        model = normalising.load(doc)
        xlsx_bytes = scenario_workbook.render(workbook.workbook(model))
        report = analyze_workbook(xlsx_bytes)
        assert report.findings == [], (
            f"Template {tmpl['template_id']!r} produced false alarms: {report.findings}"
        )

    lbo_doc = {
        "title": "LBO Debt & Coverage Model",
        "periods": {"count": 5, "labels": ["Y1", "Y2", "Y3", "Y4", "Y5"]},
        "inputs": [
            {
                "name": "entry_ebitda",
                "label": "Entry EBITDA",
                "type": "currency",
                "unit": "$M",
                "default": 84.0,
                "min": 40,
                "max": 150,
                "step": 1,
            },
            {
                "name": "growth",
                "label": "EBITDA Growth",
                "type": "percent",
                "default": 6.0,
                "min": -5,
                "max": 20,
                "step": 0.5,
            },
            {
                "name": "debt",
                "label": "Initial Debt",
                "type": "currency",
                "unit": "$M",
                "default": 344.0,
                "min": 100,
                "max": 500,
                "step": 5,
            },
            {
                "name": "rate",
                "label": "Interest Rate",
                "type": "percent",
                "default": 8.5,
                "min": 4,
                "max": 14,
                "step": 0.25,
            },
            {
                "name": "sweep",
                "label": "Cash Sweep",
                "type": "percent",
                "default": 50.0,
                "min": 0,
                "max": 100,
                "step": 5,
            },
        ],
        "formulas": [
            {
                "name": "ebitda",
                "label": "EBITDA",
                "formula": "prev(ebitda, entry_ebitda) * (1 + growth)",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "beg_debt",
                "label": "Beginning Debt",
                "formula": "prev(end_debt, debt)",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "interest",
                "label": "Interest",
                "formula": "beg_debt * rate",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "fcf",
                "label": "Free Cash Flow",
                "formula": "ebitda - interest",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "paydown",
                "label": "Debt Paydown",
                "formula": "min(beg_debt, max(0, fcf * sweep))",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "end_debt",
                "label": "Ending Debt",
                "formula": "beg_debt - paydown",
                "format": "currency",
                "unit": "$M",
                "per_period": True,
            },
            {
                "name": "leverage",
                "label": "Net Leverage",
                "formula": "end_debt / ebitda",
                "format": "multiple",
                "per_period": True,
            },
            {
                "name": "exit_leverage",
                "label": "Exit Leverage",
                "formula": "last(leverage)",
                "format": "multiple",
            },
        ],
        "outputs": [
            {"name": "exit_leverage", "label": "Exit Leverage", "format": "multiple", "headline": True}
        ],
        "sensitivity": {
            "output": "exit_leverage",
            "rows": {"input": "growth", "values": [2.0, 4.0, 6.0, 8.0, 10.0]},
            "columns": {"input": "rate", "values": [6.5, 7.5, 8.5, 9.5, 10.5]},
        },
        "cases": [
            {"name": "Upside", "values": {"growth": 10.0}},
            {"name": "Mild Downside", "values": {"growth": 3.0, "rate": 9.5}},
            {"name": "Stress", "values": {"entry_ebitda": 70.0, "rate": 11.0}},
            {"name": "De-lever", "values": {"sweep": 80.0}},
        ],
    }
    lbo_bytes = scenario_workbook.render(workbook.workbook(normalising.load(lbo_doc)))
    lbo_report = analyze_workbook(lbo_bytes)
    assert lbo_report.findings == [], f"LBO scenario export flagged: {lbo_report.findings}"

    grid_bytes = grid_excel_workbook.build_grid_workbook(
        {
            "grid": {"title": "Credit Grid", "description": "Portfolio check", "space_name": "Deal"},
            "columns": [
                {
                    "column_id": "c1",
                    "title": "Leverage",
                    "question": "Max leverage?",
                    "answer_type": "number",
                    "unit": "x",
                },
                {
                    "column_id": "c2",
                    "title": "Margin",
                    "question": "Margin?",
                    "answer_type": "number",
                    "unit": "bps",
                },
                {
                    "column_id": "c3",
                    "title": "Covenant",
                    "question": "Covenant?",
                    "answer_type": "text",
                    "unit": "",
                },
            ],
            "rows": [{"row_id": f"r{i}", "file_name": f"Deal_{i}.pdf"} for i in range(1, 6)],
            "cells": [
                {
                    "row_id": "r1",
                    "column_id": "c1",
                    "state": "done",
                    "stated": True,
                    "value": "4.2",
                    "display_value": "4.2x",
                    "confidence": "high",
                    "evidence": [{"quote": "4.2x"}],
                },
                {
                    "row_id": "r2",
                    "column_id": "c1",
                    "state": "done",
                    "stated": True,
                    "value": "4.5",
                    "display_value": "4.5x",
                    "confidence": "high",
                    "evidence": [{"quote": "4.5x"}],
                },
                {
                    "row_id": "r3",
                    "column_id": "c1",
                    "state": "done",
                    "stated": False,
                    "value": "",
                    "display_value": "Not stated",
                    "confidence": "high",
                    "evidence": [],
                },
                {
                    "row_id": "r4",
                    "column_id": "c1",
                    "state": "done",
                    "stated": True,
                    "value": "3.8",
                    "display_value": "3.8x",
                    "confidence": "high",
                    "evidence": [{"quote": "3.8x"}],
                },
                {"row_id": "r5", "column_id": "c1", "state": "failed", "error": "timeout"},
                {
                    "row_id": "r1",
                    "column_id": "c2",
                    "state": "done",
                    "stated": True,
                    "value": "350",
                    "display_value": "350 bps",
                    "confidence": "high",
                    "evidence": [{"quote": "350"}],
                },
                {
                    "row_id": "r2",
                    "column_id": "c2",
                    "state": "done",
                    "stated": True,
                    "value": "400",
                    "display_value": "400 bps",
                    "confidence": "high",
                    "evidence": [{"quote": "400"}],
                },
            ],
        }
    )
    assert analyze_workbook(grid_bytes).findings == []

    fixture = Path(__file__).parents[1] / "fixtures" / "office" / "tool-model.xlsx"
    assert analyze_workbook(fixture.read_bytes()).findings == []


def test_workbook_check_clean_on_ordinary_models_and_catches_real_mistakes():
    """Ordinary models (opening balances, 2D sensitivity, dynamic year/period headers, subtotals, switches)
    produce zero findings, while injected real mistakes of each kind are still caught."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"

    ws["A1"], ws["B1"] = "Year", 2024
    for col in range(3, 9):
        ws.cell(1, col, f"={openpyxl.utils.get_column_letter(col - 1)}1+1")
    ws["A2"] = "Period"
    for idx, col in enumerate(range(2, 9)):
        ws.cell(2, col, idx)

    ws["A3"], ws["B3"], ws["C3"] = "Revenue", 90, 100
    for col in range(4, 9):
        prev = openpyxl.utils.get_column_letter(col - 1)
        ws.cell(3, col, f"={prev}3*1.05")
    ws["A4"], ws["B4"], ws["C4"] = "COGS", 50, 55
    for col in range(4, 9):
        prev = openpyxl.utils.get_column_letter(col - 1)
        ws.cell(4, col, f"={prev}4*1.04")
    ws["A5"] = "Gross Profit"
    for col in range(2, 9):
        cl = openpyxl.utils.get_column_letter(col)
        ws.cell(5, col, f"={cl}3-{cl}4")

    ws["A6"], ws["A7"] = "SG&A", "R&D"
    for col in range(2, 9):
        ws.cell(6, col, 15)
        ws.cell(7, col, 8)
    ws["A8"] = "Total OpEx"
    for col in range(2, 9):
        cl = openpyxl.utils.get_column_letter(col)
        ws.cell(8, col, f"=SUM({cl}6:{cl}7)")

    ws["A10"] = "Sweep Switch (1/0)"
    for col, flag in zip(range(2, 9), (0, 0, 1, 1, 1, 1, 1), strict=True):
        ws.cell(10, col, flag)
    ws["A11"] = "Opening Debt"
    ws["B11"] = 300
    ws["A12"] = "Cash Sweep"
    ws["A13"] = "Ending Debt"
    for col in range(2, 9):
        cl = openpyxl.utils.get_column_letter(col)
        if col > 2:
            prev = openpyxl.utils.get_column_letter(col - 1)
            ws.cell(11, col, f"={prev}13")
        ws.cell(12, col, f"=IF({cl}10=1, MIN({cl}11, 25), 0)")
        ws.cell(13, col, f"={cl}11-{cl}12")
    ws["I12"] = "=SUM(B12:H12)"

    sens = wb.create_sheet("Sensitivity")
    sens["A1"] = "=Model!H13"
    rates = [0.06, 0.07, 0.08, 0.09, 0.10]
    growths = [0.02, 0.04, 0.06, 0.08, 0.10]
    for j, r_val in enumerate(rates, start=2):
        sens.cell(1, j, r_val)
    for i, g_val in enumerate(growths, start=2):
        sens.cell(i, 1, g_val)
        for j in range(2, 7):
            cl = openpyxl.utils.get_column_letter(j)
            sens.cell(i, j, f"=Model!$C$3*(1+$A{i})/(1+{cl}$1)")
        sens.cell(i, 7, f"=SUM(B{i}:F{i})")
    for j in range(2, 7):
        cl = openpyxl.utils.get_column_letter(j)
        sens.cell(7, j, f"=AVERAGE({cl}2:{cl}6)")

    clean_report = analyze_workbook(_xlsx_bytes(wb))
    assert clean_report.findings == [], (
        f"Ordinary financial model triggered false alarms: {clean_report.findings}"
    )

    ws["F3"] = 123.45
    ws["H4"] = 77.0
    ws["E11"] = "=D13+50"
    ws["B5"] = "=B3-B4+10"
    sens["D4"] = 99.9
    ws["A16"] = "Quarterly Cash"
    for col, v in zip(range(2, 6), (10, 20, 30, 40), strict=True):
        ws.cell(16, col, v)
    ws["F16"] = "=SUM(C16:E16)"

    broken_report = analyze_workbook(_xlsx_bytes(wb))
    flagged = {(f["kind"], f["severity"], f["sheet"], f["cell"]) for f in broken_report.findings}
    assert ("typed_over", "high", "Model", "F3") in flagged
    assert ("typed_over", "high", "Model", "H4") in flagged
    assert ("typed_over", "high", "Sensitivity", "D4") in flagged
    assert ("pattern_break", "medium", "Model", "E11") in flagged
    assert ("pattern_break", "medium", "Model", "B5") in flagged
    assert ("incomplete_total", "high", "Model", "F16") in flagged
