from __future__ import annotations

import io
import re
import zipfile
import zlib
from pathlib import Path
from typing import Any

from edge_api.uploads.archives import _open_ooxml_zip
from edge_api.uploads.limits import (
    MAX_CHUNK_CHARS,
    MAX_DOCX_PARAGRAPHS,
    MAX_OOXML_UNCOMPRESSED,
    MAX_SHEET_COLS,
)
from edge_api.uploads.sections import _pack_chunks, _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_ooxml_sensitivity_labels
from edge_api.uploads.xml_stream import _iter_zip_xml


def _docx_notes(
    zf: zipfile.ZipFile, member: str, budget: list[int], name: str, order: list[str]
) -> list[str]:
    """``Footnote 3: …`` for each note the text refers to, numbered in the order they appear, as Word does."""
    element, texts, note, fallback = name.lower(), {}, None, 0
    for event, tag, attrs, text in _iter_zip_xml(zf, member, budget, "DOCX", text_tags=frozenset({"t"})):
        if tag == "Fallback":
            fallback += 1 if event == "start" else -1
        elif fallback:
            continue
        elif tag == element:
            note = (
                next((v for k, v in attrs.items() if k.rsplit(":", 1)[-1] == "id"), None)
                if event == "start"
                else None
            )
        elif note is not None and (event == "end") == (tag in ("t", "p")):
            texts.setdefault(note, []).append(
                text if tag == "t" else " " if tag in ("p", "tab", "br", "cr") else ""
            )
    out = []
    for i, ref in enumerate(dict.fromkeys(order), start=1):
        if body := re.sub(r"\s+", " ", "".join(texts.get(ref, []))).strip():
            out.append(f"{name} {i}: {body}")
    return out


def _stream_docx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    """Streaming DOCX parser supporting w:sdt content controls, nested tables, <w:tab/>, and mc:Fallback dedup."""
    zf = _open_ooxml_zip(source, "DOCX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            if "word/document.xml" not in names:
                raise ValueError("DOCX archive is missing word/document.xml")

            paragraphs = 0
            tables = 0
            page = 1
            cur_lines: list[str] = []
            cur_chars = 0
            cur_page = 1
            cur_heading = "Document"
            truncated = False
            notices: list[str] = []

            def flush() -> None:
                nonlocal cur_chars, truncated
                if not cur_lines:
                    return
                for ch in _pack_chunks("\n\n".join(cur_lines), page=cur_page, heading=cur_heading):
                    if not sink.add(ch, pages_read=cur_page):
                        truncated = True
                        break
                cur_lines.clear()
                cur_chars = 0

            def push_line(line: str) -> None:
                nonlocal cur_chars
                cur_lines.append(line)
                cur_chars += len(line) + 2
                if cur_chars >= MAX_CHUNK_CHARS * 2:
                    flush()

            tbl_stack: list[dict[str, Any]] = []
            p_depth = 0
            fallback_depth = 0
            cur_p_style = ""
            cur_p_parts: list[str] = []
            notes: dict[str, list[str]] = {"footnoteReference": [], "endnoteReference": []}

            for event, tag, attrs, text in _iter_zip_xml(
                zf, "word/document.xml", budget, "DOCX", text_tags=frozenset({"t"})
            ):
                if sink.capped:
                    break
                if tag == "Fallback":
                    fallback_depth = fallback_depth + 1 if event == "start" else max(0, fallback_depth - 1)
                    continue
                if fallback_depth > 0:
                    continue
                if event == "start":
                    if tag == "tbl":
                        if not tbl_stack:
                            tables += 1
                        tbl_stack.append(
                            {"rows": [], "in_row": False, "cur_row": [], "in_cell": False, "cur_cell": []}
                        )
                    elif tag == "tr" and tbl_stack:
                        top = tbl_stack[-1]
                        top["in_row"] = True
                        top["cur_row"] = []
                    elif tag == "tc" and tbl_stack and tbl_stack[-1]["in_row"]:
                        top = tbl_stack[-1]
                        top["in_cell"] = True
                        top["cur_cell"] = []
                    elif tag == "p":
                        p_depth += 1
                        if p_depth == 1:
                            cur_p_style = ""
                            cur_p_parts.clear()
                        elif cur_p_parts and cur_p_parts[-1] != "\n":
                            cur_p_parts.append("\n")
                    elif tag == "pStyle" and p_depth == 1 and not cur_p_style:
                        cur_p_style = next((v for k, v in attrs.items() if k.endswith("val")), "")
                    elif tag == "lastRenderedPageBreak" and not tbl_stack:
                        flush()
                        page += 1
                        cur_page = page
                    elif tag == "br" and p_depth > 0:
                        is_pg = any(k.endswith("type") and v == "page" for k, v in attrs.items())
                        if is_pg and not tbl_stack:
                            flush()
                            page += 1
                            cur_page = page
                        else:
                            cur_p_parts.append("\n")
                    elif tag == "cr" and p_depth > 0:
                        cur_p_parts.append("\n")
                    elif tag in ("tab", "ptab") and p_depth > 0:
                        cur_p_parts.append(" ")
                    elif tag == "noBreakHyphen" and p_depth > 0:
                        cur_p_parts.append("-")
                    elif tag in notes:
                        notes[tag].append(
                            next((v for k, v in attrs.items() if k.rsplit(":", 1)[-1] == "id"), "")
                        )
                else:
                    if tag == "t" and p_depth > 0 and text:
                        cur_p_parts.append(text)
                    elif tag == "p":
                        p_depth = max(0, p_depth - 1)
                        if p_depth == 0:
                            txt = re.sub(r"[ \t]+", " ", "".join(cur_p_parts)).strip()
                            cur_p_parts.clear()
                            if txt:
                                if tbl_stack and tbl_stack[-1]["in_cell"]:
                                    tbl_stack[-1]["cur_cell"].append(txt)
                                elif not tbl_stack:
                                    paragraphs += 1
                                    if paragraphs <= MAX_DOCX_PARAGRAPHS:
                                        if (
                                            cur_p_style.lower().startswith("heading")
                                            or cur_p_style.lower() == "title"
                                        ):
                                            flush()
                                            cur_heading = txt[:120]
                                            cur_page = page
                                        push_line(txt)
                                    else:
                                        truncated = True
                                        notices.append(
                                            f"Only the first {MAX_DOCX_PARAGRAPHS:,} paragraphs were read."
                                        )
                                        break
                        elif cur_p_parts and cur_p_parts[-1] != "\n":
                            cur_p_parts.append("\n")
                    elif tag == "tc" and tbl_stack and tbl_stack[-1]["in_cell"]:
                        top = tbl_stack[-1]
                        top["in_cell"] = False
                        top["cur_row"].append(" ".join(top["cur_cell"]).strip())
                        top["cur_cell"] = []
                    elif tag == "tr" and tbl_stack and tbl_stack[-1]["in_row"]:
                        top = tbl_stack[-1]
                        top["in_row"] = False
                        row_cells = top["cur_row"]
                        if len(row_cells) > MAX_SHEET_COLS:
                            truncated = True
                            notices.append(f"Table columns past {MAX_SHEET_COLS} were left out.")
                        if any(row_cells):
                            if len(tbl_stack) == 1:
                                if paragraphs <= MAX_DOCX_PARAGRAPHS:
                                    paragraphs += 1
                                    push_line(" | ".join(row_cells[:MAX_SHEET_COLS]))
                                else:
                                    truncated = True
                            else:
                                top["rows"].append(" | ".join(c for c in row_cells[:MAX_SHEET_COLS] if c))
                        top["cur_row"] = []
                    elif tag == "tbl" and tbl_stack:
                        frame = tbl_stack.pop()
                        if tbl_stack and frame["rows"]:
                            nested_txt = "; ".join(frame["rows"])
                            if tbl_stack[-1]["in_cell"]:
                                tbl_stack[-1]["cur_cell"].append(nested_txt)
                            elif paragraphs <= MAX_DOCX_PARAGRAPHS:
                                paragraphs += 1
                                push_line(nested_txt)
                        if not tbl_stack and paragraphs > MAX_DOCX_PARAGRAPHS:
                            truncated = True
                            notices.append(f"Only the first {MAX_DOCX_PARAGRAPHS:,} paragraphs were read.")
                            break
            flush()
            for tag, heading in (("footnoteReference", "Footnotes"), ("endnoteReference", "Endnotes")):
                member = f"word/{heading.lower()}.xml"
                if notes[tag] and member in names and not sink.capped:
                    cur_heading, cur_page = heading, page
                    for line in _docx_notes(zf, member, budget, heading[:-1], notes[tag]):
                        push_line(line)
                    flush()
            extra_word_parts = sorted(
                n
                for n in names
                if (
                    (n.startswith(("word/header", "word/footer")) or n == "word/comments.xml")
                    and n.endswith(".xml")
                )
            )
            for extra_member in extra_word_parts:
                if sink.capped:
                    break
                part_label = (
                    "Comments"
                    if extra_member == "word/comments.xml"
                    else ("Header" if "header" in extra_member else "Footer")
                )
                cur_heading, cur_page = part_label, page
                part_parts: list[str] = []
                fb_depth = 0
                for ev, tg, _at, tx in _iter_zip_xml(
                    zf, extra_member, budget, "DOCX", text_tags=frozenset({"t"})
                ):
                    if tg == "Fallback":
                        fb_depth += 1 if ev == "start" else -1
                    elif fb_depth:
                        continue
                    elif ev == "end" and tg == "t" and tx:
                        part_parts.append(tx)
                    elif ev == "end" and tg in ("tab", "br", "cr"):
                        part_parts.append(" ")
                    elif ev == "end" and tg == "p":
                        line = re.sub(r"\s+", " ", "".join(part_parts)).strip()
                        part_parts.clear()
                        if line:
                            push_line(line)
                if part_parts:
                    line = re.sub(r"\s+", " ", "".join(part_parts)).strip()
                    if line:
                        push_line(line)
                flush()
            if sink.capped:
                truncated = True
                notices.append(f"Only the first {sink.max_sections:,} sections were read.")
            notice = " ".join(dict.fromkeys(notices))[:600]
            meta: dict[str, Any] = {"paragraphs": paragraphs, "tables": tables, "truncated": truncated}
            if sink.total == 0:
                meta["no_text"] = True
            if notice:
                meta["notice"] = notice
            mips = _extract_ooxml_sensitivity_labels(zf, budget, "DOCX")
            if mips:
                meta["sensitivity_labels"] = mips
            return max(1, page), meta, notice
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported DOCX archive: {exc}") from exc
