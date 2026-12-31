from __future__ import annotations

import time
import tracemalloc

import openpyxl
import pytest
from edge_api.office.workbook_check.analyzing import analyze_workbook
from openpyxl.utils import get_column_letter

from tests.files.reading.helpers import _rows_wb, _wb_bytes, _with_cached


def _model_three_statement() -> openpyxl.Workbook:
    cols = "BCDEFG"
    prev_next = list(zip("BCDEF", "CDEFG", strict=True))
    return _rows_wb(
        "ThreeStatement",
        [
            ["Line Item", 2023, 2024, 2025, 2026, 2027, 2028],
            ["Revenue", 400, 440, *(f"={p}2*1.08" for p in "CDEF")],
            ["COGS", 220, 240, *(f"={p}3*1.06" for p in "CDEF")],
            ["Gross Profit", *(f"={c}2-{c}3" for c in cols)],
            ["SG&A", 70, 75, *(f"={p}5*1.04" for p in "CDEF")],
            ["R&D", 30, 32, *(f"={p}6*1.04" for p in "CDEF")],
            ["Total OpEx", *(f"=SUM({c}5:{c}6)" for c in cols)],
            ["EBITDA", *(f"={c}4-{c}7" for c in cols)],
            ["D&A", 20, 22, *(f"={c}2*0.05" for c in "DEFG")],
            ["EBIT", *(f"={c}8-{c}9" for c in cols)],
            ["Interest", 15, 14, *(f"={p}17*0.06" for p in "CDEF")],
            ["EBT", *(f"={c}10-{c}11" for c in cols)],
            ["Taxes", *(f"=MAX(0,{c}12*0.25)" for c in cols)],
            ["Net Income", *(f"={c}12-{c}13" for c in cols)],
            [],
            ["Cash", 50, *(f"={p}16+{c}22" for p, c in prev_next)],
            ["Debt", 250, *(f"={p}17-{c}21" for p, c in prev_next)],
            ["PP&E", 300, *(f"={p}18+{c}20-{c}9" for p, c in prev_next)],
            ["Operating CF", *(f"={c}14+{c}9" for c in cols)],
            ["CapEx", 25, 26, *(f"={c}2*0.06" for c in "DEFG")],
            ["Debt Paydown", 10, 15, 15, 15, 15, 15],
            ["Net Cash Change", *(f"={c}19-{c}20-{c}21" for c in cols)],
        ],
    )


def _model_ltm_bridge() -> openpyxl.Workbook:
    return _rows_wb(
        "LTMBridge",
        [
            ["Metric", "Q1'24", "Q2'24", "Q3'24", "Q4'24", "Q1'25", "Q2'25", "FY24", "LTM Q2'25"],
            ["Revenue", 100, 105, 110, 115, 112, 118, "=SUM(B2:E2)", "=SUM(D2:G2)"],
            ["COGS", 55, 57, 59, 61, 60, 62, "=SUM(B3:E3)", "=SUM(D3:G3)"],
            ["EBITDA", *(f"={c}2-{c}3" for c in "BCDEFG"), "=SUM(B4:E4)", "=SUM(D4:G4)"],
            ["LTM Revenue", None, None, None, "=SUM(B2:E2)", "=SUM(C2:F2)", "=SUM(D2:G2)"],
            ["LTM EBITDA", None, None, None, "=SUM(B4:E4)", "=SUM(C4:F4)", "=SUM(D4:G4)"],
            [],
            ["Bridge Line", "FY24", "6M'24", "6M'25", "LTM"],
            ["Revenue", "=H2", "=SUM(B2:C2)", "=SUM(F2:G2)", "=B9-C9+D9"],
            ["EBITDA", "=H4", "=SUM(B4:C4)", "=SUM(F4:G4)", "=B10-C10+D10"],
        ],
    )


def _model_borrowing_base() -> openpyxl.Workbook:
    return _rows_wb(
        "BorrowingBase",
        [
            [
                "Collateral Category",
                "Gross Balance",
                "Ineligibles",
                "Eligible",
                "Advance Rate",
                "Availability",
            ],
            ["Domestic AR < 90d", 80.0, 5.0, "=B2-C2", 0.85, "=D2*E2"],
            ["Investment Grade AR", 45.0, 2.0, "=B3-C3", 0.90, "=D3*E3"],
            ["Finished Goods Inv", 60.0, 8.0, "=B4-C4", 0.65, "=D4*E4"],
            ["Raw Materials Inv", 25.0, 4.0, "=B5-C5", 0.50, "=D5*E5"],
            ["Total Collateral", "=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(D2:D5)", "=F6/D6", "=SUM(F2:F5)"],
            [],
            ["Reserves", None, None, None, None, 12.0],
            ["Net Borrowing Base", None, None, None, None, "=F6-F8"],
            ["Facility Commitment", None, None, None, None, 150.0],
            ["Effective Line Cap", None, None, None, None, "=MIN(F9,F10)"],
            ["Drawn Revolver", None, None, None, None, 85.0],
            ["Excess Availability", None, None, None, None, "=F11-F12"],
        ],
    )


def _model_quarterly_h1_h2_fy() -> openpyxl.Workbook:
    return _rows_wb(
        "Quarterly",
        [
            ["Line Item", "Q1", "Q2", "Q3", "Q4", "H1", "H2", "FY"],
            ["Revenue", 120, 128, 135, 142, "=SUM(B2:C2)", "=SUM(D2:E2)", "=SUM(B2:E2)"],
            ["COGS", 66, 70, 74, 78, "=SUM(B3:C3)", "=SUM(D3:E3)", "=SUM(B3:E3)"],
            ["Gross Profit", *(f"={c}2-{c}3" for c in "BCDE"), "=SUM(B4:C4)", "=SUM(D4:E4)", "=SUM(F4:G4)"],
            ["OpEx", 24, 25, 26, 27, "=SUM(B5:C5)", "=SUM(D5:E5)", "=SUM(B5:E5)"],
            ["EBITDA", *(f"={c}4-{c}5" for c in "BCDE"), "=SUM(B6:C6)", "=SUM(D6:E6)", "=SUM(F6:G6)"],
            [],
            ["Interleaved", "Q1", "Q2", "H1", "Q3", "Q4", "H2", "FY"],
            ["Bookings", 50, 55, "=SUM(B9:C9)", 60, 65, "=SUM(E9:F9)", "=D9+G9"],
            ["Billings", 48, 52, "=SUM(B10:C10)", 58, 62, "=SUM(E10:F10)", "=D10+G10"],
        ],
    )


def _model_cumulative_cash_flow() -> openpyxl.Workbook:
    rows: list[list] = [
        ["Metric", "Y1", "Y2", "Y3", "Y4", "Y5", "Total"],
        ["Operating CF", 40, 48, 55, 62, 70, "=SUM(B2:F2)"],
        ["CapEx", 15, 16, 17, 18, 19, "=SUM(B3:F3)"],
        ["Free Cash Flow", *(f"={c}2-{c}3" for c in "BCDEF"), "=SUM(B4:F4)"],
        ["Cumulative FCF", "=B4", *(f"=SUM($B4:{c}4)" for c in "CDEF")],
        [],
        ["Period", "Cash Flow", "Cumulative"],
        *(
            [f"Year {idx - 7}", cf, f"=SUM(B$8:B{idx})"]
            for idx, cf in enumerate((25, 32, 38, 44, 51), start=8)
        ),
        ["Total", "=SUM(B8:B12)"],
    ]
    return _rows_wb("CashFlow", rows)


def _model_returns_table() -> openpyxl.Workbook:
    wb = _rows_wb(
        "Returns",
        [
            ["Entry EBITDA", 50],
            ["Entry Multiple", 8.0],
            ["Entry EV", "=B1*B2"],
            ["Entry Debt", 250],
            ["Sponsor Equity", "=B3-B4"],
            ["Hold Years", 5],
            ["Exit Debt", 120],
            [],
        ],
    )
    ws = wb.active
    multiples, ebitdas = [7.0, 7.5, 8.0, 8.5, 9.0], [60, 65, 70, 75, 80]
    for header_row, label, formula in (
        (10, "MOIC", lambda i, cl: f"=($A{i}*{cl}$10-$B$7)/$B$5"),
        (17, "IRR", lambda i, cl: f"=((($A{i}*{cl}$17-$B$7)/$B$5)^(1/$B$6))-1"),
    ):
        ws.cell(header_row, 1, label)
        for j, mult in enumerate(multiples, start=2):
            ws.cell(header_row, j, mult)
        for i, eb in enumerate(ebitdas, start=header_row + 1):
            ws.cell(i, 1, eb)
            for j in range(2, 7):
                ws.cell(i, j, formula(i, get_column_letter(j)))
    return wb


@pytest.mark.parametrize(
    "name,builder",
    [
        ("three_statement", _model_three_statement),
        ("ltm_bridge", _model_ltm_bridge),
        ("borrowing_base", _model_borrowing_base),
        ("quarterly_h1_h2_fy", _model_quarterly_h1_h2_fy),
        ("cumulative_cash_flow", _model_cumulative_cash_flow),
        ("returns_table", _model_returns_table),
    ],
)
def test_realistic_clean_models_have_no_alarms(name: str, builder):
    report = analyze_workbook(_wb_bytes(builder()))
    assert report.findings == [], f"{name} produced unexpected findings: {report.findings}"


def test_figures_that_depend_on_cells_past_the_reading_limits_are_not_called_stale(monkeypatch):
    from edge_api.office.scenario_workbook import _with_values
    from edge_api.office.workbook_check import analyzing

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["B1"], ws["B2"], ws["B3"], ws["B4"] = "=A6000*2", "=SUM(A4999:A5002)", "=Data!A1+1", "=A7000*2"
    ws["B5"] = "=SUM(Data!A1:A2)"
    ws["A6000"] = 50
    for r, v in zip(range(4999, 5003), (10, 20, 30, 40), strict=True):
        ws.cell(r, 1, v)
    data = wb.create_sheet("Data")
    data["A1"], data["A2"] = 41, 1
    saved = _with_values(_wb_bytes(wb), [{"B1": 100, "B2": 100, "B3": 42, "B4": 7, "B5": 42}, {}])

    def found():
        report = analyze_workbook(saved)
        assert report.truncated
        return {(f["kind"], f["cell"]) for f in report.findings}

    assert found() == {("stale_cached_value", "B4"), ("empty_or_text_ref", "B4")}
    monkeypatch.setattr(analyzing, "MAX_CELLS", 6)
    assert found() == {("stale_cached_value", "B4"), ("empty_or_text_ref", "B4")}


def test_ten_planted_mistakes_across_models_are_all_caught():
    def kinds(raw: bytes) -> set[tuple[str, str]]:
        return {(f["kind"], f["cell"]) for f in analyze_workbook(raw).findings}

    wb1 = _model_three_statement()
    wb1["ThreeStatement"]["E2"] = 515.0
    wb1["ThreeStatement"]["D4"] = "=D2-D3+99"
    assert {("typed_over", "E2"), ("pattern_break", "D4")} <= kinds(_wb_bytes(wb1))

    wb2 = _model_borrowing_base()
    wb2["BorrowingBase"]["B6"] = "=SUM(B2:B4)"
    wb2["BorrowingBase"]["C3"] = "TBD"
    assert {("incomplete_total", "B6"), ("empty_or_text_ref", "D3")} <= kinds(_wb_bytes(wb2))

    wb3 = _model_quarterly_h1_h2_fy()
    ws3 = wb3["Quarterly"]
    ws3["G2"], ws3["H2"] = "=SUM(D2:D2)", "=SUM(B2:D2)"
    ws3.row_dimensions[3].hidden = True
    ws3["B12"] = "=SUM(B2:B3)"
    assert {("incomplete_total", "H2"), ("hidden_in_total", "B12")} <= kinds(_wb_bytes(wb3))

    wb4 = _model_cumulative_cash_flow()
    ws4 = wb4["CashFlow"]
    ws4["H2"], ws4["H3"], ws4["H5"], ws4["H6"] = "=1/0", "=[Other.xlsx]CashFlow!B2", "=H6+1", "=H5+1"
    f4 = kinds(_with_cached(wb4, {"H2": "#DIV/0!", "G2": "999"}))
    assert {("error_value", "H2"), ("external_link", "H3"), ("stale_cached_value", "G2")} <= f4
    assert ("circular_reference", "H5") in f4 or ("circular_reference", "H6") in f4


def _sparse_workbook(sheet_count: int) -> bytes:
    wb = openpyxl.Workbook()
    for idx in range(sheet_count):
        ws = wb.active if idx == 0 else wb.create_sheet(f"Sparse{idx + 1}")
        ws.title = f"Sparse{idx + 1}"
        ws["A1"], ws["A2"], ws["A3"] = 10, 20, "=SUM(A1:A2)"
        ws.cell(5000, 100, idx + 1)
    return _wb_bytes(wb)


@pytest.mark.parametrize("sheet_count", [12, 30])
def test_sparse_sheets_stay_fast_and_low_memory(sheet_count: int):
    data = _sparse_workbook(sheet_count)
    tracemalloc.start()
    t0 = time.perf_counter()
    report = analyze_workbook(data)
    elapsed = time.perf_counter() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert report.sheets == sheet_count and report.formulas == sheet_count and report.findings == []
    assert peak < 25 * 1024 * 1024, (
        f"Peak memory too high for {sheet_count} sparse sheets: {peak / 1024 / 1024:.1f} MB"
    )
    assert elapsed < 2.0, f"Elapsed time too high for {sheet_count} sparse sheets: {elapsed:.2f}s"
