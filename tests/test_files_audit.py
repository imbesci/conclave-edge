"""Audit regression tests for area `files` (edge-api and chat-adapter)."""

from __future__ import annotations

import datetime as dt
import io
import time
import tracemalloc
import zipfile
from xml.etree import ElementTree as ET

import openpyxl
import pytest
from edge_api import uploads as up
from edge_api import xlsx_review as xr
from edge_api.uploads import parse_upload
from edge_api.workbook_check import analyze_workbook
from openpyxl.utils import get_column_letter
from pypdf import PdfWriter

from .helpers import minimal_docx, minimal_pdf, minimal_xlsx

_SS_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def _wb_bytes(wb: openpyxl.Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _rows_wb(title: str, rows: list[list]) -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = title
    for row in rows:
        ws.append(row)
    return wb


def _raw_xlsx(
    sheet_xml: str,
    *,
    styles_xml: str | None = None,
    workbook_pr: str = "",
    shared_strings: list[str] | None = None,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "xl/workbook.xml",
            (
                f'<workbook xmlns="{_SS_NS}" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                f'{workbook_pr}<sheets><sheet name="Terms" sheetId="1" r:id="rId1"/></sheets></workbook>'
            ),
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                'Target="worksheets/sheet1.xml"/></Relationships>'
            ),
        )
        if styles_xml is not None:
            zf.writestr("xl/styles.xml", styles_xml)
        if shared_strings is not None:
            sis = "".join(f"<si><t>{s}</t></si>" for s in shared_strings)
            zf.writestr("xl/sharedStrings.xml", f'<sst xmlns="{_SS_NS}">{sis}</sst>')
        zf.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{_SS_NS}"><sheetData>{sheet_xml}</sheetData></worksheet>')
    return buf.getvalue()


def _with_cached(
    source: bytes | openpyxl.Workbook,
    cached: dict[str, object],
    sheet_xml_path: str = "xl/worksheets/sheet1.xml",
) -> bytes:
    """Inject cached formula values/errors into an XLSX worksheet (openpyxl writes formulas without cached <v>)."""
    data = _wb_bytes(source) if isinstance(source, openpyxl.Workbook) else source
    out = io.BytesIO()
    ET.register_namespace("", _SS_NS)
    with zipfile.ZipFile(io.BytesIO(data), "r") as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            raw = zin.read(item.filename)
            if item.filename == sheet_xml_path:
                root = ET.fromstring(raw)
                for cell in root.iter(f"{{{_SS_NS}}}c"):
                    ref = cell.attrib.get("r", "")
                    if ref in cached:
                        val_str = str(cached[ref])
                        if val_str.startswith("#"):
                            cell.attrib["t"] = "e"
                        v_el = cell.find(f"{{{_SS_NS}}}v")
                        if v_el is None:
                            v_el = ET.SubElement(cell, f"{{{_SS_NS}}}v")
                        v_el.text = val_str
                raw = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, raw)
    return out.getvalue()


def _all_text(parsed) -> str:
    return "\n".join(c["text"] for c in parsed.chunks)


def _encrypted_pdf(text: str, *, user_password: str, owner_password: str, algorithm: str) -> bytes:
    writer = PdfWriter(clone_from=io.BytesIO(minimal_pdf([text])))
    writer.encrypt(user_password=user_password, owner_password=owner_password, algorithm=algorithm)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# A37: XLSX dates, datetimes, times, booleans, percentages, float noise, 1904
# ---------------------------------------------------------------------------


def test_a37_xlsx_openpyxl_dates_times_booleans_percents_and_numbers():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Schedule"
    rows = [
        ("Maturity", dt.date(2029, 1, 1), "mm/dd/yyyy"),
        ("Signed", dt.datetime(2029, 1, 1, 14, 30, 0), "yyyy-mm-dd hh:mm:ss"),
        ("Cutoff", dt.time(14, 30, 0), "h:mm"),
        ("Secured", True, None),
        ("Subordinated", False, None),
        ("Spread", 0.0425, "0.00%"),
        ("RoundedPct", 0.1455, "0.0%"),
        ("AmountM", 250.5, '$#,##0.0"m"'),
        ("Years", 5.5, '0.0" yrs"'),
    ]
    for idx, (label, val, fmt) in enumerate(rows, start=1):
        ws.cell(idx, 1, label)
        cell = ws.cell(idx, 2, val)
        if fmt:
            cell.number_format = fmt

    parsed = parse_upload("schedule.xlsx", _wb_bytes(wb))
    assert _all_text(parsed).splitlines() == [
        "Maturity | 2029-01-01",
        "Signed | 2029-01-01T14:30:00",
        "Cutoff | 14:30",
        "Secured | TRUE",
        "Subordinated | FALSE",
        "Spread | 4.25%",
        "RoundedPct | 14.6%",
        "AmountM | 250.5",
        "Years | 5.5",
    ]


def test_a37_xlsx_raw_styles_1900_leap_bug_float_noise_and_edge_cases():
    styles = (
        f'<styleSheet xmlns="{_SS_NS}">'
        '<numFmts count="6">'
        '<numFmt numFmtId="164" formatCode="d-mmm-yy"/>'
        '<numFmt numFmtId="165" formatCode="0.##%"/>'
        '<numFmt numFmtId="166" formatCode="[h]:mm"/>'
        '<numFmt numFmtId="167" formatCode="[Red]#,##0.00"/>'
        '<numFmt numFmtId="168" formatCode="yyyy-mm-dd hh:mm:ss"/>'
        '<numFmt numFmtId="169" formatCode="0.00%"/>'
        "</numFmts>"
        '<cellStyleXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellStyleXfs>'
        '<cellXfs count="11">'
        '<xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/><xf numFmtId="20"/>'
        '<xf numFmtId="9"/><xf numFmtId="10"/><xf numFmtId="164"/><xf numFmtId="165"/>'
        '<xf numFmtId="166"/><xf numFmtId="167"/>'
        '<xf numFmtId="0" xfId="1" applyNumberFormat="0"/>'
        "</cellXfs></styleSheet>"
    )
    rows = (
        '<row r="1">'
        '<c r="A1" t="s" s="1"><v>0</v></c>'
        '<c r="B1" s="1"><v>1</v></c><c r="C1" s="1"><v>59</v></c>'
        '<c r="D1" s="1"><v>61</v></c><c r="E1" s="6"><v>47119</v></c>'
        "</row>"
        '<row r="2">'
        '<c r="A2" s="2"><v>47119.604166666664</v></c><c r="B2" s="3"><v>0.375</v></c>'
        '<c r="C2" s="8"><v>1.5</v></c><c r="D2" s="10"><v>47119</v></c>'
        '<c r="E2" t="d"><v>2028-06-30</v></c>'
        "</row>"
        '<row r="3">'
        '<c r="A3" s="4"><v>0.0425</v></c><c r="B3" s="5"><v>0.042500000000000003</v></c>'
        '<c r="C3" s="7"><v>0.04</v></c><c r="D3" s="7"><v>0.0425</v></c>'
        '<c r="E3" s="5"><v>-0.0425</v></c>'
        "</row>"
        '<row r="4">'
        '<c r="A4"><v>0.30000000000000004</v></c><c r="B4"><v>12.300000000000001</v></c>'
        '<c r="C4"><v>1.9999999999999998</v></c><c r="D4" s="9"><v>125.0</v></c>'
        '<c r="E4"><v>12345678901234567</v></c>'
        "</row>"
        '<row r="5">'
        '<c r="A5" t="e"><v>#DIV/0!</v></c><c r="B5" t="str"><v>0.30000000000000004</v></c>'
        '<c r="C5" s="1"><v>-5</v></c><c r="D5"><v>-0.0</v></c>'
        "</row>"
    )
    parsed = parse_upload("terms.xlsx", _raw_xlsx(rows, styles_xml=styles, shared_strings=["Maturity"]))
    assert _all_text(parsed).splitlines() == [
        "Maturity | 1900-01-01 | 1900-02-28 | 1900-03-01 | 2029-01-01",
        "2029-01-01T14:30:00 | 09:00 | 36:00 | 2029-01-01 | 2028-06-30",
        "4% | 4.25% | 4% | 4.25% | -4.25%",
        "0.3 | 12.3 | 2 | 125 | 12345678901234567",
        "#DIV/0! | 0.30000000000000004 | -5 | 0",
    ]


def test_a37_xlsx_1904_date_system():
    styles = f'<styleSheet xmlns="{_SS_NS}"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/></cellXfs></styleSheet>'
    rows = (
        '<row r="1">'
        '<c r="A1" s="1"><v>0</v></c>'
        '<c r="B1" s="1"><v>45657</v></c>'
        '<c r="C1" s="2"><v>45657.604166666664</v></c>'
        "</row>"
    )
    data = _raw_xlsx(rows, styles_xml=styles, workbook_pr='<workbookPr date1904="1"/>')
    assert _all_text(parse_upload("mac1904.xlsx", data)) == "1904-01-01 | 2029-01-01 | 2029-01-01T14:30:00"


# ---------------------------------------------------------------------------
# A35: Unreadable PDF page should not fail the whole file
# ---------------------------------------------------------------------------


def _make_pdf_with_bad_pages(pages: list[str | None]) -> bytes:
    """Build a valid multi-page PDF where ``None`` pages raise PdfStreamError during text extraction."""
    objs: list[bytes] = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"",
        b"3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    kids, oid = [], 4
    for content in pages:
        p_id, c_id = oid, oid + 1
        oid += 2
        kids.append(f"{p_id} 0 R")
        objs.append(
            f"{p_id} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {c_id} 0 R >> endobj\n".encode()
        )
        if content is None:
            bad = b"ZZZZZZ>"
            objs.append(
                f"{c_id} 0 obj << /Filter /ASCIIHexDecode /Length {len(bad)} >> stream\n".encode() + bad + b"\nendstream endobj\n"
            )
        else:
            esc = content.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            stream = f"BT /F1 11 Tf 72 720 Td ({esc}) Tj ET".encode("latin-1") if esc else b""
            objs.append(f"{c_id} 0 obj << /Length {len(stream)} >> stream\n".encode() + stream + b"\nendstream endobj\n")
    objs[1] = f"2 0 obj << /Type /Pages /Kids [{' '.join(kids)}] /Count {len(pages)} >> endobj\n".encode()
    buf, offs = bytearray(b"%PDF-1.4\n"), [0]
    for o in objs:
        offs.append(len(buf))
        buf.extend(o)
    xref = len(buf)
    buf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offs[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode())
    buf.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(buf)


def test_a35_pdf_unreadable_page_does_not_fail_whole_file():
    parsed = parse_upload("agreement.pdf", _make_pdf_with_bad_pages(["Credit Agreement Page One", None, "Covenant Schedule Page Three"]))
    text = _all_text(parsed)
    assert parsed.page_count == 3
    assert "Credit Agreement Page One" in text and "Covenant Schedule Page Three" in text
    assert "page 2" in parsed.notice.lower()
    assert parsed.meta["extracted_pages"] == 2 and parsed.meta["unreadable_pages"] == [2]


def test_a35_pdf_multiple_unreadable_pages_listed_compactly():
    parsed = parse_upload("mixed.pdf", _make_pdf_with_bad_pages(["P1", None, None, None, "P5", "P6", None, "P8"]))
    assert parsed.page_count == 8
    assert parsed.meta["extracted_pages"] == 4 and parsed.meta["unreadable_pages"] == [2, 3, 4, 7]
    assert "2-4" in parsed.notice and "7" in parsed.notice


def test_a35_pdf_all_pages_unreadable_keeps_file_and_reports_pages():
    parsed = parse_upload("broken_pages.pdf", _make_pdf_with_bad_pages([None, None]))
    assert parsed.page_count == 2 and parsed.meta["extracted_pages"] == 0 and parsed.meta["no_text"] is True
    assert "1-2" in parsed.notice and "scan" not in parsed.notice.lower()


# ---------------------------------------------------------------------------
# A36: Owner-locked / permission-restricted PDFs open with empty password
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-128", "AES-256"])
def test_a36_pdf_with_permissions_lock_only_opens_and_extracts(algorithm: str):
    raw = _encrypted_pdf("Confidential Term Sheet Facility B", user_password="", owner_password="dataroom-owner-lock", algorithm=algorithm)
    parsed = parse_upload("restricted.pdf", raw)
    assert parsed.page_count == 1 and "Confidential Term Sheet Facility B" in _all_text(parsed)


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-256"])
def test_a36_pdf_requiring_user_password_is_still_refused(algorithm: str):
    raw = _encrypted_pdf("Secret content", user_password="open-sesame", owner_password="owner", algorithm=algorithm)
    with pytest.raises(ValueError, match="password"):
        parse_upload("locked.pdf", raw)


# ---------------------------------------------------------------------------
# A32: Realistic financial models produce zero false alarms; planted errors caught
# ---------------------------------------------------------------------------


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
            ["Collateral Category", "Gross Balance", "Ineligibles", "Eligible", "Advance Rate", "Availability"],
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
        *([f"Year {idx - 7}", cf, f"=SUM(B$8:B{idx})"] for idx, cf in enumerate((25, 32, 38, 44, 51), start=8)),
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
def test_a32_realistic_clean_models_have_no_alarms(name: str, builder):
    report = analyze_workbook(_wb_bytes(builder()))
    assert report.findings == [], f"{name} produced unexpected findings: {report.findings}"


def test_figures_that_depend_on_cells_past_the_reading_limits_are_not_called_stale(monkeypatch):
    from edge_api import workbook_check
    from edge_api.scenario_workbook import _with_values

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

    # Only the cell that really is empty counts as empty, and only the figure that really is wrong as stale.
    assert found() == {("stale_cached_value", "B4"), ("empty_or_text_ref", "B4")}
    # The cell limit can stop the reading inside a sheet and leave later sheets out altogether.
    monkeypatch.setattr(workbook_check, "MAX_CELLS", 6)
    assert found() == {("stale_cached_value", "B4"), ("empty_or_text_ref", "B4")}


def test_a32_ten_planted_mistakes_across_models_are_all_caught():
    def kinds(raw: bytes) -> set[tuple[str, str]]:
        return {(f["kind"], f["cell"]) for f in analyze_workbook(raw).findings}

    # 1-2: Three-statement -> typed-over forecast cell + pattern break
    wb1 = _model_three_statement()
    wb1["ThreeStatement"]["E2"] = 515.0
    wb1["ThreeStatement"]["D4"] = "=D2-D3+99"
    assert {("typed_over", "E2"), ("pattern_break", "D4")} <= kinds(_wb_bytes(wb1))

    # 3-4: Borrowing base -> incomplete vertical SUM + text cell in arithmetic
    wb2 = _model_borrowing_base()
    wb2["BorrowingBase"]["B6"] = "=SUM(B2:B4)"
    wb2["BorrowingBase"]["C3"] = "TBD"
    assert {("incomplete_total", "B6"), ("empty_or_text_ref", "D3")} <= kinds(_wb_bytes(wb2))

    # 5-6: Quarterly model -> incomplete horizontal SUM (missing Q4) + hidden row in total
    wb3 = _model_quarterly_h1_h2_fy()
    ws3 = wb3["Quarterly"]
    ws3["G2"], ws3["H2"] = "=SUM(D2:D2)", "=SUM(B2:D2)"
    ws3.row_dimensions[3].hidden = True
    ws3["B12"] = "=SUM(B2:B3)"
    assert {("incomplete_total", "H2"), ("hidden_in_total", "B12")} <= kinds(_wb_bytes(wb3))

    # 7-10: CashFlow -> error value, external link, circular ref, stale cached value
    wb4 = _model_cumulative_cash_flow()
    ws4 = wb4["CashFlow"]
    ws4["H2"], ws4["H3"], ws4["H5"], ws4["H6"] = "=1/0", "=[Other.xlsx]CashFlow!B2", "=H6+1", "=H5+1"
    f4 = kinds(_with_cached(wb4, {"H2": "#DIV/0!", "G2": "999"}))
    assert {("error_value", "H2"), ("external_link", "H3"), ("stale_cached_value", "G2")} <= f4
    assert ("circular_reference", "H5") in f4 or ("circular_reference", "H6") in f4


# ---------------------------------------------------------------------------
# A33: Sparse sheets with far-out cells must stay fast and bounded in memory
# ---------------------------------------------------------------------------


def _sparse_workbook(sheet_count: int) -> bytes:
    wb = openpyxl.Workbook()
    for idx in range(sheet_count):
        ws = wb.active if idx == 0 else wb.create_sheet(f"Sparse{idx + 1}")
        ws.title = f"Sparse{idx + 1}"
        ws["A1"], ws["A2"], ws["A3"] = 10, 20, "=SUM(A1:A2)"
        ws.cell(5000, 100, idx + 1)
    return _wb_bytes(wb)


@pytest.mark.parametrize("sheet_count", [12, 30])
def test_a33_sparse_sheets_stay_fast_and_low_memory(sheet_count: int):
    data = _sparse_workbook(sheet_count)
    tracemalloc.start()
    t0 = time.perf_counter()
    report = analyze_workbook(data)
    elapsed = time.perf_counter() - t0
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert report.sheets == sheet_count and report.formulas == sheet_count and report.findings == []
    assert peak < 25 * 1024 * 1024, f"Peak memory too high for {sheet_count} sparse sheets: {peak / 1024 / 1024:.1f} MB"
    assert elapsed < 2.0, f"Elapsed time too high for {sheet_count} sparse sheets: {elapsed:.2f}s"


# ---------------------------------------------------------------------------
# A31: xlsx_review stores numbers as numbers and refuses non-numbers in number/date cells
# ---------------------------------------------------------------------------


def test_a31_number_over_placeholder_text_is_stored_as_number_unless_text_format_or_id():
    wb = _rows_wb("Model", [["TBD"], ["n/a"], ["00123"], ["TBD"], ["=SUM(A1:A2)"]])
    wb["Model"]["A4"].number_format = "@"

    new, out = xr.apply_edits(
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


def test_a31_refuses_unit_numbers_text_and_slash_dates_in_number_and_date_cells():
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
        same, (res,) = xr.apply_edits(data, [edit])
        assert res["status"] == "refused", (edit, res)
        assert expected_word in res["reason"].lower(), res
        assert same is data


def test_a31_percentages_and_ids_stay_what_they_look_like():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["A1"], ws["A2"], ws["A3"] = "n/a", "TBD", "+44 20 7946 0000"
    ws["B1"], ws["B2"], ws["C1"] = 0.18, 18, dt.date(2026, 4, 30)
    ws["B1"].number_format = "0.0%"
    data = _wb_bytes(wb)

    def put(ref: str, old: str, new: str):
        changed, (res,) = xr.apply_edits(data, [{"comment_id": "c", "ref": f"Model!{ref}", "old": old, "new": new}])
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
    # A new cell takes the kind of the one above it.
    res, _ = put("C2", "", "15/05/2026")
    assert res["status"] == "refused" and "date" in res["reason"]
    res, cell = put("C2", "", "2026-05-15")
    assert (res["status"], cell.value) == ("applied", dt.datetime(2026, 5, 15))


@pytest.mark.parametrize(
    ("given", "kept"),
    [
        ("Prüfbericht Müller.pdf", "Prüfbericht Müller.pdf"),
        ("契約書 (最終版) & notes.docx", "契約書 (最終版) & notes.docx"),
        ("../../etc/passwd", "passwd"),
        (".env", "env"),
        ("", "upload"),
        ("a" * 400 + ".xlsx", "a" * 155 + ".xlsx"),
    ],
)
def test_file_names_keep_their_letters_and_travel_in_headers(given, kept):
    name = up.sanitize_filename(given)
    assert name == kept
    header = up.content_disposition("attachment", name)
    header.encode("latin-1")  # what a header can carry
    assert ("filename*=UTF-8''" in header) == (not name.isascii())


def test_a_grid_title_with_a_slash_keeps_all_its_words():
    assert up.sanitize_filename("Q1/Q2 covenants.xlsx".replace("/", "-")) == "Q1-Q2 covenants.xlsx"


# ---------------------------------------------------------------- order of additions, encodings, footnotes, zips
def test_a7_two_additions_after_one_paragraph_keep_their_order():
    import pptx
    from edge_api import docx_review as dr
    from edge_api import pptx_review as pr
    from pptx.util import Inches

    doc_bytes = minimal_docx(["Intro.", "Close."])
    ref = next(b["ref"] for b in dr.list_blocks(doc_bytes) if b["text"] == "Intro.")
    edits = [
        {"comment_id": f"c{i}", "ref": ref, "old": "Intro.", "new": text, "action": "insert_after"}
        for i, text in enumerate(["First.\nFirst, part two.", "Second.", "Third."])
    ]
    new, out = dr.apply_edits(doc_bytes, edits, [], asked_by="Ana")
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in dr.list_blocks(new)] == ["Intro.", "First.", "First, part two.", "Second.", "Third.", "Close."]

    deck = pptx.Presentation()
    box = deck.slides.add_slide(deck.slide_layouts[6]).shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(2))
    box.text_frame.text = "Intro."
    buf = io.BytesIO()
    deck.save(buf)
    ref = next(b["ref"] for b in pr.list_blocks(buf.getvalue()) if b["text"] == "Intro.")
    new, out = pr.apply_edits(buf.getvalue(), [{**e, "ref": ref} for e in edits])
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in pr.list_blocks(new)] == ["Intro.", "First.", "First, part two.", "Second.", "Third."]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "cp1252", "utf-16"])
def test_csv_with_semicolons_between_fields_keeps_its_figures_whole(encoding, tmp_path):
    # What Excel saves where the decimal mark is a comma.
    data = 'Name;Amount;Rate\r\nMüller;1.250,50;4,5\r\n"Beta; Co";300;\r\n'.encode(encoding)
    path = tmp_path / "eu.csv"
    path.write_bytes(data)
    for parsed in (parse_upload("eu.csv", data), up.parse_upload_path(path, "eu.csv", raw_sha256="x")[0]):
        assert parsed.meta["columns"] == ["Name", "Amount", "Rate"]
        assert _all_text(parsed) == "Name | Amount | Rate\nMüller | 1.250,50 | 4,5\nBeta; Co | 300 | "


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Name,Notes\nAcme,senior; secured\nBeta,none\n", "Name | Notes\nAcme | senior; secured\nBeta | none"),
        ('Name,"Notes; other"\nAcme,"a; b"\nBeta,"c; d"\n', "Name | Notes; other\nAcme | a; b\nBeta | c; d"),
        ("US;CA,5\nFR;DE,6\n", "US;CA | 5\nFR;DE | 6"),  # either could be the separator
        ("Notes\nsenior; secured\nnone\n", "Notes\nsenior; secured\nnone"),
        ("Smith; John\n", "Smith; John"),
        ("Name\tNotes\nAcme\ta; b\n", "Name\tNotes\nAcme\ta; b"),
        ("a;b\tc\nd;e\tf\n", "a;b\tc\nd;e\tf"),
    ],
)
def test_csv_is_read_at_its_commas_unless_semicolons_clearly_separate_it(text, expected):
    assert _all_text(parse_upload("plain.csv", text.encode())) == expected


def test_csv_separator_is_found_when_the_first_rows_are_longer_than_the_sample():
    row = "Acme;1,5;" + "x" * 9_000
    parsed = parse_upload("wide.csv", ("Name;Rate;Notes\n" + f"{row}\n" * 30).encode())
    assert parsed.meta["columns"] == ["Name", "Rate", "Notes"]
    assert parsed.meta["rows"] == 31


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "cp1252", "utf-16"])
def test_a39_text_files_from_windows_keep_their_signs(encoding, tmp_path):
    data = "Facility,Größe\r\nTLB,£250m\r\nRCF,€40m\r\n".encode(encoding)
    parsed = parse_upload("debt.csv", data)
    assert parsed.meta["columns"] == ["Facility", "Größe"]
    assert "TLB | £250m\nRCF | €40m" in parsed.chunks[0]["text"]
    path = tmp_path / "debt.csv"
    path.write_bytes(data)
    streamed, _ = up.parse_upload_path(path, "debt.csv", raw_sha256="x")
    assert streamed.chunks == parsed.chunks
    note = parse_upload("note.txt", "Zinssatz für Müller: 4,5 % – fällig".encode(encoding))
    assert "Zinssatz für Müller: 4,5 % – fällig" in note.chunks[0]["text"]
    if encoding != "cp1252":
        assert '"é": 1' in parse_upload("x.json", '{"é": 1}'.encode(encoding)).chunks[0]["text"]


def test_a39_one_damaged_byte_does_not_change_the_whole_file():
    data = "Müller £5 €6 ü ö ä".encode() + b" \xff end"
    assert "Müller £5 €6" in parse_upload("a.txt", data).chunks[0]["text"]
    with pytest.raises(ValueError, match="null bytes"):
        parse_upload("a.csv", b"a,b\x00c")


def test_a40_footnotes_and_endnotes_are_read_in_order():
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

    def note(kind: str, i: int, text: str, extra: str = "") -> str:
        return f'<w:{kind} w:id="{i}"{extra}><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:{kind}>'

    foot = (
        f'<w:footnotes {w}>'
        f'{note("footnote", -1, "line", " w:type=\"separator\"")}'
        f'{note("footnote", 2, "Before synergies of $12m.")}'
        f'{note("footnote", 5, "Net of cash.")}</w:footnotes>'
    )
    end = f'<w:endnotes {w}>{note("endnote", 3, "Source: lender call.")}</w:endnotes>'
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(minimal_docx(["Leverage was 4.5x"]))) as src, zipfile.ZipFile(out, "w") as dst:
        for n in src.namelist():
            raw = src.read(n)
            if n == "word/document.xml":
                refs = b'<w:r><w:footnoteReference w:id="5"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="3"/></w:r></w:p>'
                raw = raw.replace(b"</w:p>", refs, 1)
            dst.writestr(n, raw)
        dst.writestr("word/footnotes.xml", foot)
        dst.writestr("word/endnotes.xml", end)
    by_heading = {c["heading"]: c["text"] for c in parse_upload("memo.docx", out.getvalue()).chunks}
    assert by_heading["Footnotes"] == "Footnote 1: Net of cash.\n\nFootnote 2: Before synergies of $12m."
    assert by_heading["Endnotes"] == "Endnote 1: Source: lender call."


def test_a38_a_large_file_being_read_does_not_hold_up_a_small_one():
    held = [up._BACKGROUND_SEM.acquire(timeout=1) for _ in range(2)]
    try:
        start = time.perf_counter()
        assert parse_upload("a.txt", b"hello").chunks
        assert time.perf_counter() - start < 1
    finally:
        for _ in held:
            up._BACKGROUND_SEM.release()


def test_a44_files_with_one_name_get_their_folder():
    assert up.distinct_names(["A/Credit Agreement.pdf", "B/credit agreement.pdf", "B/Fees.pdf"]) == [
        "Credit Agreement (A).pdf",
        "credit agreement (B).pdf",
        "Fees.pdf",
    ]
    assert up.distinct_names(["2024/Q1/Model.xlsx", "2025/Q1/Model.xlsx", "Model.xlsx"]) == [
        "Model (2024 - Q1).xlsx",
        "Model (2025 - Q1).xlsx",
        "Model.xlsx",
    ]


def test_a41_grid_figures_show_every_digit_that_was_read():
    from edge_api.grid_excel import _number_format as fmt

    assert fmt("%", [5.125, 4.5]) == '0.000"%"'
    assert fmt("$m", [12.25]) == '"$"#,##0.00"m"' and fmt("$m", [12]) == '"$"#,##0.0"m"'
    assert fmt("", [12, None]) == "#,##0" and fmt("", [12.5]) == "#,##0.0"
    assert fmt("bps", [250]) == '#,##0" bps"' and fmt("x", [4.5]) == '0.00"x"'
    assert fmt("years", [0.1 + 0.2]) == '#,##0.0" years"'


def test_a34_results_that_excel_works_out_its_own_way_are_not_called_stale():
    raw = minimal_xlsx({
        "Sheet1": [
            [10, "=ROUND(2.5,0)", 4],
            [20, "=ROUND(-2.5,0)", 6],
            ["=SUBTOTAL(9,A1:A2)", "=ROUND(1.005,2)", None],
            [5, None, "=AVERAGE(C1,C2,C3)"],
            ["=SUBTOTAL(9,A1:A4)", None, "=MAX(C3,D9,-2)"],
        ]
    })
    good = {"A3": 30, "A5": 35, "B1": 3, "B2": -3, "B3": 1.01, "C4": 5, "C5": -2}

    def stale(res: dict[str, float]) -> set[str]:
        return {f["cell"] for f in analyze_workbook(_with_cached(raw, res)).findings if f["kind"] == "stale_cached_value"}

    assert stale(good) == set()
    assert stale({**good, "A5": 65, "B1": 2, "C4": 3.33}) == {"A5", "B1", "C4"}


def test_a34_a_filtered_sheet_is_not_second_guessed():
    wb = _rows_wb("Sheet1", [[v] for v in ("Amount", 10, 20, 30, "=SUBTOTAL(9,A2:A4)")])
    ws = wb.active
    ws.auto_filter.ref = "A1:A4"
    ws.row_dimensions[3].hidden = True
    found = analyze_workbook(_with_cached(wb, {"A5": 40})).findings
    assert not [f for f in found if f["kind"] == "stale_cached_value"]
