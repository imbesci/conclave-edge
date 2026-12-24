"""Audit regression tests for area `files` (edge-api and chat-adapter)."""

from __future__ import annotations

import datetime as dt
import io
import time
import tracemalloc
import zipfile

import openpyxl
import pytest
from edge_api import uploads as up
from edge_api import xlsx_review as xr
from edge_api.uploads import parse_upload
from edge_api.workbook_check import analyze_workbook
from openpyxl.utils import get_column_letter
from pypdf import PdfWriter


def _wb_bytes(wb: openpyxl.Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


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
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                f"{workbook_pr}"
                '<sheets><sheet name="Terms" sheetId="1" r:id="rId1"/></sheets>'
                "</workbook>"
            ),
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            (
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" '
                'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
                'Target="worksheets/sheet1.xml"/>'
                "</Relationships>"
            ),
        )
        if styles_xml is not None:
            zf.writestr("xl/styles.xml", styles_xml)
        if shared_strings is not None:
            sis = "".join(f"<si><t>{s}</t></si>" for s in shared_strings)
            zf.writestr(
                "xl/sharedStrings.xml",
                f'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">{sis}</sst>',
            )
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            (
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f"<sheetData>{sheet_xml}</sheetData>"
                "</worksheet>"
            ),
        )
    return buf.getvalue()


def _all_text(parsed) -> str:
    return "\n".join(c["text"] for c in parsed.chunks)


# ---------------------------------------------------------------------------
# A37: XLSX dates, datetimes, times, booleans, percentages, float noise, 1904
# ---------------------------------------------------------------------------


def test_a37_xlsx_openpyxl_dates_times_booleans_percents_and_numbers():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Schedule"
    ws["A1"], ws["B1"] = "Maturity", dt.date(2029, 1, 1)
    ws["B1"].number_format = "mm/dd/yyyy"
    ws["A2"], ws["B2"] = "Signed", dt.datetime(2029, 1, 1, 14, 30, 0)
    ws["B2"].number_format = "yyyy-mm-dd hh:mm:ss"
    ws["A3"], ws["B3"] = "Cutoff", dt.time(14, 30, 0)
    ws["B3"].number_format = "h:mm"
    ws["A4"], ws["B4"] = "Secured", True
    ws["A5"], ws["B5"] = "Subordinated", False
    ws["A6"], ws["B6"] = "Spread", 0.0425
    ws["B6"].number_format = "0.00%"
    ws["A7"], ws["B7"] = "RoundedPct", 0.1455
    ws["B7"].number_format = "0.0%"
    ws["A8"], ws["B8"] = "AmountM", 250.5
    ws["B8"].number_format = '$#,##0.0"m"'
    ws["A9"], ws["B9"] = "Years", 5.5
    ws["B9"].number_format = '0.0" yrs"'

    parsed = parse_upload("schedule.xlsx", _wb_bytes(wb))
    lines = _all_text(parsed).splitlines()
    assert lines == [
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
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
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
        '<xf numFmtId="0"/>'  # s=0 general
        '<xf numFmtId="14"/>'  # s=1 built-in date
        '<xf numFmtId="22"/>'  # s=2 built-in datetime
        '<xf numFmtId="20"/>'  # s=3 built-in time
        '<xf numFmtId="9"/>'  # s=4 built-in 0%
        '<xf numFmtId="10"/>'  # s=5 built-in 0.00%
        '<xf numFmtId="164"/>'  # s=6 custom date
        '<xf numFmtId="165"/>'  # s=7 custom 0.##%
        '<xf numFmtId="166"/>'  # s=8 elapsed [h]:mm
        '<xf numFmtId="167"/>'  # s=9 [Red]#,##0.00 (not a date!)
        '<xf numFmtId="0" xfId="1" applyNumberFormat="0"/>'  # s=10 inherits date from cellStyleXfs[1]
        "</cellXfs>"
        "</styleSheet>"
    )
    rows = (
        '<row r="1">'
        '<c r="A1" t="s" s="1"><v>0</v></c>'  # string header with date style stays string
        '<c r="B1" s="1"><v>1</v></c>'  # 1900-01-01
        '<c r="C1" s="1"><v>59</v></c>'  # 1900-02-28
        '<c r="D1" s="1"><v>61</v></c>'  # 1900-03-01
        '<c r="E1" s="6"><v>47119</v></c>'  # 2029-01-01
        "</row>"
        '<row r="2">'
        '<c r="A2" s="2"><v>47119.604166666664</v></c>'  # 2029-01-01T14:30:00
        '<c r="B2" s="3"><v>0.375</v></c>'  # 09:00
        '<c r="C2" s="8"><v>1.5</v></c>'  # 36:00 elapsed
        '<c r="D2" s="10"><v>47119</v></c>'  # inherited date 2029-01-01
        '<c r="E2" t="d"><v>2028-06-30</v></c>'  # ISO date cell
        "</row>"
        '<row r="3">'
        '<c r="A3" s="4"><v>0.0425</v></c>'  # 0% -> 4%
        '<c r="B3" s="5"><v>0.042500000000000003</v></c>'  # 0.00% -> 4.25%
        '<c r="C3" s="7"><v>0.04</v></c>'  # 0.##% -> 4%
        '<c r="D3" s="7"><v>0.0425</v></c>'  # 0.##% -> 4.25%
        '<c r="E3" s="5"><v>-0.0425</v></c>'  # -4.25%
        "</row>"
        '<row r="4">'
        '<c r="A4"><v>0.30000000000000004</v></c>'
        '<c r="B4"><v>12.300000000000001</v></c>'
        '<c r="C4"><v>1.9999999999999998</v></c>'
        '<c r="D4" s="9"><v>125.0</v></c>'
        '<c r="E4"><v>12345678901234567</v></c>'
        "</row>"
        '<row r="5">'
        '<c r="A5" t="e"><v>#DIV/0!</v></c>'
        '<c r="B5" t="str"><v>0.30000000000000004</v></c>'
        '<c r="C5" s="1"><v>-5</v></c>'  # out-of-range date falls back safely
        '<c r="D5"><v>-0.0</v></c>'
        "</row>"
    )
    data = _raw_xlsx(rows, styles_xml=styles, shared_strings=["Maturity"])
    parsed = parse_upload("terms.xlsx", data)
    lines = _all_text(parsed).splitlines()
    assert lines == [
        "Maturity | 1900-01-01 | 1900-02-28 | 1900-03-01 | 2029-01-01",
        "2029-01-01T14:30:00 | 09:00 | 36:00 | 2029-01-01 | 2028-06-30",
        "4% | 4.25% | 4% | 4.25% | -4.25%",
        "0.3 | 12.3 | 2 | 125 | 12345678901234567",
        "#DIV/0! | 0.30000000000000004 | -5 | 0",
    ]


def test_a37_xlsx_1904_date_system():
    styles = (
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/></cellXfs>'
        "</styleSheet>"
    )
    rows = (
        '<row r="1">'
        '<c r="A1" s="1"><v>0</v></c>'  # 1904-01-01
        '<c r="B1" s="1"><v>45657</v></c>'  # 2029-01-01
        '<c r="C1" s="2"><v>45657.604166666664</v></c>'  # 2029-01-01T14:30:00
        "</row>"
    )
    data = _raw_xlsx(rows, styles_xml=styles, workbook_pr='<workbookPr date1904="1"/>')
    parsed = parse_upload("mac1904.xlsx", data)
    assert _all_text(parsed) == "1904-01-01 | 2029-01-01 | 2029-01-01T14:30:00"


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
    kids = []
    oid = 4
    for content in pages:
        p_id, c_id = oid, oid + 1
        oid += 2
        kids.append(f"{p_id} 0 R")
        objs.append(
            f"{p_id} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {c_id} 0 R >> endobj\n".encode()
        )
        if content is None:
            bad_stream = b"ZZZZZZ>"
            objs.append(
                f"{c_id} 0 obj << /Filter /ASCIIHexDecode /Length {len(bad_stream)} >> stream\n".encode()
                + bad_stream
                + b"\nendstream endobj\n"
            )
        else:
            esc = content.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            stream = f"BT /F1 11 Tf 72 720 Td ({esc}) Tj ET".encode("latin-1") if esc else b""
            objs.append(
                f"{c_id} 0 obj << /Length {len(stream)} >> stream\n".encode()
                + stream
                + b"\nendstream endobj\n"
            )
    objs[1] = f"2 0 obj << /Type /Pages /Kids [{' '.join(kids)}] /Count {len(pages)} >> endobj\n".encode()
    buf = bytearray(b"%PDF-1.4\n")
    offs = [0]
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
    pdf = _make_pdf_with_bad_pages(["Credit Agreement Page One", None, "Covenant Schedule Page Three"])
    parsed = parse_upload("agreement.pdf", pdf)
    assert parsed.page_count == 3
    text = _all_text(parsed)
    assert "Credit Agreement Page One" in text
    assert "Covenant Schedule Page Three" in text
    assert "page 2" in parsed.notice.lower()
    assert parsed.meta["extracted_pages"] == 2
    assert parsed.meta["unreadable_pages"] == [2]


def test_a35_pdf_multiple_unreadable_pages_listed_compactly():
    pdf = _make_pdf_with_bad_pages(["P1", None, None, None, "P5", "P6", None, "P8"])
    parsed = parse_upload("mixed.pdf", pdf)
    assert parsed.page_count == 8
    assert parsed.meta["extracted_pages"] == 4
    assert parsed.meta["unreadable_pages"] == [2, 3, 4, 7]
    assert "2-4" in parsed.notice and "7" in parsed.notice


def test_a35_pdf_all_pages_unreadable_keeps_file_and_reports_pages():
    pdf = _make_pdf_with_bad_pages([None, None])
    parsed = parse_upload("broken_pages.pdf", pdf)
    assert parsed.page_count == 2
    assert parsed.meta["extracted_pages"] == 0
    assert parsed.meta["no_text"] is True
    assert "1-2" in parsed.notice
    assert "scan" not in parsed.notice.lower()


# ---------------------------------------------------------------------------
# A36: Owner-locked / permission-restricted PDFs open with empty password
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-128", "AES-256"])
def test_a36_pdf_with_permissions_lock_only_opens_and_extracts(algorithm: str):
    base = _make_pdf_with_bad_pages(["Confidential Term Sheet Facility B"])
    writer = PdfWriter(clone_from=io.BytesIO(base))
    writer.encrypt(user_password="", owner_password="dataroom-owner-lock", algorithm=algorithm)
    buf = io.BytesIO()
    writer.write(buf)

    parsed = parse_upload("restricted.pdf", buf.getvalue())
    assert parsed.page_count == 1
    assert "Confidential Term Sheet Facility B" in _all_text(parsed)


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-256"])
def test_a36_pdf_requiring_user_password_is_still_refused(algorithm: str):
    base = _make_pdf_with_bad_pages(["Secret content"])
    writer = PdfWriter(clone_from=io.BytesIO(base))
    writer.encrypt(user_password="open-sesame", owner_password="owner", algorithm=algorithm)
    buf = io.BytesIO()
    writer.write(buf)

    with pytest.raises(ValueError, match="password"):
        parse_upload("locked.pdf", buf.getvalue())


# ---------------------------------------------------------------------------
# A32: Realistic financial models produce zero false alarms; planted errors caught
# ---------------------------------------------------------------------------


def _inject_cached(data: bytes, sheet_xml_path: str, cached: dict[str, str]) -> bytes:
    from xml.etree import ElementTree as ET

    out = io.BytesIO()
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", ns)
    with zipfile.ZipFile(io.BytesIO(data), "r") as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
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


def _model_three_statement() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "ThreeStatement"
    ws.append(["Line Item", 2023, 2024, 2025, 2026, 2027, 2028])
    # Income Statement (2 historical + 4 forecast years)
    ws.append(["Revenue", 400, 440, "=C2*1.08", "=D2*1.08", "=E2*1.08", "=F2*1.08"])
    ws.append(["COGS", 220, 240, "=C3*1.06", "=D3*1.06", "=E3*1.06", "=F3*1.06"])
    ws.append(["Gross Profit", "=B2-B3", "=C2-C3", "=D2-D3", "=E2-E3", "=F2-F3", "=G2-G3"])
    ws.append(["SG&A", 70, 75, "=C5*1.04", "=D5*1.04", "=E5*1.04", "=F5*1.04"])
    ws.append(["R&D", 30, 32, "=C6*1.04", "=D6*1.04", "=E6*1.04", "=F6*1.04"])
    ws.append([
        "Total OpEx",
        "=SUM(B5:B6)",
        "=SUM(C5:C6)",
        "=SUM(D5:D6)",
        "=SUM(E5:E6)",
        "=SUM(F5:F6)",
        "=SUM(G5:G6)",
    ])
    ws.append(["EBITDA", "=B4-B7", "=C4-C7", "=D4-D7", "=E4-E7", "=F4-F7", "=G4-G7"])
    ws.append(["D&A", 20, 22, "=D2*0.05", "=E2*0.05", "=F2*0.05", "=G2*0.05"])
    ws.append(["EBIT", "=B8-B9", "=C8-C9", "=D8-D9", "=E8-E9", "=F8-F9", "=G8-G9"])
    ws.append(["Interest", 15, 14, "=C17*0.06", "=D17*0.06", "=E17*0.06", "=F17*0.06"])
    ws.append(["EBT", "=B10-B11", "=C10-C11", "=D10-D11", "=E10-E11", "=F10-F11", "=G10-G11"])
    ws.append([
        "Taxes",
        "=MAX(0,B12*0.25)",
        "=MAX(0,C12*0.25)",
        "=MAX(0,D12*0.25)",
        "=MAX(0,E12*0.25)",
        "=MAX(0,F12*0.25)",
        "=MAX(0,G12*0.25)",
    ])
    ws.append(["Net Income", "=B12-B13", "=C12-C13", "=D12-D13", "=E12-E13", "=F12-F13", "=G12-G13"])
    ws.append([])
    # Balance Sheet & Cash Flow Roll-Forward
    ws.append(["Cash", 50, "=B16+C22", "=C16+D22", "=D16+E22", "=E16+F22", "=F16+G22"])
    ws.append(["Debt", 250, "=B17-C21", "=C17-D21", "=D17-E21", "=E17-F21", "=F17-G21"])
    ws.append(["PP&E", 300, "=B18+C20-C9", "=C18+D20-D9", "=D18+E20-E9", "=E18+F20-F9", "=F18+G20-G9"])
    ws.append(["Operating CF", "=B14+B9", "=C14+C9", "=D14+D9", "=E14+E9", "=F14+F9", "=G14+G9"])
    ws.append(["CapEx", 25, 26, "=D2*0.06", "=E2*0.06", "=F2*0.06", "=G2*0.06"])
    ws.append(["Debt Paydown", 10, 15, 15, 15, 15, 15])
    ws.append(["Net Cash Change", "=B19-B20-B21", "=C19-C20-C21", "=D19-D20-D21", "=E19-E20-E21", "=F19-F20-F21", "=G19-G20-G21"])
    return wb


def _model_ltm_bridge() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "LTMBridge"
    ws.append(["Metric", "Q1'24", "Q2'24", "Q3'24", "Q4'24", "Q1'25", "Q2'25", "FY24", "LTM Q2'25"])
    ws.append(["Revenue", 100, 105, 110, 115, 112, 118, "=SUM(B2:E2)", "=SUM(D2:G2)"])
    ws.append(["COGS", 55, 57, 59, 61, 60, 62, "=SUM(B3:E3)", "=SUM(D3:G3)"])
    ws.append(["EBITDA", "=B2-B3", "=C2-C3", "=D2-D3", "=E2-E3", "=F2-F3", "=G2-G3", "=SUM(B4:E4)", "=SUM(D4:G4)"])
    # Rolling 4-quarter LTM series underneath
    ws.append(["LTM Revenue", None, None, None, "=SUM(B2:E2)", "=SUM(C2:F2)", "=SUM(D2:G2)"])
    ws.append(["LTM EBITDA", None, None, None, "=SUM(B4:E4)", "=SUM(C4:F4)", "=SUM(D4:G4)"])
    ws.append([])
    # Standard FY - Prior YTD + Current YTD bridge
    ws.append(["Bridge Line", "FY24", "6M'24", "6M'25", "LTM"])
    ws.append(["Revenue", "=H2", "=SUM(B2:C2)", "=SUM(F2:G2)", "=B9-C9+D9"])
    ws.append(["EBITDA", "=H4", "=SUM(B4:C4)", "=SUM(F4:G4)", "=B10-C10+D10"])
    return wb


def _model_borrowing_base() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "BorrowingBase"
    ws.append(["Collateral Category", "Gross Balance", "Ineligibles", "Eligible", "Advance Rate", "Availability"])
    ws.append(["Domestic AR < 90d", 80.0, 5.0, "=B2-C2", 0.85, "=D2*E2"])
    ws.append(["Investment Grade AR", 45.0, 2.0, "=B3-C3", 0.90, "=D3*E3"])
    ws.append(["Finished Goods Inv", 60.0, 8.0, "=B4-C4", 0.65, "=D4*E4"])
    ws.append(["Raw Materials Inv", 25.0, 4.0, "=B5-C5", 0.50, "=D5*E5"])
    ws.append(["Total Collateral", "=SUM(B2:B5)", "=SUM(C2:C5)", "=SUM(D2:D5)", "=F6/D6", "=SUM(F2:F5)"])
    ws.append([])
    ws.append(["Reserves", None, None, None, None, 12.0])
    ws.append(["Net Borrowing Base", None, None, None, None, "=F6-F8"])
    ws.append(["Facility Commitment", None, None, None, None, 150.0])
    ws.append(["Effective Line Cap", None, None, None, None, "=MIN(F9,F10)"])
    ws.append(["Drawn Revolver", None, None, None, None, 85.0])
    ws.append(["Excess Availability", None, None, None, None, "=F11-F12"])
    return wb


def _model_quarterly_h1_h2_fy() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Quarterly"
    ws.append(["Line Item", "Q1", "Q2", "Q3", "Q4", "H1", "H2", "FY"])
    ws.append(["Revenue", 120, 128, 135, 142, "=SUM(B2:C2)", "=SUM(D2:E2)", "=SUM(B2:E2)"])
    ws.append(["COGS", 66, 70, 74, 78, "=SUM(B3:C3)", "=SUM(D3:E3)", "=SUM(B3:E3)"])
    ws.append(["Gross Profit", "=B2-B3", "=C2-C3", "=D2-D3", "=E2-E3", "=SUM(B4:C4)", "=SUM(D4:E4)", "=SUM(F4:G4)"])
    ws.append(["OpEx", 24, 25, 26, 27, "=SUM(B5:C5)", "=SUM(D5:E5)", "=SUM(B5:E5)"])
    ws.append(["EBITDA", "=B4-B5", "=C4-C5", "=D4-D5", "=E4-E5", "=SUM(B6:C6)", "=SUM(D6:E6)", "=SUM(F6:G6)"])
    ws.append([])
    # Interleaved Q1, Q2, H1, Q3, Q4, H2, FY layout on same sheet
    ws.append(["Interleaved", "Q1", "Q2", "H1", "Q3", "Q4", "H2", "FY"])
    ws.append(["Bookings", 50, 55, "=SUM(B9:C9)", 60, 65, "=SUM(E9:F9)", "=D9+G9"])
    ws.append(["Billings", 48, 52, "=SUM(B10:C10)", 58, 62, "=SUM(E10:F10)", "=D10+G10"])
    return wb


def _model_cumulative_cash_flow() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "CashFlow"
    ws.append(["Metric", "Y1", "Y2", "Y3", "Y4", "Y5", "Total"])
    ws.append(["Operating CF", 40, 48, 55, 62, 70, "=SUM(B2:F2)"])
    ws.append(["CapEx", 15, 16, 17, 18, 19, "=SUM(B3:F3)"])
    ws.append(["Free Cash Flow", "=B2-B3", "=C2-C3", "=D2-D3", "=E2-E3", "=F2-F3", "=SUM(B4:F4)"])
    ws.append([
        "Cumulative FCF",
        "=B4",
        "=SUM($B4:C4)",
        "=SUM($B4:D4)",
        "=SUM($B4:E4)",
        "=SUM($B4:F4)",
    ])
    ws.append([])
    # Vertical cumulative schedule
    ws.append(["Period", "Cash Flow", "Cumulative"])
    for idx, cf in enumerate((25, 32, 38, 44, 51), start=8):
        ws.cell(idx, 1, f"Year {idx - 7}")
        ws.cell(idx, 2, cf)
        ws.cell(idx, 3, f"=SUM(B$8:B{idx})")
    ws.cell(13, 1, "Total")
    ws.cell(13, 2, "=SUM(B8:B12)")
    return wb


def _model_returns_table() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Returns"
    ws.append(["Entry EBITDA", 50])
    ws.append(["Entry Multiple", 8.0])
    ws.append(["Entry EV", "=B1*B2"])
    ws.append(["Entry Debt", 250])
    ws.append(["Sponsor Equity", "=B3-B4"])
    ws.append(["Hold Years", 5])
    ws.append(["Exit Debt", 120])
    ws.append([])
    # 2D MOIC sensitivity table: Exit Multiple (cols) x Exit EBITDA (rows)
    ws["A10"] = "MOIC"
    multiples = [7.0, 7.5, 8.0, 8.5, 9.0]
    ebitdas = [60, 65, 70, 75, 80]
    for j, mult in enumerate(multiples, start=2):
        ws.cell(10, j, mult)
    for i, eb in enumerate(ebitdas, start=11):
        ws.cell(i, 1, eb)
        for j in range(2, 7):
            cl = get_column_letter(j)
            ws.cell(i, j, f"=($A{i}*{cl}$10-$B$7)/$B$5")
    ws["A17"] = "IRR"
    for j, mult in enumerate(multiples, start=2):
        ws.cell(17, j, mult)
    for i, eb in enumerate(ebitdas, start=18):
        ws.cell(i, 1, eb)
        for j in range(2, 7):
            cl = get_column_letter(j)
            ws.cell(i, j, f"=((($A{i}*{cl}$17-$B$7)/$B$5)^(1/$B$6))-1")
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
    wb = builder()
    report = analyze_workbook(_wb_bytes(wb))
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
    # Plant 10 distinct mistakes in realistic models and assert each is found.
    # 1-2: Three-statement -> typed-over forecast cell + pattern break
    wb1 = _model_three_statement()
    ws1 = wb1["ThreeStatement"]
    ws1["E2"] = 515.0  # Mistake 1: typed-over number inside Revenue forecast formulas
    ws1["D4"] = "=D2-D3+99"  # Mistake 2: formula pattern break in Gross Profit
    r1 = analyze_workbook(_wb_bytes(wb1))
    f1 = {(f["kind"], f["cell"]) for f in r1.findings}
    assert ("typed_over", "E2") in f1
    assert ("pattern_break", "D4") in f1

    # 3-4: Borrowing base -> incomplete vertical SUM + text cell in arithmetic
    wb2 = _model_borrowing_base()
    ws2 = wb2["BorrowingBase"]
    ws2["B6"] = "=SUM(B2:B4)"  # Mistake 3: misses B5
    ws2["C3"] = "TBD"  # Mistake 4: text cell used in D3 = B3-C3
    r2 = analyze_workbook(_wb_bytes(wb2))
    f2 = {(f["kind"], f["cell"]) for f in r2.findings}
    assert ("incomplete_total", "B6") in f2
    assert ("empty_or_text_ref", "D3") in f2

    # 5-6: Quarterly model -> incomplete horizontal SUM (missing Q4 not covered elsewhere) + hidden row in total
    wb3 = _model_quarterly_h1_h2_fy()
    ws3 = wb3["Quarterly"]
    ws3["G2"] = "=SUM(D2:D2)"  # H2 doesn't cover E2
    ws3["H2"] = "=SUM(B2:D2)"  # Mistake 5: FY misses E2 and no other sum covers E2
    ws3.row_dimensions[3].hidden = True
    ws3["B12"] = "=SUM(B2:B3)"  # Mistake 6: sums hidden row 3 with non-zero COGS
    r3 = analyze_workbook(_wb_bytes(wb3))
    f3 = {(f["kind"], f["cell"]) for f in r3.findings}
    assert ("incomplete_total", "H2") in f3
    assert ("hidden_in_total", "B12") in f3

    # 7-10: Returns / CashFlow -> error value, external link, circular ref, stale cached value
    wb4 = _model_cumulative_cash_flow()
    ws4 = wb4["CashFlow"]
    ws4["H2"] = "=1/0"  # Mistake 7: error value (injected cached #DIV/0!)
    ws4["H3"] = "=[Other.xlsx]CashFlow!B2"  # Mistake 8: external link
    ws4["H5"] = "=H6+1"  # Mistake 9: circular reference H5 <-> H6
    ws4["H6"] = "=H5+1"
    raw4 = _inject_cached(
        _wb_bytes(wb4),
        "xl/worksheets/sheet1.xml",
        {
            "H2": "#DIV/0!",
            "G2": "999",  # Mistake 10: stale cached value (true SUM(B2:F2) = 275)
        },
    )
    r4 = analyze_workbook(raw4)
    f4 = {(f["kind"], f["cell"]) for f in r4.findings}
    assert ("error_value", "H2") in f4
    assert ("external_link", "H3") in f4
    assert ("circular_reference", "H5") in f4 or ("circular_reference", "H6") in f4
    assert ("stale_cached_value", "G2") in f4


# ---------------------------------------------------------------------------
# A33: Sparse sheets with far-out cells must stay fast and bounded in memory
# ---------------------------------------------------------------------------


def _sparse_workbook(sheet_count: int) -> bytes:
    wb = openpyxl.Workbook()
    for idx in range(sheet_count):
        ws = wb.active if idx == 0 else wb.create_sheet(f"Sparse{idx + 1}")
        ws.title = f"Sparse{idx + 1}"
        ws["A1"] = 10
        ws["A2"] = 20
        ws["A3"] = "=SUM(A1:A2)"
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

    assert report.sheets == sheet_count
    assert report.formulas == sheet_count
    assert report.findings == []
    assert peak < 25 * 1024 * 1024, f"Peak memory too high for {sheet_count} sparse sheets: {peak / 1024 / 1024:.1f} MB"
    assert elapsed < 2.0, f"Elapsed time too high for {sheet_count} sparse sheets: {elapsed:.2f}s"


# ---------------------------------------------------------------------------
# A31: xlsx_review stores numbers as numbers and refuses non-numbers in number/date cells
# ---------------------------------------------------------------------------


def test_a31_number_over_placeholder_text_is_stored_as_number_unless_text_format_or_id():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["A1"] = "TBD"  # placeholder text in General cell -> editing to number stores numeric
    ws["A2"] = "n/a"  # placeholder text -> editing to formatted number stores numeric
    ws["A3"] = "00123"  # numeric-looking text ID -> editing keeps text
    ws["A4"] = "TBD"
    ws["A4"].number_format = "@"  # explicit Text format -> editing keeps text
    ws["A5"] = "=SUM(A1:A2)"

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
    ws["B2"] = 25.0
    ws["B3"] = 40.0
    ws["E2"] = dt.date(2026, 4, 30)
    data = _wb_bytes(wb)

    cases = [
        ({"comment_id": "c1", "ref": "Model!B2", "old": "25", "new": "$4.2m"}, "number"),
        ({"comment_id": "c2", "ref": "Model!B2", "old": "25", "new": "250 bps"}, "number"),
        ({"comment_id": "c3", "ref": "Model!B3", "old": "40", "new": "TBD"}, "number"),
        ({"comment_id": "c4", "ref": "Model!E2", "old": "2026-04-30", "new": "15/05/2026"}, "date"),
        ({"comment_id": "c5", "ref": "Model!E2", "old": "2026-04-30", "new": "05/15/2026"}, "date"),
        ({"comment_id": "c6", "ref": "Model!E2", "old": "2026-04-30", "new": "next quarter"}, "date"),
    ]
    for edit, expected_word in cases:
        same, (res,) = xr.apply_edits(data, [edit])
        assert res["status"] == "refused", (edit, res)
        assert expected_word in res["reason"].lower(), res
        assert same is data


def test_a31_percentages_and_ids_stay_what_they_look_like():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["A1"], ws["A2"], ws["A3"] = "n/a", "TBD", "+44 20 7946 0000"
    ws["B1"] = 0.18
    ws["B1"].number_format = "0.0%"
    ws["B2"] = 18  # a percentage held as a plain number
    ws["C1"] = dt.date(2026, 4, 30)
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
    import docx
    import pptx
    from edge_api import docx_review as dr
    from edge_api import pptx_review as pr
    from pptx.util import Inches

    doc = docx.Document()
    doc.add_paragraph("Intro.")
    doc.add_paragraph("Close.")
    buf = io.BytesIO()
    doc.save(buf)
    ref = next(b["ref"] for b in dr.list_blocks(buf.getvalue()) if b["text"] == "Intro.")
    edits = [
        {"comment_id": f"c{i}", "ref": ref, "old": "Intro.", "new": text, "action": "insert_after"}
        for i, text in enumerate(["First.\nFirst, part two.", "Second.", "Third."])
    ]
    new, out = dr.apply_edits(buf.getvalue(), edits, [], asked_by="Ana")
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in dr.list_blocks(new)] == ["Intro.", "First.", "First, part two.", "Second.", "Third.", "Close."]

    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(2))
    box.text_frame.text = "Intro."
    buf = io.BytesIO()
    deck.save(buf)
    ref = next(b["ref"] for b in pr.list_blocks(buf.getvalue()) if b["text"] == "Intro.")
    new, out = pr.apply_edits(buf.getvalue(), [{**e, "ref": ref} for e in edits])
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in pr.list_blocks(new)] == ["Intro.", "First.", "First, part two.", "Second.", "Third."]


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
    import docx

    doc = docx.Document()
    doc.add_paragraph("Leverage was 4.5x")
    buf = io.BytesIO()
    doc.save(buf)
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

    def note(kind: str, i: int, text: str, extra: str = "") -> str:
        return f'<w:{kind} w:id="{i}"{extra}><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:{kind}>'

    foot = f'<w:footnotes {w}>{note("footnote", -1, "line", chr(32) + chr(119) + ":type=" + chr(34) + "separator" + chr(34))}{note("footnote", 2, "Before synergies of $12m.")}{note("footnote", 5, "Net of cash.")}</w:footnotes>'
    end = f'<w:endnotes {w}>{note("endnote", 3, "Source: lender call.")}</w:endnotes>'
    out = io.BytesIO()
    with zipfile.ZipFile(buf) as src, zipfile.ZipFile(out, "w") as dst:
        for n in src.namelist():
            raw = src.read(n)
            if n == "word/document.xml":
                refs = b'<w:r><w:footnoteReference w:id="5"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="3"/></w:r></w:p>'
                raw = raw.replace(b"</w:p>", refs, 1)
            dst.writestr(n, raw)
        dst.writestr("word/footnotes.xml", foot)
        dst.writestr("word/endnotes.xml", end)
    parsed = parse_upload("memo.docx", out.getvalue())
    by_heading = {c["heading"]: c["text"] for c in parsed.chunks}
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


def _with_results(wb: openpyxl.Workbook, results: dict[str, float]) -> bytes:
    """A workbook as Excel saves it, with the result of each formula. (openpyxl writes formulas without one.)"""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(_wb_bytes(wb))) as src, zipfile.ZipFile(out, "w") as dst:
        for n in src.namelist():
            raw = src.read(n).decode() if n == "xl/worksheets/sheet1.xml" else src.read(n)
            if isinstance(raw, str):
                for ref, value in results.items():
                    head, cell, rest = raw.partition(f'<c r="{ref}"')
                    raw = head + cell + rest.replace("<v />", f"<v>{value}</v>", 1).replace("<v></v>", f"<v>{value}</v>", 1)
            dst.writestr(n, raw)
    return out.getvalue()


def test_a34_results_that_excel_works_out_its_own_way_are_not_called_stale():
    wb = openpyxl.Workbook()
    ws = wb.active
    for r, v in enumerate([10, 20, "=SUBTOTAL(9,A1:A2)", 5, "=SUBTOTAL(9,A1:A4)"], start=1):
        ws.cell(r, 1, v)
    ws["B1"], ws["B2"], ws["B3"] = "=ROUND(2.5,0)", "=ROUND(-2.5,0)", "=ROUND(1.005,2)"
    ws["C1"], ws["C2"] = 4, 6
    ws["C4"], ws["C5"] = "=AVERAGE(C1,C2,C3)", "=MAX(C3,D9,-2)"
    good = {"A3": 30, "A5": 35, "B1": 3, "B2": -3, "B3": 1.01, "C4": 5, "C5": -2}
    stale = lambda res: {f["cell"] for f in analyze_workbook(_with_results(wb, res)).findings if f["kind"] == "stale_cached_value"}
    assert stale(good) == set()
    assert stale({**good, "A5": 65, "B1": 2, "C4": 3.33}) == {"A5", "B1", "C4"}


def test_a34_a_filtered_sheet_is_not_second_guessed():
    wb = openpyxl.Workbook()
    ws = wb.active
    for r, v in enumerate(["Amount", 10, 20, 30, "=SUBTOTAL(9,A2:A4)"], start=1):
        ws.cell(r, 1, v)
    ws.auto_filter.ref = "A1:A4"
    ws.row_dimensions[3].hidden = True
    found = analyze_workbook(_with_results(wb, {"A5": 40})).findings
    assert not [f for f in found if f["kind"] == "stale_cached_value"]
