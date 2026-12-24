"""Safe streaming parsing and chunking for in-room uploaded files (PDF, Excel .xlsx, Word .docx, PowerPoint .pptx, CSV, Markdown, TXT, JSON).

Defends against oversized files, mismatched magic bytes, ZIP bombs (including spoofed headers), path traversal,
XML entities (XXE/billion laughs), deeply nested or high-element-count or unique-name/namespace-expansion XML
memory/CPU bombs via raw chunked `xml.parsers.expat` (`namespace_separator=None`, zero DOM allocation),
encrypted PDFs, malformed CSV/JSON, and excessive PDF page counts before storing raw bytes in ArtifactStore.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import posixpath
import re
import threading
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from xml.parsers import expat

MAX_UPLOAD_BYTES = int(os.environ.get("CONCLAVE_MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))
MAX_OOXML_UNCOMPRESSED = 30 * 1024 * 1024
MAX_OOXML_ENTRIES = 500
MAX_XML_ELEMENTS = 400_000
MAX_XML_DEPTH = 64
MAX_JSON_DEPTH = 64
MAX_XML_NS_LEN = 512
MAX_XML_TAG_LEN = 256
MAX_XML_UNIQUE_NAMES = 2_000
MAX_XML_UNIQUE_NAME_BYTES = 128 * 1024
MAX_XML_ATTRS = 64
MAX_XML_ATTR_KEY_LEN = 256
MAX_XML_ATTR_VAL_LEN = 8192
MAX_XML_GFXDATA_LEN = 262_144
MAX_XML_ATTR_TOTAL_BYTES = 16_384
MAX_XML_TEXT_BYTES = 262_144
MAX_XML_PENDING_BYTES = 1_048_576
MAX_SHARED_STRINGS = 100_000
MAX_SHEET_ROWS = 200
MAX_CELL_CHARS = 4_000
MAX_SHEET_TEXT = 300_000
MAX_PDF_PAGES = 150
MAX_CHUNKS = 200
MAX_CHUNK_CHARS = 1200

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".pdf": "pdf",
    ".xlsx": "xlsx",
    ".docx": "docx",
    ".pptx": "pptx",
    ".csv": "csv",
    ".md": "markdown",
    ".txt": "text",
    ".json": "json",
}

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._ -]+")


@dataclass
class ParsedUpload:
    name: str
    kind: str
    page_count: int | None
    meta: dict[str, Any]
    chunks: list[dict[str, Any]]


def sanitize_filename(name: str) -> str:
    cleaned = _SAFE_NAME_RE.sub("_", Path(name or "upload").name).strip(" .")
    return cleaned[:160] or "upload"


def _pack_chunks(
    text: str, *, page: int | None = None, heading: str = "", max_chars: int = MAX_CHUNK_CHARS
) -> list[dict[str, Any]]:
    clean = text.replace("\x00", "").strip()
    if not clean:
        return []
    paras = [p.strip() for p in re.split(r"\n{2,}", clean) if p.strip()]
    out: list[str] = []
    cur = ""
    for p in paras:
        if len(p) > max_chars:
            if cur:
                out.append(cur)
                cur = ""
            for i in range(0, len(p), max_chars):
                out.append(p[i : i + max_chars])
        elif cur and len(cur) + len(p) + 2 > max_chars:
            out.append(cur)
            cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        out.append(cur)
    return [{"page": page, "heading": heading, "text": c} for c in out]


def _parse_pdf(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    if not data.startswith(b"%PDF-"):
        raise ValueError("file does not have a valid PDF header")
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ValueError("encrypted PDFs are not supported")
        total_pages = len(reader.pages)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"could not parse PDF: {exc}") from exc
    if total_pages == 0:
        raise ValueError("PDF has no pages")
    chunks: list[dict[str, Any]] = []
    extracted_pages = 0
    empty_pages = 0
    hit_chunk_cap = False
    for idx, page in enumerate(reader.pages[:MAX_PDF_PAGES], start=1):
        try:
            txt = (page.extract_text() or "").strip()
        except Exception as exc:
            raise ValueError(f"could not extract text from PDF page {idx}: {exc}") from exc
        if txt:
            extracted_pages += 1
            page_chunks = _pack_chunks(txt, page=idx, heading=f"Page {idx}")
            for ch in page_chunks:
                if len(chunks) >= MAX_CHUNKS:
                    hit_chunk_cap = True
                    break
                chunks.append(ch)
        else:
            empty_pages += 1
        if hit_chunk_cap:
            break
    meta = {
        "total_pages": total_pages,
        "extracted_pages": extracted_pages,
        "empty_pages": empty_pages,
        "truncated": total_pages > MAX_PDF_PAGES or hit_chunk_cap,
    }
    return total_pages, meta, chunks


_EMPTY_ATTRS: dict[str, str] = {}


def _iter_xml_events(
    raw: bytes,
    label: str = "OOXML",
    *,
    max_elements: int = MAX_XML_ELEMENTS,
    max_depth: int = MAX_XML_DEPTH,
    text_tags: frozenset[str] = frozenset({"t", "v", "f"}),
):
    """Streaming raw-expat XML event generator with ZERO namespace expansion, ZERO DOM allocation,
    explicit DTD/XXE/entity refusal, 4 KB chunk feeding, and unique-name/namespace/attribute/depth caps (B1).

    Yields `(event, local_tag, attrs_dict, text_str)` where attrs are populated on `"start"` and text on `"end"`.
    """
    parser = expat.ParserCreate(namespace_separator=None)
    depth = 0
    seen = 0
    seen_names: set[str] = set()
    unique_name_bytes = 0
    # Each stack item: (local_tag, list_of_text_chunks | None, text_len)
    tag_stack: list[list[Any]] = []
    batch: list[tuple[str, str, dict[str, str], str]] = []

    def _forbid_dtd(*_args):
        raise ValueError(f"invalid or unsafe XML in {label} archive: DTD/entity declarations are forbidden")

    def _record_name(nm: str) -> None:
        nonlocal unique_name_bytes
        if nm not in seen_names:
            seen_names.add(nm)
            unique_name_bytes += len(nm)
            if len(seen_names) > MAX_XML_UNIQUE_NAMES or unique_name_bytes > MAX_XML_UNIQUE_NAME_BYTES:
                raise ValueError(f"{label} XML exceeds maximum unique name limit")

    def _on_start(name: str, attrs: dict[str, str]) -> None:
        nonlocal depth, seen
        depth += 1
        seen += 1
        if depth > max_depth:
            raise ValueError(f"{label} XML exceeds maximum nesting depth ({max_depth})")
        if seen > max_elements:
            raise ValueError(f"{label} XML exceeds maximum element count ({max_elements})")
        if len(name) > MAX_XML_TAG_LEN:
            raise ValueError(f"{label} XML tag name exceeds maximum allowed length")
        _record_name(name)
        if attrs:
            if len(attrs) > MAX_XML_ATTRS:
                raise ValueError(f"{label} XML element exceeds maximum attribute count ({MAX_XML_ATTRS})")
            total_attr = 0
            for ak, av in attrs.items():
                lk, lv = len(ak), len(av)
                is_gfxdata = ak == "o:gfxdata" or ak.endswith(":gfxdata")
                val_limit = MAX_XML_GFXDATA_LEN if is_gfxdata else MAX_XML_ATTR_VAL_LEN
                if lk > MAX_XML_ATTR_KEY_LEN or lv > val_limit:
                    raise ValueError(f"{label} XML attribute exceeds maximum allowed length")
                if (ak == "xmlns" or ak.startswith("xmlns:")) and lv > MAX_XML_NS_LEN:
                    raise ValueError(f"{label} XML namespace exceeds maximum allowed length")
                _record_name(ak)
                if not is_gfxdata:
                    total_attr += lk + lv
            if total_attr > MAX_XML_ATTR_TOTAL_BYTES:
                raise ValueError(f"{label} XML element attributes exceed maximum size")
        local = name.rsplit(":", 1)[-1]
        tag_stack.append([local, [] if local in text_tags else None, 0])
        batch.append(("start", local, attrs if attrs else _EMPTY_ATTRS, ""))

    def _on_char(chunk: str) -> None:
        if not tag_stack:
            return
        top = tag_stack[-1]
        buf = top[1]
        if buf is not None and top[2] < MAX_XML_TEXT_BYTES:
            rem = MAX_XML_TEXT_BYTES - top[2]
            part = chunk if len(chunk) <= rem else chunk[:rem]
            buf.append(part)
            top[2] += len(part)

    def _on_end(_name: str) -> None:
        nonlocal depth
        depth = max(0, depth - 1)
        if tag_stack:
            local, buf, _n = tag_stack.pop()
            txt = "".join(buf) if buf else ""
            batch.append(("end", local, _EMPTY_ATTRS, txt))

    parser.StartDoctypeDeclHandler = _forbid_dtd
    parser.EntityDeclHandler = _forbid_dtd
    parser.UnparsedEntityDeclHandler = _forbid_dtd
    parser.NotationDeclHandler = _forbid_dtd
    parser.ExternalEntityRefHandler = _forbid_dtd
    parser.StartElementHandler = _on_start
    parser.CharacterDataHandler = _on_char
    parser.EndElementHandler = _on_end

    # Feed small 4 KB chunks so adversarial attributes/namespaces, multi-MB single tokens, or unique-tag storms fail in O(1) RAM!
    chunk_size = 4096
    last_idx = 0
    try:
        for off in range(0, len(raw), chunk_size):
            end_off = min(off + chunk_size, len(raw))
            parser.Parse(raw[off:end_off], False)
            last_idx = max(last_idx, parser.CurrentByteIndex)
            if end_off - last_idx > MAX_XML_PENDING_BYTES:
                raise ValueError(f"{label} XML token exceeds maximum allowed size")
            if batch:
                yield from batch
                batch.clear()
        parser.Parse(b"", True)
        if batch:
            yield from batch
            batch.clear()
    except ValueError:
        raise
    except (expat.ExpatError, LookupError) as exc:
        raise ValueError(f"invalid or unsafe XML in {label} archive: {exc}") from exc


def _read_zip_member_bounded(zf: zipfile.ZipFile, name: str, budget: list[int], label: str) -> bytes:
    """Decompress a single ZIP member with a strict running byte budget (guards spoofed ZIP headers)."""
    buf = bytearray()
    with zf.open(name, "r") as fh:
        while True:
            chunk = fh.read(65_536)
            if not chunk:
                break
            budget[0] -= len(chunk)
            if budget[0] < 0:
                raise ValueError(f"{label} uncompressed content exceeds safety limit")
            buf.extend(chunk)
    return bytes(buf)


def _open_ooxml_zip(data: bytes, label: str) -> zipfile.ZipFile:
    if not data.startswith(b"PK\x03\x04"):
        raise ValueError(f"file does not have a valid {label}/ZIP header")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise ValueError(f"invalid {label} archive") from exc
    infos = zf.infolist()
    if len(infos) > MAX_OOXML_ENTRIES:
        zf.close()
        raise ValueError(f"{label} archive has too many entries")
    total_uncomp = 0
    for info in infos:
        if info.filename.startswith("/") or ".." in Path(info.filename).parts:
            zf.close()
            raise ValueError(f"{label} archive contains unsafe paths")
        total_uncomp += info.file_size
        if total_uncomp > MAX_OOXML_UNCOMPRESSED:
            zf.close()
            raise ValueError(f"{label} uncompressed content exceeds safety limit")
    return zf


def _parse_docx(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    """Streaming DOCX parser supporting w:sdt content controls, tables, and <w:tab/> spacing (H4/M10/M12/M13)."""
    zf = _open_ooxml_zip(data, "DOCX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            if "word/document.xml" not in names:
                raise ValueError("DOCX archive is missing word/document.xml")
            raw = _read_zip_member_bounded(zf, "word/document.xml", budget, "DOCX")

            paragraphs = 0
            tables = 0
            page = 1
            sections: list[tuple[int, str, list[str]]] = []
            cur_lines: list[str] = []
            cur_page = 1
            cur_heading = "Document"
            truncated = False

            def flush() -> None:
                if cur_lines:
                    sections.append((cur_page, cur_heading, list(cur_lines)))
                    cur_lines.clear()

            # Streaming state with a nested-table stack (MEDIUM-5), mc:Fallback dedup, <w:ptab/>, and <w:noBreakHyphen/>!
            tbl_stack: list[dict[str, Any]] = []
            p_depth = 0
            fallback_depth = 0
            cur_p_style = ""
            cur_p_parts: list[str] = []

            for event, tag, attrs, text in _iter_xml_events(raw, "DOCX", text_tags=frozenset({"t"})):
                if tag == "Fallback":
                    if event == "start":
                        fallback_depth += 1
                    else:
                        fallback_depth = max(0, fallback_depth - 1)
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
                            # Separate nested text-box paragraphs (e.g. w:txbxContent) so figures never merge!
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
                        # M10: Preserve tab & positional-tab separation between figures (never merge `Debt<tab>410` -> `Debt410`!).
                        cur_p_parts.append(" ")
                    elif tag == "noBreakHyphen" and p_depth > 0:
                        cur_p_parts.append("-")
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
                                    if paragraphs <= 2000:
                                        if cur_p_style.lower().startswith("heading") or cur_p_style.lower() == "title":
                                            flush()
                                            cur_heading = txt[:120]
                                            cur_page = page
                                        cur_lines.append(txt)
                                    else:
                                        truncated = True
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
                        if len(row_cells) > 24:
                            truncated = True
                        if any(row_cells):
                            if len(tbl_stack) == 1:
                                if paragraphs <= 2000:
                                    paragraphs += 1
                                    cur_lines.append(" | ".join(row_cells[:24]))
                                else:
                                    truncated = True
                            else:
                                top["rows"].append(" | ".join(c for c in row_cells[:24] if c))
                        top["cur_row"] = []
                    elif tag == "tbl" and tbl_stack:
                        frame = tbl_stack.pop()
                        if tbl_stack and frame["rows"]:
                            # MEDIUM-5: Preserve nested table content inside the outer table cell without clobbering siblings!
                            nested_txt = "; ".join(frame["rows"])
                            if tbl_stack[-1]["in_cell"]:
                                tbl_stack[-1]["cur_cell"].append(nested_txt)
                            elif paragraphs <= 2000:
                                paragraphs += 1
                                cur_lines.append(nested_txt)
                        if not tbl_stack and paragraphs > 2000:
                            truncated = True
                            break
            flush()

            chunks: list[dict[str, Any]] = []
            for pg, hdg, lines in sections:
                for ch in _pack_chunks("\n\n".join(lines), page=pg, heading=hdg):
                    if len(chunks) >= MAX_CHUNKS:
                        truncated = True
                        break
                    chunks.append(ch)
                if len(chunks) >= MAX_CHUNKS:
                    break
            return max(1, page), {"paragraphs": paragraphs, "tables": tables, "truncated": truncated}, chunks
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported DOCX archive: {exc}") from exc


def _extract_a_paragraphs_streaming(raw: bytes) -> list[str]:
    """Streaming single-pass O(N) text extractor for DrawingML <a:p> elements with O(1) memory (B1/H6/M12)."""
    lines: list[str] = []
    p_depth = 0
    cur_parts: list[str] = []
    for event, tag, _attrs, text in _iter_xml_events(raw, "PPTX", text_tags=frozenset({"t"})):
        if event == "start":
            if tag == "p":
                if p_depth == 0:
                    cur_parts.clear()
                elif cur_parts and cur_parts[-1] != " ":
                    cur_parts.append(" ")
                p_depth += 1
            elif tag in ("br", "tab") and p_depth > 0:
                cur_parts.append(" ")
        else:
            if tag == "t" and p_depth > 0 and text:
                cur_parts.append(text)
            elif tag == "p":
                p_depth = max(0, p_depth - 1)
                if p_depth == 0:
                    txt = "".join(cur_parts).strip()
                    if txt:
                        lines.append(txt)
                    cur_parts.clear()
    return lines


def _presentation_slide_order(zf: zipfile.ZipFile, names: set[str], budget: list[int]) -> list[str]:
    """Resolve slides in true presentation.xml order via p:sldIdLst (L21), falling back to filename order."""
    ordered: list[str] = []
    if "ppt/presentation.xml" in names and "ppt/_rels/presentation.xml.rels" in names:
        rels_raw = _read_zip_member_bounded(zf, "ppt/_rels/presentation.xml.rels", budget, "PPTX")
        rid_to_target: dict[str, str] = {}
        for event, tag, attrs, _txt in _iter_xml_events(rels_raw, "PPTX", text_tags=frozenset()):
            if event == "start" and tag == "Relationship":
                rid = attrs.get("Id", "")
                tgt = attrs.get("Target", "")
                if rid and tgt and not tgt.startswith(("http:", "https:")):
                    resolved = (
                        posixpath.normpath(tgt.lstrip("/"))
                        if tgt.startswith("/")
                        else posixpath.normpath(posixpath.join("ppt", tgt)).lstrip("/")
                    )
                    if resolved in names and not resolved.startswith(".."):
                        rid_to_target[rid] = resolved
        pres_raw = _read_zip_member_bounded(zf, "ppt/presentation.xml", budget, "PPTX")
        for event, tag, attrs, _txt in _iter_xml_events(pres_raw, "PPTX", text_tags=frozenset()):
            if event == "start" and tag == "sldId":
                rid = next((v for k, v in attrs.items() if k.endswith(":id")), "")
                tgt = rid_to_target.get(rid)
                if tgt and tgt not in ordered:
                    ordered.append(tgt)
    if ordered:
        return ordered
    return sorted(
        (n for n in names if re.match(r"^ppt/slides/slide\d+\.xml$", n)),
        key=lambda n: int(re.search(r"slide(\d+)\.xml$", n).group(1)),  # type: ignore[union-attr]
    )


def _slide_notes_target(zf: zipfile.ZipFile, names: set[str], sfile: str, budget: list[int]) -> str | None:
    """Resolve the true notesSlide XML path via slide relationships instead of guessing index numbers (M13)."""
    stem = Path(sfile).name
    rels_path = f"ppt/slides/_rels/{stem}.rels"
    if rels_path not in names:
        return None
    rels_raw = _read_zip_member_bounded(zf, rels_path, budget, "PPTX")
    for event, tag, attrs, _txt in _iter_xml_events(rels_raw, "PPTX", text_tags=frozenset()):
        if event == "start" and tag == "Relationship":
            rtype = attrs.get("Type", "")
            tgt = attrs.get("Target", "")
            if rtype.endswith("/notesSlide") and tgt and not tgt.startswith(("http:", "https:")):
                resolved = (
                    posixpath.normpath(tgt.lstrip("/"))
                    if tgt.startswith("/")
                    else posixpath.normpath(posixpath.join("ppt/slides", tgt)).lstrip("/")
                )
                if resolved in names and not resolved.startswith(".."):
                    return resolved
    return None


def _parse_pptx(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    zf = _open_ooxml_zip(data, "PPTX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            slide_files = _presentation_slide_order(zf, names, budget)
            if not slide_files:
                raise ValueError("PPTX archive has no slides")
            truncated = len(slide_files) > 100
            chunks: list[dict[str, Any]] = []
            for idx, sfile in enumerate(slide_files[:100], start=1):
                raw = _read_zip_member_bounded(zf, sfile, budget, "PPTX")
                lines = _extract_a_paragraphs_streaming(raw)
                note_file = _slide_notes_target(zf, names, sfile, budget)
                if note_file:
                    nraw = _read_zip_member_bounded(zf, note_file, budget, "PPTX")
                    note_clean = [ln for ln in _extract_a_paragraphs_streaming(nraw) if not ln.isdigit()]
                    if note_clean:
                        lines.append("Notes: " + " ".join(note_clean))
                heading = f"Slide {idx}" + (f": {lines[0][:80]}" if lines else "")
                if lines:
                    for ch in _pack_chunks("\n".join(lines), page=idx, heading=heading):
                        if len(chunks) >= MAX_CHUNKS:
                            truncated = True
                            break
                        chunks.append(ch)
                if len(chunks) >= MAX_CHUNKS:
                    break
            return len(slide_files), {"slides": len(slide_files), "truncated": truncated}, chunks
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported PPTX archive: {exc}") from exc


def _parse_xlsx(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    """Streaming XLSX parser: stops early after indexing MAX_SHEET_ROWS per sheet so 10,000x20 / 5,000x40
    workbooks parse cleanly in O(depth) RAM while blocking XML bombs (H4/M12/MEDIUM-2/MEDIUM-3)."""
    zf = _open_ooxml_zip(data, "XLSX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            shared_strings: list[str] = []
            truncated = False
            if "xl/sharedStrings.xml" in names:
                ss_raw = _read_zip_member_bounded(zf, "xl/sharedStrings.xml", budget, "XLSX")
                in_si = False
                si_parts: list[str] = []
                # Generous element cap for rich-text sharedStrings (<si><r><rPr><b/></rPr><t>...</t></r></si>)
                # since raw expat allocates zero DOM nodes and stops cleanly at MAX_SHARED_STRINGS entries!
                for event, tag, _attrs, text in _iter_xml_events(
                    ss_raw, "XLSX", max_elements=2_000_000, text_tags=frozenset({"t"})
                ):
                    if event == "start" and tag == "si":
                        in_si = True
                        si_parts.clear()
                    elif event == "end":
                        if tag == "t" and in_si and text:
                            si_parts.append(text)
                        elif tag == "si" and in_si:
                            in_si = False
                            s_val = "".join(si_parts)
                            if len(s_val) > MAX_CELL_CHARS:
                                s_val = s_val[:MAX_CELL_CHARS]
                                truncated = True
                            shared_strings.append(s_val)
                            si_parts.clear()
                            if len(shared_strings) >= MAX_SHARED_STRINGS:
                                truncated = True
                                break

            # Discover sheet names in workbook order.
            sheet_meta: list[tuple[str, str]] = []
            if "xl/workbook.xml" in names and "xl/_rels/workbook.xml.rels" in names:
                rels_raw = _read_zip_member_bounded(zf, "xl/_rels/workbook.xml.rels", budget, "XLSX")
                rid_to_target: dict[str, str] = {}
                for event, tag, attrs, _txt in _iter_xml_events(rels_raw, "XLSX", text_tags=frozenset()):
                    if event == "start" and tag == "Relationship":
                        rid = attrs.get("Id", "")
                        tgt = attrs.get("Target", "").lstrip("/")
                        if rid and tgt:
                            rid_to_target[rid] = tgt if tgt.startswith("xl/") else f"xl/{tgt}"
                wb_raw = _read_zip_member_bounded(zf, "xl/workbook.xml", budget, "XLSX")
                for event, tag, attrs, _txt in _iter_xml_events(wb_raw, "XLSX", text_tags=frozenset()):
                    if event == "start" and tag == "sheet":
                        sname = attrs.get("name", "Sheet")
                        rid = next((v for k, v in attrs.items() if k.endswith(":id")), "")
                        tgt = rid_to_target.get(rid, "")
                        if tgt in names:
                            sheet_meta.append((sname, tgt))
            if not sheet_meta:
                for nm in sorted(n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")):
                    sheet_meta.append((Path(nm).stem, nm))
            if not sheet_meta:
                raise ValueError("XLSX workbook has no worksheets")

            chunks: list[dict[str, Any]] = []
            sheet_names: list[str] = []
            total_rows = 0
            truncated = truncated or len(sheet_meta) > 25
            for s_idx, (sname, path) in enumerate(sheet_meta[:25], start=1):
                sheet_names.append(sname)
                ws_raw = _read_zip_member_bounded(zf, path, budget, "XLSX")
                lines: list[str] = []
                row_count = 0
                sheet_chars = 0
                in_row = False
                in_cell = False
                cell_type = ""
                cell_val = ""
                cell_formula = ""
                is_parts: list[str] = []
                in_is = False
                row_vals: list[str] = []

                for event, tag, attrs, text in _iter_xml_events(
                    ws_raw, "XLSX", text_tags=frozenset({"t", "v", "f"})
                ):
                    if event == "start":
                        if tag == "row":
                            if row_count >= MAX_SHEET_ROWS:
                                # MEDIUM-2: Stop parsing worksheet immediately after indexing MAX_SHEET_ROWS!
                                truncated = True
                                break
                            row_count += 1
                            in_row = True
                            row_vals.clear()
                        elif tag == "c" and in_row:
                            in_cell = True
                            cell_type = attrs.get("t", "")
                            cell_val = ""
                            cell_formula = ""
                            is_parts.clear()
                            in_is = False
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
                                    # B2: Never emit an out-of-range sharedStrings index (e.g. "108002") as a bogus number!
                                    cell_val = ""
                                    truncated = True
                            else:
                                cell_val = text
                        elif tag == "f" and in_cell and text:
                            cell_formula = f"={text}"
                        elif tag == "c" and in_cell:
                            in_cell = False
                            cell_txt = (cell_val or cell_formula).strip()
                            if len(cell_txt) > MAX_CELL_CHARS:
                                cell_txt = cell_txt[:MAX_CELL_CHARS]
                                truncated = True
                            if len(row_vals) < 25:
                                row_vals.append(cell_txt)
                        elif tag == "row" and in_row:
                            if len(row_vals) > 24:
                                truncated = True
                            if any(row_vals):
                                lines.append(" | ".join(row_vals[:24]))
                                sheet_chars += len(lines[-1])
                                if sheet_chars > MAX_SHEET_TEXT:
                                    truncated = True
                                    break
                            row_vals.clear()
                            in_row = False
                total_rows += row_count
                if lines:
                    body = "\n".join(lines)
                    for ch in _pack_chunks(body, page=s_idx, heading=f"Sheet: {sname}"):
                        if len(chunks) >= MAX_CHUNKS:
                            truncated = True
                            break
                        chunks.append(ch)
                if len(chunks) >= MAX_CHUNKS:
                    break

            return len(sheet_names), {"sheets": sheet_names, "rows": total_rows, "truncated": truncated}, chunks
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported XLSX archive: {exc}") from exc


def _parse_csv(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    if b"\x00" in data:
        raise ValueError("CSV file contains binary null bytes")
    text = data.decode("utf-8", errors="replace")
    try:
        rows = list(csv.reader(io.StringIO(text)))
    except csv.Error as exc:
        raise ValueError(f"invalid CSV file: {exc}") from exc
    headers = rows[0][:24] if rows else []
    lines = [" | ".join(c.strip() for c in r[:24]) for r in rows[:300] if any(c.strip() for c in r)]
    all_chunks = _pack_chunks("\n".join(lines), page=1, heading="CSV Table")
    truncated = len(rows) > 300 or any(len(r) > 24 for r in rows[:300]) or len(all_chunks) > MAX_CHUNKS
    chunks = all_chunks[:MAX_CHUNKS]
    return 1, {"columns": headers, "rows": len(rows), "truncated": truncated}, chunks


def _check_json_depth(value: Any) -> None:
    """Reject deep nesting ourselves: the interpreter's recursion limit differs by Python version, and indenting
    deeply nested JSON turns a few kilobytes into hundreds of megabytes."""
    level = [value]
    for _ in range(MAX_JSON_DEPTH):
        level = [
            child
            for node in level
            if isinstance(node, (dict, list))
            for child in (node.values() if isinstance(node, dict) else node)
            if isinstance(child, (dict, list))
        ]
        if not level:
            return
    raise ValueError(f"nested more than {MAX_JSON_DEPTH} levels deep")


def _parse_text(data: bytes, kind: str) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    if b"\x00" in data:
        raise ValueError("text file contains binary null bytes")
    text = data.decode("utf-8", errors="replace")
    if kind == "json":
        try:
            parsed = json.loads(text)
            _check_json_depth(parsed)
            text = json.dumps(parsed, indent=2)
        except (json.JSONDecodeError, RecursionError, ValueError) as exc:
            raise ValueError(f"invalid JSON file: {exc}") from exc
    all_chunks = _pack_chunks(text, page=1, heading=kind.upper())
    chunks = all_chunks[:MAX_CHUNKS]
    return 1, {"chars": len(text), "truncated": len(all_chunks) > MAX_CHUNKS}, chunks


_PARSE_UPLOAD_SEM = threading.Semaphore(2)


def parse_upload(filename: str, data: bytes) -> ParsedUpload:
    if not data:
        raise ValueError("uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    clean = sanitize_filename(filename)
    ext = Path(clean).suffix.lower()
    kind = ALLOWED_EXTENSIONS.get(ext)
    if not kind:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValueError(f"unsupported file type '{ext or 'none'}'; allowed: {allowed}")
    # Bound concurrent heavy upload parses so simultaneous requests cannot stack RSS past the 512 Mi pod limit.
    with _PARSE_UPLOAD_SEM:
        if kind == "pdf":
            pages, meta, chunks = _parse_pdf(data)
        elif kind == "xlsx":
            pages, meta, chunks = _parse_xlsx(data)
        elif kind == "docx":
            pages, meta, chunks = _parse_docx(data)
        elif kind == "pptx":
            pages, meta, chunks = _parse_pptx(data)
        elif kind == "csv":
            pages, meta, chunks = _parse_csv(data)
        else:
            pages, meta, chunks = _parse_text(data, kind)
    # Pass2-H3: Hash raw upload bytes so document diffs never misclassify truncated/binary-differing files as identical!
    meta["raw_sha256"] = "sha256:" + hashlib.sha256(data).hexdigest()
    indexed = [{**ch, "ord": idx} for idx, ch in enumerate(chunks[:MAX_CHUNKS])]
    return ParsedUpload(name=clean, kind=kind, page_count=pages, meta=meta, chunks=indexed)
