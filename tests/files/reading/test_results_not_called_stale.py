from __future__ import annotations

from edge_api.office.workbook_check.analyzing import analyze_workbook

from tests.files.reading.helpers import _rows_wb, _with_cached
from tests.helpers import minimal_xlsx


def test_results_that_excel_works_out_its_own_way_are_not_called_stale():
    raw = minimal_xlsx(
        {
            "Sheet1": [
                [10, "=ROUND(2.5,0)", 4],
                [20, "=ROUND(-2.5,0)", 6],
                ["=SUBTOTAL(9,A1:A2)", "=ROUND(1.005,2)", None],
                [5, None, "=AVERAGE(C1,C2,C3)"],
                ["=SUBTOTAL(9,A1:A4)", None, "=MAX(C3,D9,-2)"],
            ]
        }
    )
    good = {"A3": 30, "A5": 35, "B1": 3, "B2": -3, "B3": 1.01, "C4": 5, "C5": -2}

    def stale(res: dict[str, float]) -> set[str]:
        return {
            f["cell"]
            for f in analyze_workbook(_with_cached(raw, res)).findings
            if f["kind"] == "stale_cached_value"
        }

    assert stale(good) == set()
    assert stale({**good, "A5": 65, "B1": 2, "C4": 3.33}) == {"A5", "B1", "C4"}


def test_a_filtered_sheet_is_not_second_guessed():
    wb = _rows_wb("Sheet1", [[v] for v in ("Amount", 10, 20, 30, "=SUBTOTAL(9,A2:A4)")])
    ws = wb.active
    ws.auto_filter.ref = "A1:A4"
    ws.row_dimensions[3].hidden = True
    found = analyze_workbook(_with_cached(wb, {"A5": 40})).findings
    assert not [f for f in found if f["kind"] == "stale_cached_value"]
