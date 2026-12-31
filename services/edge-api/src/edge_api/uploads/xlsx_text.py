from __future__ import annotations

import io
import re
import zipfile
import zlib
from pathlib import Path
from typing import Any

from edge_api.uploads.archives import _open_ooxml_zip
from edge_api.uploads.limits import (
    MAX_CELL_CHARS,
    MAX_OOXML_UNCOMPRESSED,
    MAX_SECTION_CHARS,
    MAX_SHARED_STRINGS,
    MAX_SHEET_COLS,
    MAX_SHEET_ROWS,
    MAX_SHEET_TEXT,
    MAX_SHEETS,
    MAX_XML_ELEMENTS,
    SHEET_ROWS_PER_CHUNK,
)
from edge_api.uploads.sections import _col_index, _pack_chunks, _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_ooxml_sensitivity_labels
from edge_api.uploads.xlsx_formats import _format_xlsx_numeric, _read_xlsx_styles
from edge_api.uploads.xml_stream import _iter_zip_xml


def _stream_xlsx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    """Streaming XLSX parser: handles up to 50,000 rows per sheet with exact cell positions and O(1) XML RAM."""
    zf = _open_ooxml_zip(source, "XLSX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            shared_strings: list[str] = []
            truncated = False
            notices: list[str] = []
            date1904 = False
            xf_formats = _read_xlsx_styles(zf, budget) if "xl/styles.xml" in names else {}

            if "xl/sharedStrings.xml" in names:
                in_si = False
                rph_depth = 0
                si_parts: list[str] = []
                for event, tag, _attrs, text in _iter_zip_xml(
                    zf,
                    "xl/sharedStrings.xml",
                    budget,
                    "XLSX",
                    max_elements=MAX_XML_ELEMENTS,
                    text_tags=frozenset({"t"}),
                ):
                    if event == "start":
                        if tag == "si":
                            in_si = True
                            rph_depth = 0
                            si_parts.clear()
                        elif tag == "rPh" and in_si:
                            rph_depth += 1
                    elif event == "end":
                        if tag == "rPh" and rph_depth > 0:
                            rph_depth -= 1
                        elif tag == "t" and in_si and rph_depth == 0 and text:
                            si_parts.append(text)
                        elif tag == "si" and in_si:
                            in_si = False
                            s_val = "".join(si_parts)
                            if len(s_val) > MAX_CELL_CHARS:
                                s_val = s_val[:MAX_CELL_CHARS]
                                truncated = True
                                notices.append("Some very long cell values were shortened.")
                            shared_strings.append(s_val)
                            si_parts.clear()
                            if len(shared_strings) >= MAX_SHARED_STRINGS:
                                truncated = True
                                notices.append(
                                    "Some repeated text values were left out because the workbook is very large."
                                )
                                break

            sheet_meta: list[tuple[str, str]] = []
            if "xl/workbook.xml" in names:
                rid_to_target: dict[str, str] = {}
                if "xl/_rels/workbook.xml.rels" in names:
                    for event, tag, attrs, _txt in _iter_zip_xml(
                        zf, "xl/_rels/workbook.xml.rels", budget, "XLSX", text_tags=frozenset()
                    ):
                        if event == "start" and tag == "Relationship":
                            rid = attrs.get("Id", "")
                            tgt = attrs.get("Target", "").lstrip("/")
                            if rid and tgt:
                                rid_to_target[rid] = tgt if tgt.startswith("xl/") else f"xl/{tgt}"
                for event, tag, attrs, _txt in _iter_zip_xml(
                    zf, "xl/workbook.xml", budget, "XLSX", text_tags=frozenset()
                ):
                    if event == "start":
                        if tag == "workbookPr":
                            if attrs.get("date1904", "").lower() in ("1", "true"):
                                date1904 = True
                        elif tag == "sheet":
                            sname = attrs.get("name", "Sheet")
                            rid = next((v for k, v in attrs.items() if k.endswith(":id")), "")
                            tgt = rid_to_target.get(rid, "")
                            if tgt in names:
                                sheet_meta.append((sname, tgt))
            if not sheet_meta:
                for nm in sorted(
                    n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")
                ):
                    sheet_meta.append((Path(nm).stem, nm))
            if not sheet_meta:
                raise ValueError("XLSX workbook has no worksheets")

            sheet_names: list[str] = []
            total_rows = 0
            if len(sheet_meta) > MAX_SHEETS:
                truncated = True
                notices.append(f"Only the first {MAX_SHEETS} of {len(sheet_meta)} sheets were read.")

            for s_idx, (sname, path) in enumerate(sheet_meta[:MAX_SHEETS], start=1):
                sheet_names.append(sname)
                if sink.capped:
                    break
                row_count = 0
                sheet_chars = 0
                in_row = False
                in_cell = False
                cell_type = ""
                cell_fmt: tuple[int, int, int] | None = None
                cell_val = ""
                cell_formula = ""
                cell_col: int | None = None
                next_col = 0
                cur_row_num = 0
                is_parts: list[str] = []
                in_is = False
                row_cells: dict[int, str] = {}
                row_max_col = -1
                row_over_cols = False

                chunk_lines: list[str] = []
                chunk_chars = 0
                chunk_first_row = 0
                chunk_last_row = 0

                def flush_sheet_chunk(_lines=chunk_lines, _s_idx=s_idx, _sname=sname) -> bool:
                    nonlocal chunk_chars, chunk_first_row, chunk_last_row, truncated
                    if not _lines:
                        return True
                    span = (
                        f"rows {chunk_first_row}-{chunk_last_row}"
                        if chunk_last_row > chunk_first_row
                        else f"rows {chunk_first_row}"
                    )
                    ok = sink.add(
                        {"page": _s_idx, "heading": f"Sheet: {_sname} · {span}", "text": "\n".join(_lines)},
                        pages_read=_s_idx,
                    )
                    _lines.clear()
                    chunk_chars = 0
                    chunk_first_row = 0
                    chunk_last_row = 0
                    if not ok:
                        truncated = True
                    return ok

                for event, tag, attrs, text in _iter_zip_xml(
                    zf,
                    path,
                    budget,
                    "XLSX",
                    max_elements=MAX_XML_ELEMENTS,
                    text_tags=frozenset({"t", "v", "f"}),
                ):
                    if event == "start":
                        if tag == "row":
                            if row_count >= MAX_SHEET_ROWS:
                                truncated = True
                                notices.append(f"Sheet “{sname}” was cut off after {MAX_SHEET_ROWS:,} rows.")
                                break
                            row_count += 1
                            in_row = True
                            r_attr = attrs.get("r", "")
                            cur_row_num = (
                                int(r_attr) if r_attr.isdigit() and int(r_attr) >= 1 else (cur_row_num + 1)
                            )
                            row_cells.clear()
                            row_max_col = -1
                            next_col = 0
                            row_over_cols = False
                        elif tag == "c" and in_row:
                            in_cell = True
                            cell_type = attrs.get("t", "")
                            s_attr = attrs.get("s")
                            cell_fmt = xf_formats.get(s_attr) if s_attr and xf_formats else None
                            cell_val = ""
                            cell_formula = ""
                            is_parts.clear()
                            in_is = False
                            parsed_col = _col_index(attrs.get("r", ""))
                            if parsed_col is not None and parsed_col >= next_col:
                                cell_col = parsed_col
                            else:
                                cell_col = next_col
                            next_col = cell_col + 1
                        elif tag == "is" and in_cell:
                            in_is = True
                    else:
                        if tag == "t" and in_is and text:
                            is_parts.append(text)
                        elif tag == "is" and in_is:
                            in_is = False
                            cell_val = "".join(is_parts)
                        elif tag == "v" and in_cell:
                            if cell_type == "s":
                                if text.isdigit() and int(text) < len(shared_strings):
                                    cell_val = shared_strings[int(text)]
                                else:
                                    cell_val = ""
                                    truncated = True
                                    notices.append(
                                        "Some text references in the workbook could not be resolved."
                                    )
                            elif cell_type == "b":
                                cell_val = "TRUE" if text.strip().lower() in ("1", "true") else "FALSE"
                            elif cell_type in ("", "n"):
                                cell_val = _format_xlsx_numeric(text, cell_fmt, date1904)
                            else:
                                cell_val = text
                        elif tag == "f" and in_cell and text:
                            cell_formula = f"={text}"
                        elif tag == "c" and in_cell:
                            in_cell = False
                            cell_txt = (
                                (cell_val or cell_formula).replace("\r", " ").replace("\n", " ").strip()
                            )
                            if len(cell_txt) > MAX_CELL_CHARS:
                                cell_txt = cell_txt[:MAX_CELL_CHARS]
                                truncated = True
                                notices.append("Some very long cell values were shortened.")
                            if cell_col is not None:
                                if cell_col >= MAX_SHEET_COLS:
                                    row_over_cols = True
                                elif cell_txt:
                                    row_cells[cell_col] = cell_txt
                                    row_max_col = max(row_max_col, cell_col)
                        elif tag == "row" and in_row:
                            in_row = False
                            if row_over_cols:
                                truncated = True
                                notices.append(f"Columns past {MAX_SHEET_COLS} in “{sname}” were left out.")
                            if row_max_col >= 0:
                                line = " | ".join(row_cells.get(c, "") for c in range(row_max_col + 1))
                                if len(line) > MAX_SECTION_CHARS:
                                    line = line[:MAX_SECTION_CHARS]
                                    truncated = True
                                if (
                                    chunk_lines
                                    and (
                                        cur_row_num != chunk_last_row + 1
                                        or len(chunk_lines) >= SHEET_ROWS_PER_CHUNK
                                        or chunk_chars + len(line) + 1 > MAX_SECTION_CHARS
                                    )
                                    and not flush_sheet_chunk()
                                ):
                                    break
                                if not chunk_lines:
                                    chunk_first_row = cur_row_num
                                chunk_last_row = cur_row_num
                                chunk_lines.append(line)
                                chunk_chars += len(line) + 1
                                sheet_chars += len(line)
                                if sheet_chars > MAX_SHEET_TEXT:
                                    truncated = True
                                    notices.append(f"Sheet “{sname}” reached the text size limit.")
                                    break
                            row_cells.clear()
                flush_sheet_chunk()
                total_rows += row_count
                if sink.capped:
                    notices.append(f"Only the first {sink.max_sections:,} sections were read.")
                    break

            comment_parts = sorted(n for n in names if n.startswith("xl/comments") and n.endswith(".xml"))
            for cm in comment_parts:
                if sink.capped:
                    break
                cm_lines: list[str] = []
                cur_cm: list[str] = []
                for ev, tg, _at, tx in _iter_zip_xml(zf, cm, budget, "XLSX", text_tags=frozenset({"t"})):
                    if ev == "end" and tg == "t" and tx:
                        cur_cm.append(tx)
                    elif ev == "end" and tg == "comment":
                        txt_c = re.sub(r"\s+", " ", "".join(cur_cm)).strip()
                        cur_cm.clear()
                        if txt_c:
                            cm_lines.append(txt_c)
                if cm_lines:
                    for ch in _pack_chunks("\n".join(cm_lines), page=1, heading="Workbook Comments"):
                        if not sink.add(ch, pages_read=len(sheet_names) or 1):
                            truncated = True
                            break

            notice = " ".join(dict.fromkeys(notices))[:600]
            meta: dict[str, Any] = {"sheets": sheet_names, "rows": total_rows, "truncated": truncated}
            if sink.total == 0:
                meta["no_text"] = True
            if notice:
                meta["notice"] = notice
            mips = _extract_ooxml_sensitivity_labels(zf, budget, "XLSX")
            if mips:
                meta["sensitivity_labels"] = mips
            return len(sheet_names), meta, notice
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported XLSX archive: {exc}") from exc
