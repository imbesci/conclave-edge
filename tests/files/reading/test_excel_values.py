from __future__ import annotations

import datetime as dt
import io
import zipfile

import openpyxl
from edge_api.uploads.extracting import parse_upload

from tests.files.reading.helpers import _SS_NS, _all_text, _wb_bytes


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
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            f'<worksheet xmlns="{_SS_NS}"><sheetData>{sheet_xml}</sheetData></worksheet>',
        )
    return buf.getvalue()


def test_xlsx_openpyxl_dates_times_booleans_percents_and_numbers():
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


def test_xlsx_raw_styles_1900_leap_bug_float_noise_and_edge_cases():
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


def test_xlsx_1904_date_system():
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
