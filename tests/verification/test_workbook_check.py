from __future__ import annotations

import io
import zipfile
from xml.etree import ElementTree as ET

import openpyxl
import pytest
from edge_api.office.workbook_check.analyzing import analyze_workbook

from tests.helpers import minimal_xlsx
from tests.verification.helpers import _xlsx_bytes


def _inject_cached_values(data: bytes, sheet_xml_path: str, cached: dict[str, str]) -> bytes:
    """Write cached ``<v>`` values onto formula cells in an openpyxl-generated workbook."""
    out = io.BytesIO()
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", ns)
    with (
        zipfile.ZipFile(io.BytesIO(data), "r") as zin,
        zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout,
    ):
        for item in zin.infolist():
            raw = zin.read(item.filename)
            if item.filename == sheet_xml_path:
                root = ET.fromstring(raw)
                for cell in root.iter(f"{{{ns}}}c"):
                    ref = cell.attrib.get("r", "")
                    if ref in cached:
                        val_str = cached[ref]
                        if val_str.startswith("#"):
                            cell.attrib["t"] = "e"
                        v_el = cell.find(f"{{{ns}}}v")
                        if v_el is None:
                            v_el = ET.SubElement(cell, f"{{{ns}}}v")
                        v_el.text = val_str
                raw = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, raw)
    return out.getvalue()


def test_workbook_check_detects_all_nine_issue_kinds_with_low_false_alarms():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"

    ws["A1"] = "Metric"
    for idx, yr in enumerate((2024, 2025, 2026, 2027), start=2):
        ws.cell(1, idx, yr)

    ws["A2"] = "Opening Debt"
    ws["B2"] = 100
    ws["C2"] = "=B2*1.05"
    ws["D2"] = "=C2*1.05"
    ws["E2"] = "=D2*1.05"

    for r in range(10, 19):
        ws.cell(r, 2, r * 10)
        ws.cell(r, 3, f"=B{r}*2")
    ws["C14"] = 280
    ws["C16"] = "=B16*3+5"
    ws["C19"] = "=SUM(C10:C18)"

    for r in range(10, 16):
        ws.cell(r, 4, r)
    ws["D16"] = "=SUM(D10:D14)"

    ws["F2"] = "=1/0"
    ws["F3"] = "TBD"
    ws["F4"] = "=F3*10"
    ws["F5"] = "=F9+10"
    ws["F6"] = "=IF(ISBLANK(F9), 0, F9)"
    ws["F7"] = "=[OtherModel.xlsx]Summary!B4"

    ws["G2"] = "=G3+1"
    ws["G3"] = "=G2+1"

    ws["H1"] = 10
    ws["H2"] = 25
    ws["H3"] = 15
    ws.row_dimensions[2].hidden = True
    ws["H4"] = "=SUM(H1:H3)"
    ws["H5"] = "=SUBTOTAL(109,H1:H3)"

    ws["I1"] = 10
    ws["I2"] = 20
    ws["I3"] = "=SUM(I1:I2)"
    ws["I4"] = "=SUM(I1:I2)"

    hidden_ws = wb.create_sheet("HiddenInputs")
    hidden_ws.sheet_state = "hidden"
    hidden_ws["A1"] = 50
    ws["J1"] = "=SUM(HiddenInputs!A1:A1)"

    raw = _inject_cached_values(
        _xlsx_bytes(wb),
        "xl/worksheets/sheet1.xml",
        {"F2": "#DIV/0!", "I3": "999", "I4": "30"},
    )
    report = analyze_workbook(raw)
    by_kind: dict[str, list[dict]] = {}
    for f in report.findings:
        by_kind.setdefault(f["kind"], []).append(f)

    assert any(f["cell"] == "F2" and f["severity"] == "high" for f in by_kind.get("error_value", []))
    assert any(
        f["cell"] == "C14" and "C10" in f["message"] and "C18" in f["message"]
        for f in by_kind.get("typed_over", [])
    )
    assert not any(f["cell"] == "B2" for f in by_kind.get("typed_over", [])), (
        "roll-forward seed must not false-alarm"
    )
    assert any(f["cell"] == "C16" for f in by_kind.get("pattern_break", []))
    assert not any(f["cell"] == "C19" for f in by_kind.get("pattern_break", [])), (
        "bottom SUM must not false-alarm"
    )
    assert any(f["cell"] == "D16" and "D15" in f["message"] for f in by_kind.get("incomplete_total", []))
    assert any(f["cell"] == "F4" and f["severity"] == "medium" for f in by_kind.get("empty_or_text_ref", []))
    assert any(f["cell"] == "F5" and f["severity"] == "low" for f in by_kind.get("empty_or_text_ref", []))
    assert not any(f["cell"] == "F6" for f in by_kind.get("empty_or_text_ref", [])), (
        "IF(ISBLANK) must not false-alarm"
    )
    assert any(f["cell"] == "F7" for f in by_kind.get("external_link", []))
    assert any(f["cell"] in ("G2", "G3") for f in by_kind.get("circular_reference", []))
    assert any(f["cell"] == "H4" and "hidden row" in f["message"] for f in by_kind.get("hidden_in_total", []))
    assert not any(f["cell"] == "H5" for f in by_kind.get("hidden_in_total", [])), (
        "SUBTOTAL(109) skips hidden rows"
    )
    assert any(
        f["cell"] == "J1" and "HiddenInputs" in f["message"] for f in by_kind.get("hidden_in_total", [])
    )
    assert any(
        f["cell"] == "I3" and "999" in f["message"] and "30" in f["message"]
        for f in by_kind.get("stale_cached_value", [])
    )
    assert not any(f["cell"] == "I4" for f in by_kind.get("stale_cached_value", []))
    assert report.sheets == 2 and report.formulas >= 18 and not report.truncated


def test_workbook_check_flags_hidden_sheet_references_outside_aggregates():
    """Formulas on visible sheets referencing hidden/veryHidden sheets via direct addition, SUMPRODUCT, or SUMIF are flagged."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws["A1"] = 100
    ws["B1"] = "=Secret!A1 + A1"
    ws["B2"] = "=SUMPRODUCT(Secret!A1:A2)"
    ws["B3"] = '=SUMIF(Secret!A1:A2, ">0")'
    secret = wb.create_sheet("Secret")
    secret.sheet_state = "veryHidden"
    secret["A1"] = 500
    secret["A2"] = 600
    secret["B1"] = "=A1*2"

    report = analyze_workbook(_xlsx_bytes(wb))
    flagged = {(f["kind"], f["sheet"], f["cell"]) for f in report.findings}
    assert ("hidden_in_total", "Summary", "B1") in flagged
    assert ("hidden_in_total", "Summary", "B2") in flagged
    assert ("hidden_in_total", "Summary", "B3") in flagged
    assert ("hidden_in_total", "Secret", "B1") not in flagged


def test_clean_workbook_has_zero_findings():
    raw = minimal_xlsx(
        {
            "Summary": [
                ["Line", 2024, 2025, 2026],
                ["Revenue", 100, 110, 121],
                ["Costs", 60, 65, 70],
                ["EBITDA", "=B2-B3", "=C2-C3", "=D2-D3"],
                ["Margin", "=B4/B2", "=C4/C2", "=D4/D2"],
            ]
        }
    )
    raw = _inject_cached_values(raw, "xl/worksheets/sheet1.xml", {"B4": "40", "C4": "45", "D4": "51"})
    report = analyze_workbook(raw)
    assert report.findings == []
    assert report.formulas == 6


def test_workbook_check_rejects_zip_bomb_and_xxe():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", b"A" * (31 * 1024 * 1024))
    with pytest.raises(ValueError, match="safety limit"):
        analyze_workbook(buf.getvalue())

    xxe_buf = io.BytesIO()
    with zipfile.ZipFile(xxe_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "xl/workbook.xml", b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><workbook/>'
        )
    with pytest.raises(ValueError, match="DTD/entity"):
        analyze_workbook(xxe_buf.getvalue())
