"""Safe parsing and chunking for in-room uploaded files (PDF, Excel .xlsx, CSV, Markdown, TXT, JSON).

Defends against oversized files, mismatched magic bytes, ZIP bombs, path traversal, XML entities (XXE/billion laughs),
encrypted PDFs, malformed CSV/JSON, and excessive PDF page counts before storing raw bytes in ArtifactStore and
indexing chunks in core.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from defusedxml import DefusedXmlException
from defusedxml import ElementTree as DefusedET

MAX_UPLOAD_BYTES = int(os.environ.get("CONCLAVE_MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))
MAX_XLSX_UNCOMPRESSED = 30 * 1024 * 1024
MAX_XLSX_ENTRIES = 500
MAX_PDF_PAGES = 150
MAX_CHUNKS = 200
MAX_CHUNK_CHARS = 1200

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".pdf": "pdf",
    ".xlsx": "xlsx",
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


def _safe_xml(raw: bytes) -> ET.Element:
    """Parse XML with defusedxml to block DTD/XXE/billion-laughs at any byte offset (M5)."""
    try:
        return DefusedET.fromstring(raw)
    except (DefusedXmlException, ET.ParseError, ValueError) as exc:
        raise ValueError(f"invalid or unsafe XML in XLSX archive: {exc}") from exc


def _parse_xlsx(data: bytes) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    if not data.startswith(b"PK\x03\x04"):
        raise ValueError("file does not have a valid XLSX/ZIP header")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise ValueError("invalid XLSX archive") from exc

    try:
        with zf:
            infos = zf.infolist()
            if len(infos) > MAX_XLSX_ENTRIES:
                raise ValueError("XLSX archive has too many entries")
            total_uncomp = 0
            for info in infos:
                if info.filename.startswith("/") or ".." in Path(info.filename).parts:
                    raise ValueError("XLSX archive contains unsafe paths")
                total_uncomp += info.file_size
                if total_uncomp > MAX_XLSX_UNCOMPRESSED:
                    raise ValueError("XLSX uncompressed content exceeds safety limit")

            names = set(zf.namelist())
            shared_strings: list[str] = []
            if "xl/sharedStrings.xml" in names:
                root = _safe_xml(zf.read("xl/sharedStrings.xml"))
                for si in root.iter():
                    if si.tag.endswith("}si") or si.tag == "si":
                        parts = [t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t"]
                        shared_strings.append("".join(parts))

            # Discover sheet names in workbook order.
            sheet_meta: list[tuple[str, str]] = []
            if "xl/workbook.xml" in names and "xl/_rels/workbook.xml.rels" in names:
                wb = _safe_xml(zf.read("xl/workbook.xml"))
                rels = _safe_xml(zf.read("xl/_rels/workbook.xml.rels"))
                rid_to_target: dict[str, str] = {}
                for rel in rels.iter():
                    if rel.tag.endswith("}Relationship") or rel.tag == "Relationship":
                        rid = rel.attrib.get("Id", "")
                        tgt = rel.attrib.get("Target", "").lstrip("/")
                        if rid and tgt:
                            rid_to_target[rid] = tgt if tgt.startswith("xl/") else f"xl/{tgt}"
                for sh in wb.iter():
                    if sh.tag.endswith("}sheet") or sh.tag == "sheet":
                        sname = sh.attrib.get("name", "Sheet")
                        rid = next((v for k, v in sh.attrib.items() if k.endswith("}id") or k == "id"), "")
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
            truncated = len(sheet_meta) > 25
            for s_idx, (sname, path) in enumerate(sheet_meta[:25], start=1):
                sheet_names.append(sname)
                root = _safe_xml(zf.read(path))
                lines: list[str] = []
                row_count = 0
                for row_el in root.iter():
                    if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                        continue
                    row_count += 1
                    if row_count > 200:
                        truncated = True
                        continue
                    vals: list[str] = []
                    for c_el in row_el:
                        if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                            continue
                        ctype = c_el.attrib.get("t", "")
                        val = ""
                        for child in c_el:
                            if child.tag.endswith("}v") or child.tag == "v":
                                raw_v = child.text or ""
                                if ctype == "s" and raw_v.isdigit() and int(raw_v) < len(shared_strings):
                                    val = shared_strings[int(raw_v)]
                                else:
                                    val = raw_v
                            elif child.tag.endswith("}is") or child.tag == "is":
                                val = "".join(t.text or "" for t in child.iter() if t.tag.endswith("}t") or t.tag == "t")
                            elif (child.tag.endswith("}f") or child.tag == "f") and not val and child.text:
                                val = f"={child.text}"
                        vals.append(val.strip())
                    if len(vals) > 24:
                        truncated = True
                    if any(vals):
                        lines.append(" | ".join(vals[:24]))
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


def _parse_text(data: bytes, kind: str) -> tuple[int, dict[str, Any], list[dict[str, Any]]]:
    if b"\x00" in data:
        raise ValueError("text file contains binary null bytes")
    text = data.decode("utf-8", errors="replace")
    if kind == "json":
        try:
            parsed = json.loads(text)
            text = json.dumps(parsed, indent=2)
        except (json.JSONDecodeError, RecursionError, ValueError) as exc:
            raise ValueError(f"invalid JSON file: {exc}") from exc
    all_chunks = _pack_chunks(text, page=1, heading=kind.upper())
    chunks = all_chunks[:MAX_CHUNKS]
    return 1, {"chars": len(text), "truncated": len(all_chunks) > MAX_CHUNKS}, chunks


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
    if kind == "pdf":
        pages, meta, chunks = _parse_pdf(data)
    elif kind == "xlsx":
        pages, meta, chunks = _parse_xlsx(data)
    elif kind == "csv":
        pages, meta, chunks = _parse_csv(data)
    else:
        pages, meta, chunks = _parse_text(data, kind)
    # Pass2-H3: Hash raw upload bytes so document diffs never misclassify truncated/binary-differing files as identical!
    meta["raw_sha256"] = "sha256:" + hashlib.sha256(data).hexdigest()
    indexed = [{**ch, "ord": idx} for idx, ch in enumerate(chunks[:MAX_CHUNKS])]
    return ParsedUpload(name=clean, kind=kind, page_count=pages, meta=meta, chunks=indexed)
