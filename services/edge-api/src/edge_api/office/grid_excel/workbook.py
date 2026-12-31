from __future__ import annotations

import datetime as dt
import io
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter

from edge_api.office.excel_common import FONT_BOLD as _FONT_BOLD
from edge_api.office.excel_common import FONT_SUB as _FONT_SUB
from edge_api.office.excel_common import FONT_TITLE as _FONT_TITLE
from edge_api.office.excel_common import THIN_BORDER as _BORDER
from edge_api.office.excel_common import TOTAL_BORDER as _TOTAL_BORDER
from edge_api.office.excel_common import TOTAL_FILL as _TOTAL_FILL
from edge_api.office.excel_common import safe_excel_text
from edge_api.office.excel_common import set_col_widths as _set_col_widths
from edge_api.office.excel_common import write_text_cell as _write_text_cell
from edge_api.office.grid_excel.sheets import _write_file_row, _write_headers, _write_summary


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

    figures, ans_widths, flag_widths, flags_total_col = _write_headers(
        ws_answers, ws_sources, ws_flags, columns, rows, num_cols
    )

    src_row = 2
    last_q_letter = get_column_letter(num_cols + 1) if num_cols else "B"

    for ri, row in enumerate(rows, start=2):
        fname = row.get("name") or ""
        a_file = ws_answers.cell(ri, 1)
        _write_text_cell(a_file, fname)
        a_file.font = _FONT_BOLD
        a_file.border = _BORDER
        a_file.alignment = Alignment(vertical="top", wrap_text=True)

        src_row = _write_file_row(
            ws_answers,
            ws_sources,
            ws_flags,
            columns,
            figures,
            row,
            ans_widths,
            flag_widths,
            src_row,
            ri,
            fname,
        )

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

    _write_text_cell(ws_summary.cell(1, 1), title)
    ws_summary.cell(1, 1).font = _FONT_TITLE
    meta_line = f"Data room: {space_name}" if space_name else "Conclave review grid"
    meta_line += f" · Exported {dt.datetime.now(dt.UTC).strftime('%d %b %Y %H:%M UTC')}"
    _write_text_cell(ws_summary.cell(2, 1), meta_line)
    ws_summary.cell(2, 1).font = _FONT_SUB

    _write_summary(ws_summary, columns, num_cols, num_rows, last_ans_row, figures)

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
