from __future__ import annotations

import datetime as dt
import io

import openpyxl
from edge_api.office.xlsx_review import applying

from tests.files.reading.helpers import _rows_wb, _wb_bytes


def test_number_over_placeholder_text_is_stored_as_number_unless_text_format_or_id():
    wb = _rows_wb("Model", [["TBD"], ["n/a"], ["00123"], ["TBD"], ["=SUM(A1:A2)"]])
    wb["Model"]["A4"].number_format = "@"

    new, out = applying.apply_edits(
        _wb_bytes(wb),
        [
            {"comment_id": "c1", "ref": "Model!A1", "old": "TBD", "new": "42.5"},
            {"comment_id": "c2", "ref": "Model!A2", "old": "n/a", "new": "$1,250"},
            {"comment_id": "c3", "ref": "Model!A3", "old": "00123", "new": "00456"},
            {"comment_id": "c4", "ref": "Model!A4", "old": "TBD", "new": "99"},
        ],
    )
    assert [o["status"] for o in out] == ["applied"] * 4, out
    after = openpyxl.load_workbook(io.BytesIO(new))["Model"]
    assert after["A1"].value == 42.5 and isinstance(after["A1"].value, float)
    assert after["A2"].value == 1250 and isinstance(after["A2"].value, (int, float))
    assert after["A3"].value == "00456" and isinstance(after["A3"].value, str)
    assert after["A4"].value == "99" and isinstance(after["A4"].value, str)


def test_refuses_unit_numbers_text_and_slash_dates_in_number_and_date_cells():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["B2"], ws["B3"], ws["E2"] = 25.0, 40.0, dt.date(2026, 4, 30)
    data = _wb_bytes(wb)

    for idx, (ref, old, new, expected_word) in enumerate(
        [
            ("Model!B2", "25", "$4.2m", "number"),
            ("Model!B2", "25", "250 bps", "number"),
            ("Model!B3", "40", "TBD", "number"),
            ("Model!E2", "2026-04-30", "15/05/2026", "date"),
            ("Model!E2", "2026-04-30", "05/15/2026", "date"),
            ("Model!E2", "2026-04-30", "next quarter", "date"),
        ],
        start=1,
    ):
        edit = {"comment_id": f"c{idx}", "ref": ref, "old": old, "new": new}
        same, (res,) = applying.apply_edits(data, [edit])
        assert res["status"] == "refused", (edit, res)
        assert expected_word in res["reason"].lower(), res
        assert same is data


def test_percentages_and_ids_stay_what_they_look_like():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["A1"], ws["A2"], ws["A3"] = "n/a", "TBD", "+44 20 7946 0000"
    ws["B1"], ws["B2"], ws["C1"] = 0.18, 18, dt.date(2026, 4, 30)
    ws["B1"].number_format = "0.0%"
    data = _wb_bytes(wb)

    def put(ref: str, old: str, new: str):
        changed, (res,) = applying.apply_edits(
            data, [{"comment_id": "c", "ref": f"Model!{ref}", "old": old, "new": new}]
        )
        return res, openpyxl.load_workbook(io.BytesIO(changed))["Model"][ref]

    res, cell = put("A1", "n/a", "18.5%")
    assert (res["status"], cell.value, cell.number_format) == ("applied", 0.185, "0.00%")
    res, cell = put("A2", "TBD", "4.8x")
    assert (res["status"], cell.value) == ("applied", "4.8x")
    res, cell = put("A3", "+44 20 7946 0000", "+44 20 7946 0958")
    assert (res["status"], cell.value) == ("applied", "+44 20 7946 0958")
    res, cell = put("B1", "0.18", "19%")
    assert (res["status"], cell.value) == ("applied", 0.19)
    res, _ = put("B1", "0.18", "19")
    assert res["status"] == "refused" and "% sign" in res["reason"]
    res, _ = put("B2", "18", "19%")
    assert res["status"] == "refused" and "without the % sign" in res["reason"]
    res, _ = put("C2", "", "15/05/2026")
    assert res["status"] == "refused" and "date" in res["reason"]
    res, cell = put("C2", "", "2026-05-15")
    assert (res["status"], cell.value) == ("applied", dt.datetime(2026, 5, 15))
