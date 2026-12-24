"""Audit regression tests for area `files` (edge-api and chat-adapter)."""

from __future__ import annotations

import datetime as dt
import io
import zipfile

import openpyxl
import pytest
from edge_api.uploads import parse_upload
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


