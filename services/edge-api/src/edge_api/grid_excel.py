"""Build an institutional Excel workbook from a review grid's exported data.

Includes four sheets:
- Summary: per-column live Excel formulas (counts, Not stated, COUNTIF flags, AVERAGE/MIN/MAX/SUM for numbers,
  Yes/No counts, earliest/latest dates) that recalculate when any cell in Answers or Flags changes.
- Answers: typed values with Excel number/date formats, frozen File column and header row, flag fills, per-row
  live flag counts, and internal hyperlinks (`#Sources!A<row>`) to each answer's source row.
- Sources: the quoted passages, page/sheet/cell locations, confidence, flags, and person corrections.
- Flags: matching row×column grid of flag reasons, powering live COUNTIF formulas on Summary and Answers.

Untrusted text starting with `=`, `+`, `-`, `@` (or control characters) is neutralized so it never becomes a formula.
"""

from __future__ import annotations

import datetime as dt
import io
import re
from typing import Any

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

_ILLEGAL_XML_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_FORMULA_TRIGGERS = ("=", "+", "-", "@")

_HEADER_FILL = PatternFill("solid", fgColor="18181B")
_SUBHEADER_FILL = PatternFill("solid", fgColor="F4F4F5")
_TOTAL_FILL = PatternFill("solid", fgColor="F4F4F5")
_FLAG_FILL = PatternFill("solid", fgColor="FEF3C7")
_CHECK_FLAG_FILL = PatternFill("solid", fgColor="FEE2E2")
_ZEBRA_FILL = PatternFill("solid", fgColor="FAFAFA")

_THIN = Side(style="thin", color="E4E4E7")
_MED_TOP = Side(style="medium", color="A1A1AA")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
_TOTAL_BORDER = Border(left=_THIN, right=_THIN, top=_MED_TOP, bottom=_THIN)

_FONT_TITLE = Font(name="Calibri", size=14, bold=True, color="09090B")
_FONT_SUB = Font(name="Calibri", size=10, color="52525B")
_FONT_HEADER = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
_FONT_BOLD = Font(name="Calibri", size=10, bold=True, color="09090B")
_FONT_BODY = Font(name="Calibri", size=10, color="09090B")
_FONT_LINK = Font(name="Calibri", size=10, color="1D4ED8", underline="single")
_FONT_MUTED = Font(name="Calibri", size=10, italic=True, color="71717A")
_FONT_FLAG = Font(name="Calibri", size=10, color="92400E")
_FONT_CHECK_FLAG = Font(name="Calibri", size=10, color="991B1B")


def safe_excel_text(value: Any, *, max_len: int = 32_000) -> str:
    """Clean illegal XML control chars and neutralize formula-triggering prefixes (`=`, `+`, `-`, `@`)."""
    raw = _ILLEGAL_XML_CHARS.sub(" ", str(value or ""))
    if len(raw) > max_len:
        raw = raw[: max_len - 1] + "…"
    stripped = raw.lstrip(" \t\r\n")
    if stripped.startswith(_FORMULA_TRIGGERS) or raw.startswith(("\t", "\r", "\n")):
        return "'" + raw
    return raw


def _number_format(unit: str) -> str:
    """Excel number format for a column's stored numeric unit (core stores % as e.g. 4.5, not 0.045)."""
    u = (unit or "").strip()
    if not u:
        return "#,##0.##"
    low = u.casefold().replace(" ", "")
    if low in ("%", "percent", "pct"):
        return '0.00"%"'
    if low in ("bps", "bp", "basispoints"):
        return '#,##0" bps"'
    if low in ("x", "times"):
        return '0.00"x"'
    if u[0] in "$€£¥":
        sym = u[0]
        rest = u[1:].strip().replace('"', "")
        if rest:
            return f'"{sym}"#,##0.0"{rest}"'
        return f'"{sym}"#,##0.00'
    clean_unit = u.replace('"', "")
    return f'#,##0.##" {clean_unit}"'


def _parse_iso_date(val: Any) -> dt.date | None:
    if not isinstance(val, str):
        return None
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", val.strip())
    if not m:
        return None
    try:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def _source_location(src: dict[str, Any]) -> str:
    if src.get("cell"):
        return f"{src['sheet']}!{src['cell']}" if src.get("sheet") else str(src["cell"])
    if src.get("page"):
        return f"Page {src['page']}"
    return str(src.get("sheet") or "")


def _write_text_cell(cell, text: str) -> None:
    """Write a string cell explicitly with data_type='s' so Excel/openpyxl never treats it as a formula."""
    cleaned = safe_excel_text(text)
    cell.value = cleaned
    cell.data_type = "s"


def _set_col_widths(ws, widths: dict[int, float]) -> None:
    for col_idx, w in widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = max(10, min(w, 60))


def build_grid_workbook(payload: dict[str, Any]) -> bytes:
    """Render core's `/v1/grids/{grid_id}/export` payload as `.xlsx` bytes."""
    wb = Workbook()
    ws_summary = wb.active
    assert ws_summary is not None
    ws_summary.title = "Summary"
    ws_answers = wb.create_sheet("Answers")
    ws_sources = wb.create_sheet("Sources")
    ws_flags = wb.create_sheet("Flags")

    title = safe_excel_text(payload.get("title") or "Review grid", max_len=200)
    space_name = safe_excel_text(payload.get("space_name") or "", max_len=160)
    columns: list[dict[str, Any]] = list(payload.get("columns") or [])
    rows: list[dict[str, Any]] = list(payload.get("rows") or [])
    num_cols = len(columns)
    num_rows = len(rows)
    last_ans_row = num_rows + 1

    # ------------------------------------------------------------------ Answers & Flags headers
    ws_answers.freeze_panes = "B2"
    ws_flags.freeze_panes = "B2"
    ws_sources.freeze_panes = "A2"

    _write_text_cell(ws_answers.cell(1, 1), "File")
    ws_answers.cell(1, 1).font = _FONT_HEADER
    ws_answers.cell(1, 1).fill = _HEADER_FILL
    ws_answers.cell(1, 1).alignment = Alignment(vertical="center")

    _write_text_cell(ws_flags.cell(1, 1), "File")
    ws_flags.cell(1, 1).font = _FONT_HEADER
    ws_flags.cell(1, 1).fill = _HEADER_FILL

    ans_widths: dict[int, float] = {1: 30}
    flag_widths: dict[int, float] = {1: 30}

    for ci, col in enumerate(columns, start=2):
        header_txt = col["title"] + (f" ({col['unit']})" if col.get("unit") else "")
        ac = ws_answers.cell(1, ci)
        _write_text_cell(ac, header_txt)
        ac.font = _FONT_HEADER
        ac.fill = _HEADER_FILL
        ac.alignment = Alignment(vertical="center", wrap_text=True)
        if col.get("question"):
            ac.comment = Comment(safe_excel_text(col["question"], max_len=800), "Conclave")

        fc = ws_flags.cell(1, ci)
        _write_text_cell(fc, col["title"])
        fc.font = _FONT_HEADER
        fc.fill = _HEADER_FILL
        ans_widths[ci] = max(16, min(32, len(header_txt) + 6))
        flag_widths[ci] = max(16, min(36, len(col["title"]) + 6))

    flags_total_col = num_cols + 2
    fc_head = ws_answers.cell(1, flags_total_col)
    _write_text_cell(fc_head, "Flags")
    fc_head.font = _FONT_HEADER
    fc_head.fill = _HEADER_FILL
    fc_head.alignment = Alignment(horizontal="right", vertical="center")
    ans_widths[flags_total_col] = 10
    ws_answers.row_dimensions[1].height = 26

    # ------------------------------------------------------------------ Sources headers
    src_headers = [
        ("Ref", 10),
        ("File", 28),
        ("Question", 22),
        ("Answer", 24),
        ("Location", 14),
        ("Quote", 52),
        ("Confidence", 14),
        ("Flag", 28),
        ("Checked by / Note", 26),
    ]
    for ci, (label, width) in enumerate(src_headers, start=1):
        sc = ws_sources.cell(1, ci)
        _write_text_cell(sc, label)
        sc.font = _FONT_HEADER
        sc.fill = _HEADER_FILL
        sc.alignment = Alignment(vertical="center")
        ws_sources.column_dimensions[get_column_letter(ci)].width = width
    ws_sources.row_dimensions[1].height = 24

    # ------------------------------------------------------------------ Populate Answers, Flags, Sources
    src_row = 2
    last_q_letter = get_column_letter(num_cols + 1) if num_cols else "B"

    for ri, row in enumerate(rows, start=2):
        fname = row.get("name") or ""
        a_file = ws_answers.cell(ri, 1)
        _write_text_cell(a_file, fname)
        a_file.font = _FONT_BOLD
        a_file.border = _BORDER
        a_file.alignment = Alignment(vertical="top", wrap_text=True)

        f_file = ws_flags.cell(ri, 1)
        _write_text_cell(f_file, fname)
        f_file.font = _FONT_BODY
        f_file.border = _BORDER

        ans_widths[1] = max(ans_widths[1], min(44, len(fname) + 3))
        cells_map: dict[str, dict[str, Any]] = row.get("cells") or {}

        for ci, col in enumerate(columns, start=2):
            cid = col["column_id"]
            cell_data = cells_map.get(cid) or {}
            ac = ws_answers.cell(ri, ci)
            ac.border = _BORDER
            ac.alignment = Alignment(vertical="top", wrap_text=True)

            fc = ws_flags.cell(ri, ci)
            fc.border = _BORDER

            flag_kind = cell_data.get("flag") or ""
            flag_reason = cell_data.get("flag_reason") or ""
            if flag_kind:
                _write_text_cell(fc, flag_reason or flag_kind)
                fc.font = _FONT_CHECK_FLAG if flag_kind == "check" else _FONT_FLAG
                fc.fill = _CHECK_FLAG_FILL if flag_kind == "check" else _FLAG_FILL
                flag_widths[ci] = max(flag_widths[ci], min(42, len(flag_reason) + 4))

            stated = cell_data.get("stated")
            kind = col["answer_type"]
            unit = col.get("unit") or ""

            if stated is False:
                _write_text_cell(ac, "Not stated")
                ac.font = _FONT_MUTED
            elif stated is True:
                val = cell_data.get("value")
                disp = cell_data.get("text") or ""
                if kind == "number" and isinstance(val, (int, float)) and not isinstance(val, bool):
                    ac.value = val
                    ac.number_format = _number_format(unit)
                    ac.alignment = Alignment(horizontal="right", vertical="top")
                    ac.font = _FONT_BODY
                elif kind == "date":
                    parsed_d = _parse_iso_date(val)
                    if parsed_d is not None:
                        ac.value = parsed_d
                        ac.number_format = "dd mmm yyyy"
                        ac.alignment = Alignment(horizontal="right", vertical="top")
                        ac.font = _FONT_BODY
                    else:
                        _write_text_cell(ac, disp or str(val or ""))
                        ac.font = _FONT_BODY
                elif kind == "yes_no" and isinstance(val, bool):
                    _write_text_cell(ac, "Yes" if val else "No")
                    ac.font = _FONT_BODY
                else:
                    _write_text_cell(ac, disp)
                    ac.font = _FONT_BODY
                    ans_widths[ci] = max(ans_widths[ci], min(44, len(disp) + 3))
            elif cell_data.get("error"):
                _write_text_cell(ac, f"Error: {cell_data['error']}")
                ac.font = _FONT_CHECK_FLAG

            if flag_kind:
                ac.fill = _CHECK_FLAG_FILL if flag_kind == "check" else _FLAG_FILL
                if flag_reason:
                    ac.comment = Comment(safe_excel_text(flag_reason, max_len=600), "Conclave")

            # Write source rows and hyperlink the answer cell to its first source row.
            sources: list[dict[str, Any]] = list(cell_data.get("sources") or [])
            checked_by = cell_data.get("by") or ""
            correction_reason = cell_data.get("reason") or ""
            checked_note = (
                f"{checked_by}: {correction_reason}".strip(": ")
                if checked_by or correction_reason
                else ""
            )
            conf_txt = (
                "Confirmed"
                if cell_data.get("checked_by_person") == "confirmation"
                else "Corrected"
                if cell_data.get("checked_by_person") == "correction"
                else str(cell_data.get("confidence") or "").capitalize()
            )
            answer_summary = cell_data.get("text") or ("Not stated" if stated is False else "")

            if sources or (stated is not None and (flag_kind or checked_note)):
                first_src_row = src_row
                entries = sources or [{"quote": "", "page": None, "sheet": None, "cell": None}]
                for s in entries:
                    ref_id = f"S{src_row - 1}"
                    _write_text_cell(ws_sources.cell(src_row, 1), ref_id)
                    _write_text_cell(ws_sources.cell(src_row, 2), fname)
                    _write_text_cell(ws_sources.cell(src_row, 3), col["title"])
                    _write_text_cell(ws_sources.cell(src_row, 4), answer_summary)
                    _write_text_cell(ws_sources.cell(src_row, 5), _source_location(s))
                    _write_text_cell(ws_sources.cell(src_row, 6), s.get("quote") or "")
                    _write_text_cell(ws_sources.cell(src_row, 7), conf_txt)
                    _write_text_cell(ws_sources.cell(src_row, 8), flag_reason)
                    _write_text_cell(ws_sources.cell(src_row, 9), checked_note)
                    for sc_i in range(1, 10):
                        sc = ws_sources.cell(src_row, sc_i)
                        sc.font = _FONT_BODY
                        sc.border = _BORDER
                        sc.alignment = Alignment(vertical="top", wrap_text=True)
                    src_row += 1
                if stated is not None:
                    ac.hyperlink = f"#Sources!A{first_src_row}"
                    if not flag_kind and stated is True:
                        ac.font = _FONT_LINK

        # Per-file live flag count formula on Answers
        rc = ws_answers.cell(ri, flags_total_col)
        rc.border = _BORDER
        rc.alignment = Alignment(horizontal="right", vertical="top")
        rc.font = _FONT_BOLD
        rc.value = f'=COUNTIF(Flags!B{ri}:{last_q_letter}{ri},"<>")' if num_cols else 0
        rc.number_format = "#,##0"

    if num_cols:
        ws_answers.auto_filter.ref = f"A1:{get_column_letter(flags_total_col)}{max(1, last_ans_row)}"
        ws_flags.auto_filter.ref = f"A1:{last_q_letter}{max(1, last_ans_row)}"
    ws_sources.auto_filter.ref = f"A1:I{max(1, src_row - 1)}"
    _set_col_widths(ws_answers, ans_widths)
    _set_col_widths(ws_flags, flag_widths)

    # ------------------------------------------------------------------ Summary sheet (live formulas)
    _write_text_cell(ws_summary.cell(1, 1), title)
    ws_summary.cell(1, 1).font = _FONT_TITLE
    meta_line = f"Data room: {space_name}" if space_name else "Conclave review grid"
    meta_line += f" · Exported {dt.datetime.now(dt.UTC).strftime('%d %b %Y %H:%M UTC')}"
    _write_text_cell(ws_summary.cell(2, 1), meta_line)
    ws_summary.cell(2, 1).font = _FONT_SUB

    _write_text_cell(ws_summary.cell(4, 1), "Files in grid")
    ws_summary.cell(4, 1).font = _FONT_BOLD
    c_files = ws_summary.cell(4, 2)
    c_files.value = f"=COUNTA(Answers!A2:A{last_ans_row})" if num_rows else 0
    c_files.font = _FONT_BOLD
    c_files.number_format = "#,##0"

    _write_text_cell(ws_summary.cell(4, 4), "Total flags")
    ws_summary.cell(4, 4).font = _FONT_BOLD
    c_flags = ws_summary.cell(4, 5)
    c_flags.value = f"=SUM(E7:E{6 + num_cols})" if num_cols else 0
    c_flags.font = _FONT_BOLD
    c_flags.number_format = "#,##0"

    sum_headers = [
        ("Question", 28),
        ("Type", 16),
        ("Answered", 12),
        ("Not stated", 12),
        ("Flagged", 12),
        ("Average / Yes", 16),
        ("Min / Earliest / No", 18),
        ("Max / Latest", 16),
        ("Total", 16),
    ]
    for ci, (label, width) in enumerate(sum_headers, start=1):
        hc = ws_summary.cell(6, ci)
        _write_text_cell(hc, label)
        hc.font = _FONT_HEADER
        hc.fill = _HEADER_FILL
        hc.alignment = Alignment(horizontal="right" if ci >= 3 else "left", vertical="center")
        ws_summary.column_dimensions[get_column_letter(ci)].width = width
    ws_summary.row_dimensions[6].height = 24

    type_labels = {
        "text": "Text",
        "number": "Number",
        "date": "Date",
        "yes_no": "Yes / No",
        "choice": "Choice",
        "list": "List",
    }

    for idx, col in enumerate(columns):
        r = 7 + idx
        ans_col_letter = get_column_letter(idx + 2)
        rng = f"Answers!{ans_col_letter}2:{ans_col_letter}{last_ans_row}"
        frng = f"Flags!{ans_col_letter}2:{ans_col_letter}{last_ans_row}"
        kind = col["answer_type"]
        unit = col.get("unit") or ""
        t_disp = type_labels.get(kind, kind) + (f" ({unit})" if unit else "")

        _write_text_cell(ws_summary.cell(r, 1), col["title"])
        ws_summary.cell(r, 1).font = _FONT_BOLD
        _write_text_cell(ws_summary.cell(r, 2), t_disp)
        ws_summary.cell(r, 2).font = _FONT_SUB

        if num_rows:
            ws_summary.cell(r, 3).value = f'=COUNTA({rng})-COUNTIF({rng},"Not stated")'
            ws_summary.cell(r, 4).value = f'=COUNTIF({rng},"Not stated")'
            ws_summary.cell(r, 5).value = f'=COUNTIF({frng},"<>")'
        else:
            ws_summary.cell(r, 3).value = 0
            ws_summary.cell(r, 4).value = 0
            ws_summary.cell(r, 5).value = 0
        for ci in (3, 4, 5):
            ws_summary.cell(r, ci).number_format = "#,##0"

        if num_rows and kind == "number":
            nfmt = _number_format(unit)
            ws_summary.cell(r, 6).value = f'=IF(COUNT({rng})>0,AVERAGE({rng}),"")'
            ws_summary.cell(r, 7).value = f'=IF(COUNT({rng})>0,MIN({rng}),"")'
            ws_summary.cell(r, 8).value = f'=IF(COUNT({rng})>0,MAX({rng}),"")'
            ws_summary.cell(r, 9).value = f'=IF(COUNT({rng})>0,SUM({rng}),"")'
            for ci in (6, 7, 8, 9):
                ws_summary.cell(r, ci).number_format = nfmt
        elif num_rows and kind == "yes_no":
            ws_summary.cell(r, 6).value = f'=COUNTIF({rng},"Yes")'
            ws_summary.cell(r, 7).value = f'=COUNTIF({rng},"No")'
            ws_summary.cell(r, 6).number_format = '#,##0" Yes"'
            ws_summary.cell(r, 7).number_format = '#,##0" No"'
        elif num_rows and kind == "date":
            ws_summary.cell(r, 7).value = f'=IF(COUNT({rng})>0,MIN({rng}),"")'
            ws_summary.cell(r, 8).value = f'=IF(COUNT({rng})>0,MAX({rng}),"")'
            ws_summary.cell(r, 7).number_format = "dd mmm yyyy"
            ws_summary.cell(r, 8).number_format = "dd mmm yyyy"

        for ci in range(1, 10):
            cell = ws_summary.cell(r, ci)
            cell.border = _BORDER
            if ci >= 3:
                cell.font = _FONT_BODY
                cell.alignment = Alignment(horizontal="right", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center")
            if idx % 2 == 1:
                cell.fill = _ZEBRA_FILL

    if num_cols:
        tot_row = 7 + num_cols
        _write_text_cell(ws_summary.cell(tot_row, 1), "Total across questions")
        ws_summary.cell(tot_row, 3).value = f"=SUM(C7:C{tot_row - 1})"
        ws_summary.cell(tot_row, 4).value = f"=SUM(D7:D{tot_row - 1})"
        ws_summary.cell(tot_row, 5).value = f"=SUM(E7:E{tot_row - 1})"
        for ci in range(1, 10):
            tc = ws_summary.cell(tot_row, ci)
            tc.font = _FONT_BOLD
            tc.fill = _TOTAL_FILL
            tc.border = _TOTAL_BORDER
            if ci in (3, 4, 5):
                tc.number_format = "#,##0"
                tc.alignment = Alignment(horizontal="right", vertical="center")

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
