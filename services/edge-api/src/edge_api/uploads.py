"""Safe streaming parsing and chunking for uploaded files (PDF, Excel .xlsx, Word .docx, PowerPoint .pptx, CSV, Markdown, TXT, JSON).

Supports large deal-room files (up to 100 MB, 2,000 PDF pages, 50,000 spreadsheet rows per sheet) with bounded memory:
XML members inside OOXML archives stream directly from zipfile streams in 4 KB chunks into raw `xml.parsers.expat`
(`namespace_separator=None`, zero DOM allocation). Retains every existing defense against spoofed magic bytes, ZIP
bombs, path traversal, XXE/DTD/entities, deeply nested or unique-name/namespace/attribute-bomb XML, encrypted PDFs,
deeply nested JSON, and oversized CSV fields. Nothing is cut off silently: any truncation is recorded in `meta` and a
plain-English `notice`.
"""

from __future__ import annotations

import codecs
import csv
import hashlib
import io
import itertools
import json
import math
import os
import posixpath
import re
import threading
import time
import unicodedata
import zipfile
import zlib
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import quote
from xml.parsers import expat

from . import pdf_tables, scanned_pages

MAX_UPLOAD_BYTES = int(os.environ.get("CONCLAVE_MAX_UPLOAD_BYTES", str(100 * 1024 * 1024)))
MAX_ZIP_UPLOAD_BYTES = int(os.environ.get("CONCLAVE_MAX_ZIP_UPLOAD_BYTES", str(250 * 1024 * 1024)))
MAX_ZIP_ENTRIES = 500
MAX_ZIP_TOTAL_UNCOMPRESSED = 500 * 1024 * 1024
INLINE_PARSE_BYTES = int(os.environ.get("CONCLAVE_INLINE_PARSE_BYTES", str(1 * 1024 * 1024)))

MAX_OOXML_UNCOMPRESSED = 250 * 1024 * 1024
MAX_OOXML_ENTRIES = 2_000
MAX_XML_ELEMENTS = 10_000_000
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

MAX_SHARED_STRINGS = 500_000
MAX_SHEET_ROWS = 50_000
MAX_SHEET_COLS = 64
MAX_SHEETS = 50
MAX_CELL_CHARS = 4_000
MAX_SHEET_TEXT = 50_000_000
SHEET_ROWS_PER_CHUNK = 40
MAX_CSV_ROWS = 50_000
MAX_CSV_COLS = 64
CSV_SAMPLE_CHARS = 65_536  # read to tell what separates the fields
MAX_DOCX_PARAGRAPHS = 50_000
MAX_PPTX_SLIDES = 500
MAX_PDF_PAGES = 2_000
PDF_TABLE_SECONDS = 20.0  # for one file: lining up tables with blank cells, then the rest keep their plain text
SCAN_TEXT_CHARS = 400  # a page with less text than this may be a scan with a stamp, an envelope ID or a page number on it
MAX_TEXT_CHARS = 20_000_000
MAX_PRETTY_JSON_BYTES = 4 * 1024 * 1024  # a larger JSON file is read as it is written: parsing takes many times its size

MAX_INLINE_SECTIONS = 2_000
MAX_SECTIONS = 60_000
MAX_CHUNKS = MAX_SECTIONS  # kept for backwards compatibility
MAX_CHUNK_CHARS = 2_000
MAX_SECTION_CHARS = 7_500  # core caps each section at 8,000 chars

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".pdf": "pdf",
    ".xlsx": "xlsx",
    ".docx": "docx",
    ".pptx": "pptx",
    ".potx": "pptx",
    ".csv": "csv",
    ".md": "markdown",
    ".txt": "text",
    ".json": "json",
}

MAX_NAME_CHARS, MAX_NAME_BYTES = 160, 200  # a file system allows 255 bytes, and an id goes in front
_CELL_COL_RE = re.compile(r"^([A-Za-z]+)")
_MSIP_PROP_RE = re.compile(r"^MSIP_Label_([0-9a-fA-F-]+)_(Enabled|Name)$", re.IGNORECASE)
MAX_PDF_XMP_BYTES = 1_048_576
UNREADABLE_MIP_SENTINEL = "__conclave_unreadable_sensitivity_label__"
_EMPTY_ATTRS: dict[str, str] = {}
_ASCII = bytes(range(128))
_UTF16_MARKS = (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)

BatchCallback = Callable[[int, list[dict[str, Any]], int, list[dict[str, Any]]], None]


@dataclass
class ParsedUpload:
    name: str
    kind: str
    page_count: int | None
    meta: dict[str, Any]
    chunks: list[dict[str, Any]]
    notice: str = ""


@dataclass
class ExtractSummary:
    name: str
    kind: str
    page_count: int | None
    meta: dict[str, Any]
    notice: str
    sections: int
    pages_read: int


def sanitize_filename(name: str, fallback: str = "upload") -> str:
    """``name`` as a file name: letters and digits of any script, spaces and ``._-()&,'+``. Never a path, a control
    character or a leading dot. A name that is too long keeps its extension."""
    text = "".join(
        c if c.isalnum() or c in " ._-()&,'+" or unicodedata.category(c) in ("Mn", "Mc") else "\0"
        for c in unicodedata.normalize("NFC", Path(name or fallback).name)
    )
    text = re.sub("\0+", "_", text).strip(" .")
    stem, dot, ext = text.rpartition(".")
    tail = f".{ext}" if dot and len(ext) <= 10 else ""
    body = (stem if tail else text)[: MAX_NAME_CHARS - len(tail)]
    while len(f"{body}{tail}".encode()) > MAX_NAME_BYTES:
        body = body[:-1]
    return (body.rstrip(" .") or fallback) + tail


def distinct_names(paths: list[str]) -> list[str]:
    """The file name of each path. Files that share a name also get their folder: "Credit Agreement (Folder A).pdf"."""
    split = [Path(p) for p in paths]
    same: dict[str, list[int]] = {}
    for i, p in enumerate(split):
        same.setdefault(p.name.lower(), []).append(i)
    out = [p.name for p in split]
    for group in (g for g in same.values() if len(g) > 1):
        for depth in range(1, max(len(split[i].parts) for i in group) + 1):
            folders = [" - ".join(split[i].parts[:-1][-depth:]) for i in group]
            if len({f.lower() for f in folders}) == len(group):
                break
        for i, folder in zip(group, folders, strict=True):
            out[i] = f"{split[i].stem} ({folder}){split[i].suffix}" if folder else split[i].name
    return out


def content_disposition(kind: str, name: str) -> str:
    """A ``Content-Disposition`` header for ``name`` in any script (a header itself can only carry plain letters)."""
    plain = "".join(c if c.isascii() and c.isprintable() and c not in '"\\' else "_" for c in name)
    extended = "" if plain == name else f"; filename*=UTF-8''{quote(name, safe='')}"
    return f'{kind}; filename="{plain}"{extended}'


def check_upload_head(filename: str, head: bytes, size_bytes: int) -> tuple[str, str]:
    """Fast O(1) validation on filename extension, size, and leading magic bytes."""
    if size_bytes <= 0:
        raise ValueError("uploaded file is empty")
    if size_bytes > MAX_UPLOAD_BYTES:
        raise ValueError(f"file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    clean = sanitize_filename(filename)
    ext = Path(clean).suffix.lower()
    kind = ALLOWED_EXTENSIONS.get(ext)
    if not kind:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValueError(f"unsupported file type '{ext or '(none)'}'; allowed: {allowed}")
    if kind == "pdf" and not head.startswith(b"%PDF-"):
        raise ValueError("file does not have a valid PDF header")
    if kind in ("docx", "xlsx", "pptx") and not head.startswith(b"PK\x03\x04"):
        raise ValueError(f"file does not have a valid {kind.upper()}/ZIP header")
    if kind in ("csv", "markdown", "text", "json") and b"\x00" in head and not head.startswith(_UTF16_MARKS):
        raise ValueError(f"{kind.upper()} file contains binary null bytes")
    return clean, kind


def _combine_msip_pairs(
    enabled_map: dict[str, bool], name_map: dict[str, str], extras: list[str]
) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for guid in sorted(set(enabled_map) | set(name_map)):
        if enabled_map.get(guid) is False:
            continue
        nm = (name_map.get(guid) or "").strip()
        entry = f"{guid}|{nm}" if nm else guid
        key = entry.casefold()
        if key not in seen:
            seen.add(key)
            out.append(entry)
    for raw in extras:
        cleaned = raw.strip()
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            out.append(cleaned)
    return out[:50]


def _find_ooxml_label_info_member(
    zf: zipfile.ZipFile, budget: list[int], label: str, names: set[str]
) -> str | None:
    """Resolve the modern Purview ``docMetadata/LabelInfo.xml`` part via OPC ``_rels/.rels`` (P2-H8)."""
    if "_rels/.rels" in names:
        for event, tag, attrs, _text in _iter_zip_xml(
            zf, "_rels/.rels", budget, label, max_elements=10_000
        ):
            if event != "start" or tag.lower() != "relationship":
                continue
            rel_type = (attrs.get("Type") or attrs.get("type") or "").strip().lower()
            target = (attrs.get("Target") or attrs.get("target") or "").strip()
            if not target:
                continue
            norm_target = posixpath.normpath(target.lstrip("/"))
            if "classificationlabels" in rel_type or norm_target.lower() == "docmetadata/labelinfo.xml":
                if norm_target in names:
                    return norm_target
                for cand in names:
                    if cand.lower() == norm_target.lower():
                        return cand
    for cand in names:
        if cand.lower() == "docmetadata/labelinfo.xml":
            return cand
    return None


def _extract_ooxml_sensitivity_labels(zf: zipfile.ZipFile, budget: list[int], label: str) -> list[str]:
    """Extract Microsoft Purview / MIP sensitivity labels from OOXML (P2-H8).

    Modern co-authored Office documents store authoritative labels in ``docMetadata/LabelInfo.xml``
    (resolved via OPC ``_rels/.rels``), including ``removed="1"`` tombstones that take precedence over
    legacy ``docProps/custom.xml`` properties. Malformed classification parts fail closed.
    """
    names = set(zf.namelist())
    has_label_info = False
    li_enabled: dict[str, bool] = {}
    li_names: dict[str, str] = {}
    li_removed: set[str] = set()

    try:
        label_info_member = _find_ooxml_label_info_member(zf, budget, label, names)
        if label_info_member:
            has_label_info = True
            for event, tag, attrs, _text in _iter_zip_xml(
                zf, label_info_member, budget, label, max_elements=50_000
            ):
                if event != "start" or tag.lower() != "label":
                    continue
                low_attrs = {k.rsplit(":", 1)[-1].lower(): (v or "").strip() for k, v in attrs.items()}
                guid = low_attrs.get("id", "").strip("{}").lower()
                if not guid:
                    continue
                removed = low_attrs.get("removed", "").lower() in ("1", "true", "yes")
                enabled_raw = low_attrs.get("enabled", "")
                enabled = (enabled_raw.lower() in ("1", "true", "yes")) if enabled_raw else True
                if removed or not enabled:
                    li_removed.add(guid)
                    li_enabled[guid] = False
                else:
                    li_enabled[guid] = True
                    nm = low_attrs.get("name", "")
                    if nm:
                        li_names[guid] = nm
    except Exception:  # noqa: BLE001
        return [UNREADABLE_MIP_SENTINEL]

    custom_enabled: dict[str, bool] = {}
    custom_names: dict[str, str] = {}
    custom_extras: list[str] = []
    if "docProps/custom.xml" in names:
        try:
            cur_prop: str | None = None
            cur_val_parts: list[str] = []
            for event, tag, attrs, text in _iter_zip_xml(
                zf,
                "docProps/custom.xml",
                budget,
                label,
                max_elements=100_000,
                text_tags=frozenset({"lpwstr", "bstr", "bool"}),
            ):
                if event == "start" and tag == "property":
                    cur_prop = (attrs.get("name") or "").strip()
                    cur_val_parts.clear()
                elif event == "end":
                    if cur_prop is not None and tag in ("lpwstr", "bstr", "bool") and text:
                        cur_val_parts.append(text)
                    elif tag == "property" and cur_prop is not None:
                        val = "".join(cur_val_parts).strip()
                        m = _MSIP_PROP_RE.match(cur_prop)
                        if m:
                            guid = m.group(1).strip("{}").lower()
                            field = m.group(2).lower()
                            if field == "enabled":
                                custom_enabled[guid] = val.lower() in ("true", "1", "yes")
                            elif field == "name" and val:
                                custom_names[guid] = val
                        elif cur_prop.casefold() == "sensitivity" and val:
                            custom_extras.append(val)
                        cur_prop = None
                        cur_val_parts.clear()
        except Exception:  # noqa: BLE001
            return [UNREADABLE_MIP_SENTINEL]

    if has_label_info:
        merged_enabled: dict[str, bool] = {}
        merged_names: dict[str, str] = {}
        for guid, is_en in li_enabled.items():
            if not is_en or guid in li_removed:
                continue
            merged_enabled[guid] = True
            nm = li_names.get(guid) or custom_names.get(guid) or ""
            if nm:
                merged_names[guid] = nm
        # P2-N14: Also keep any active custom.xml label not explicitly removed/disabled in LabelInfo.xml.
        for guid, is_en in custom_enabled.items():
            if not is_en or guid in li_removed or li_enabled.get(guid) is False:
                continue
            merged_enabled[guid] = True
            nm = merged_names.get(guid) or custom_names.get(guid) or ""
            if nm:
                merged_names[guid] = nm
        return _combine_msip_pairs(merged_enabled, merged_names, custom_extras)
    return _combine_msip_pairs(custom_enabled, custom_names, custom_extras)


def _decode_xmp_to_utf8(raw_xmp: bytes) -> bytes | None:
    """Decode UTF-16/UTF-32 XMP streams (BOM or BOM-less) to UTF-8 bytes; return None if NULs remain (R3-7)."""
    if raw_xmp.startswith(b"\xff\xfe\x00\x00"):
        out = raw_xmp.decode("utf-32-le", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\x00\x00\xfe\xff"):
        out = raw_xmp.decode("utf-32-be", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\xff\xfe"):
        out = raw_xmp.decode("utf-16-le", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\xfe\xff"):
        out = raw_xmp.decode("utf-16-be", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif b"\x00" in raw_xmp:
        # BOM-less UTF-32/UTF-16: require exact code-unit alignment (4-byte for UTF-32, 2-byte for UTF-16)
        # so leading whitespace in UTF-16LE never loses a tie to an odd-offset UTF-16BE pattern (R3-7, R4-N6).
        def _find_aligned(pat: bytes, width: int) -> int:
            pos = raw_xmp.find(pat)
            while pos != -1:
                if pos % width == 0:
                    return pos
                pos = raw_xmp.find(pat, pos + 1)
            return -1

        best_enc: str | None = None
        min_lt_pos = len(raw_xmp)
        for pat, width, enc in (
            (b"<\x00\x00\x00", 4, "utf-32-le"),
            (b"\x00\x00\x00<", 4, "utf-32-be"),
            (b"<\x00", 2, "utf-16-le"),
            (b"\x00<", 2, "utf-16-be"),
        ):
            idx = _find_aligned(pat, width)
            if idx == -1:
                continue
            lt_pos = idx + pat.index(b"<")
            if lt_pos < min_lt_pos:
                min_lt_pos = lt_pos
                best_enc = enc
        if not best_enc:
            return None
        out = raw_xmp.decode(best_enc, errors="strict").lstrip("\ufeff").encode("utf-8")
    else:
        out = raw_xmp
    if b"\x00" in out:
        return None
    return out


def _parse_xmp_msip_linear(
    raw_xmp: bytes, enabled_map: dict[str, bool], name_map: dict[str, str], extras: list[str]
) -> bool:
    """Strictly linear-time expat XML parse of PDF XMP metadata (zero backtracking regexes, P2-M2/P2-M9/P2-N14/R3-7/R4-N6).

    Returns False if the XMP stream exceeds MAX_PDF_XMP_BYTES or is malformed so callers fail closed.
    """
    if len(raw_xmp) > MAX_PDF_XMP_BYTES:
        return False
    try:
        norm_xmp = _decode_xmp_to_utf8(raw_xmp)
    except UnicodeDecodeError:
        return False
    if norm_xmp is None:
        return False
    if not norm_xmp.strip():
        return True
    # Allow an empty XMP <?xpacket ...?> wrapper with zero payload without false-failing closed.
    if not re.sub(rb"<\?xpacket\b[^?]*\?>", b"", norm_xmp).strip():
        return True
    # Trim optional XMP <?xpacket ...?> padding wrapper outside root XML element cleanly.
    start_idx = norm_xmp.find(b"<x:xmpmeta")
    if start_idx == -1:
        start_idx = norm_xmp.find(b"<rdf:RDF")
    if start_idx == -1:
        # R4-N6: Fail closed when non-empty decoded XMP has no recognizable XML root element!
        return False
    end_tag = b"</x:xmpmeta>" if norm_xmp[start_idx : start_idx + 10] == b"<x:xmpmeta" else b"</rdf:RDF>"
    end_idx = norm_xmp.find(end_tag, start_idx)
    xml_bytes = norm_xmp[start_idx : end_idx + len(end_tag)] if end_idx != -1 else norm_xmp[start_idx:]

    parser = expat.ParserCreate(namespace_separator=None)
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    elements = 0
    cur_tag_match: tuple[str, str] | None = None
    cur_is_sens = False
    cur_text: list[str] = []

    def _forbid_dtd(*_a: Any) -> None:
        raise ValueError("DTD forbidden in PDF XMP")

    def _record_pair(prop_name: str, val: str) -> None:
        m = _MSIP_PROP_RE.match(prop_name)
        if m:
            guid = m.group(1).strip("{}").lower()
            field = m.group(2).lower()
            if field == "enabled":
                enabled_map[guid] = val.lower() in ("true", "1", "yes")
            elif field == "name" and val:
                name_map[guid] = val
        elif prop_name.casefold() == "sensitivity" and val:
            extras.append(val)

    def _start(name: str, attrs: dict[str, str]) -> None:
        nonlocal elements, cur_tag_match, cur_is_sens
        elements += 1
        if elements > 50_000:
            raise ValueError("XMP element limit exceeded")
        for ak, av in attrs.items():
            local_ak = ak.rsplit(":", 1)[-1].strip()
            _record_pair(local_ak, (av or "").strip())
        local = name.rsplit(":", 1)[-1].strip()
        m = _MSIP_PROP_RE.match(local)
        cur_text.clear()
        if m:
            cur_tag_match = (m.group(1).strip("{}").lower(), m.group(2).lower())
            cur_is_sens = False
        elif local.casefold() == "sensitivity":
            cur_tag_match = None
            cur_is_sens = True
        else:
            cur_tag_match = None
            cur_is_sens = False

    def _char(data: str) -> None:
        if (cur_tag_match is not None or cur_is_sens) and sum(len(p) for p in cur_text) < 512:
            cur_text.append(data)

    def _end(_name: str) -> None:
        nonlocal cur_tag_match, cur_is_sens
        val = "".join(cur_text).strip()
        if cur_tag_match is not None:
            guid, field = cur_tag_match
            if field == "enabled":
                enabled_map[guid] = val.lower() in ("true", "1", "yes")
            elif field == "name" and val:
                name_map[guid] = val
        elif cur_is_sens and val:
            extras.append(val)
        cur_tag_match = None
        cur_is_sens = False
        cur_text.clear()

    parser.StartDoctypeDeclHandler = _forbid_dtd
    parser.EntityDeclHandler = _forbid_dtd
    parser.StartElementHandler = _start
    parser.CharacterDataHandler = _char
    parser.EndElementHandler = _end
    try:
        parser.Parse(xml_bytes, True)
    except Exception:  # noqa: BLE001
        return False
    return True


def _extract_pdf_sensitivity_labels(reader: Any) -> list[str]:
    """Extract Microsoft Purview / MIP sensitivity labels from PDF /Info and XMP metadata (fail-closed, P2-M2/M9)."""
    enabled_map: dict[str, bool] = {}
    name_map: dict[str, str] = {}
    extras: list[str] = []
    try:
        meta = reader.metadata or {}
        for raw_k, raw_v in meta.items():
            k = str(raw_k or "").lstrip("/").strip()
            v = str(raw_v or "").strip()
            m = _MSIP_PROP_RE.match(k)
            if m:
                guid = m.group(1).strip("{}").lower()
                field = m.group(2).lower()
                if field == "enabled":
                    enabled_map[guid] = v.lower() in ("true", "1", "yes")
                elif field == "name" and v:
                    name_map[guid] = v
            elif k.casefold() == "sensitivity" and v:
                extras.append(v)
    except Exception:  # noqa: BLE001
        return [UNREADABLE_MIP_SENTINEL]
    try:
        root = reader.trailer.get("/Root")
        if root is not None:
            root_obj = root.get_object() if hasattr(root, "get_object") else root
            xmp_ref = root_obj.get("/Metadata") if hasattr(root_obj, "get") else None
            if xmp_ref is not None:
                xmp_obj = xmp_ref.get_object() if hasattr(xmp_ref, "get_object") else xmp_ref
                raw_xmp = xmp_obj.get_data() if hasattr(xmp_obj, "get_data") else b""
                if (
                    isinstance(raw_xmp, (bytes, bytearray))
                    and raw_xmp
                    and not _parse_xmp_msip_linear(bytes(raw_xmp), enabled_map, name_map, extras)
                ):
                    return [UNREADABLE_MIP_SENTINEL]
    except Exception:  # noqa: BLE001
        return [UNREADABLE_MIP_SENTINEL]
    return _combine_msip_pairs(enabled_map, name_map, extras)


def extract_sensitivity_labels(path: Path, kind: str) -> list[str]:
    """Fast metadata-only extraction of MIP/Purview sensitivity labels for deferred/large uploads (fail-closed)."""
    if kind in ("docx", "xlsx", "pptx"):
        try:
            zf = _open_ooxml_zip(path, kind.upper())
            budget = [min(MAX_OOXML_UNCOMPRESSED, 8 * 1024 * 1024)]
            with zf:
                return _extract_ooxml_sensitivity_labels(zf, budget, kind.upper())
        except Exception:  # noqa: BLE001
            return [UNREADABLE_MIP_SENTINEL]
    if kind == "pdf":
        from pypdf import PdfReader

        try:
            reader = PdfReader(str(path))
            if reader.is_encrypted:
                try:
                    if not bool(reader.decrypt("")):
                        return [UNREADABLE_MIP_SENTINEL]
                except Exception:  # noqa: BLE001
                    return [UNREADABLE_MIP_SENTINEL]
            return _extract_pdf_sensitivity_labels(reader)
        except Exception:  # noqa: BLE001
            return [UNREADABLE_MIP_SENTINEL]
    return []


def validate_ooxml_header(path: Path, kind: str) -> None:
    """Fast ZIP structure check (entry count, path traversal, uncompressed header bound) without parsing XML."""
    zf = _open_ooxml_zip(path, kind.upper())
    zf.close()


def _col_index(cell_ref: str) -> int | None:
    m = _CELL_COL_RE.match(cell_ref)
    if not m:
        return None
    idx = 0
    for ch in m.group(1).upper():
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


class _SectionSink:
    """Collects sections and flushes them in batches while enforcing ``max_sections``."""

    def __init__(
        self,
        *,
        on_batch: BatchCallback | None = None,
        batch_size: int = 50,
        max_sections: int = MAX_SECTIONS,
        leave_scans: bool = False,
        stop_at_scan: bool = False,
    ) -> None:
        self._on_batch = on_batch
        self._batch_size = max(1, batch_size)
        self.max_sections = max_sections
        self.total = 0
        self.pages_read = 0
        self.capped = False
        self._buf: list[dict[str, Any]] = []
        self._buf_start = 0
        self.collected: list[dict[str, Any]] = []
        self.leave_scans = leave_scans
        self.stop_at_scan = stop_at_scan  # True only for inline handoff to background reader
        self.met_scan = False
        self._layouts: list[dict[str, Any]] = []

    def layout(self, page: int, lines: list[list[Any]]) -> None:
        """Where the lines of a scanned page are, sent along with its words."""
        if self._on_batch is not None:
            self._layouts.append({"page": page, "lines": lines})

    def add(self, section: dict[str, Any], *, pages_read: int | None = None) -> bool:
        if pages_read is not None and pages_read > self.pages_read:
            self.pages_read = pages_read
        if self.total >= self.max_sections:
            self.capped = True
            return False
        text = str(section.get("text") or "").replace("\x00", "")
        if not text.strip():
            return True
        item = {
            "page": section.get("page"),
            "heading": str(section.get("heading") or "").replace("\x00", "")[:240],
            "text": text[:MAX_SECTION_CHARS],
        }
        self.total += 1
        if self._on_batch is None:
            self.collected.append(item)
        else:
            self._buf.append(item)
            if len(self._buf) >= self._batch_size:
                self.flush()
        return True

    def heartbeat(self, pages_read: int) -> None:
        self.pages_read = max(self.pages_read, pages_read)
        if self._on_batch is not None:
            self.flush(force_heartbeat=True)

    def flush(self, *, force_heartbeat: bool = False) -> None:
        if self._on_batch is None:
            return
        if self._buf or self._layouts or force_heartbeat:
            batch, layouts, start = self._buf, self._layouts, self._buf_start
            self._buf, self._layouts = [], []
            self._buf_start = start + len(batch)
            self._on_batch(start, batch, self.pages_read, layouts)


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


def _iter_xml_events_stream(
    stream,
    budget: list[int],
    label: str = "OOXML",
    *,
    max_elements: int = MAX_XML_ELEMENTS,
    max_depth: int = MAX_XML_DEPTH,
    text_tags: frozenset[str] = frozenset({"t", "v", "f"}),
):
    """Streaming raw-expat XML event generator fed directly from a file/zip stream in 4 KB chunks.

    Zero DOM allocation, zero namespace expansion, zero full-member RAM buffer, explicit DTD/XXE/entity refusal,
    and strict caps on uncompressed bytes, depth, unique names, attributes, pending token size, and element count.
    """
    parser = expat.ParserCreate(namespace_separator=None)
    depth = 0
    seen = 0
    seen_names: set[str] = set()
    unique_name_bytes = 0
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

    total_fed = 0
    last_idx = 0
    try:
        while True:
            part = stream.read(4096)
            if not part:
                break
            budget[0] -= len(part)
            if budget[0] < 0:
                raise ValueError(f"{label} uncompressed content exceeds safety limit")
            total_fed += len(part)
            parser.Parse(part, False)
            last_idx = max(last_idx, parser.CurrentByteIndex)
            if total_fed - last_idx > MAX_XML_PENDING_BYTES:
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


def _iter_zip_xml(
    zf: zipfile.ZipFile,
    name: str,
    budget: list[int],
    label: str,
    *,
    max_elements: int = MAX_XML_ELEMENTS,
    max_depth: int = MAX_XML_DEPTH,
    text_tags: frozenset[str] = frozenset({"t", "v", "f"}),
):
    with zf.open(name, "r") as fh:
        yield from _iter_xml_events_stream(
            fh, budget, label, max_elements=max_elements, max_depth=max_depth, text_tags=text_tags
        )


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


def _open_ooxml_zip(source: Path | io.BytesIO | bytes | bytearray, label: str) -> zipfile.ZipFile:
    if isinstance(source, (bytes, bytearray)):
        source = io.BytesIO(source)
    if isinstance(source, Path):
        with open(source, "rb") as fh:
            head = fh.read(4)
    else:
        pos = source.tell()
        head = source.read(4)
        source.seek(pos)
    if not head.startswith(b"PK\x03\x04"):
        raise ValueError(f"file does not have a valid {label}/ZIP header")
    try:
        zf = zipfile.ZipFile(source)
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


def _format_page_ranges(pages: list[int], max_ranges: int = 12) -> str:
    """Format 1-based page numbers compactly, e.g. ``page 2`` or ``pages 2-4, 7``."""
    if not pages:
        return ""
    spans: list[tuple[int, int]] = []
    start = prev = pages[0]
    for p in pages[1:]:
        if p == prev + 1:
            prev = p
        else:
            spans.append((start, prev))
            start = prev = p
    spans.append((start, prev))
    shown = spans[:max_ranges]
    parts = [f"{a}-{b}" if b > a else str(a) for a, b in shown]
    label = "page" if len(pages) == 1 else "pages"
    text = f"{label} {', '.join(parts)}"
    if len(spans) > max_ranges:
        shown_count = sum(b - a + 1 for a, b in shown)
        text += f" (and {len(pages) - shown_count:,} more)"
    return text


def _may_be_scan(page: Any, text: str) -> bool:
    """Whether a page with little or no text has something on it to look at."""
    if len(re.sub(r"\s", "", text)) >= SCAN_TEXT_CHARS:
        return False
    try:
        if text:
            return bool(len(page.images))
        content = page.get_contents()
        return content is not None and len(content.get_data()) > 20
    except Exception:  # noqa: BLE001 - a damaged page is still worth a look
        return True


def _stream_pdf(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    if isinstance(source, Path):
        with open(source, "rb") as fh:
            head = fh.read(5)
    else:
        pos = source.tell()
        head = source.read(5)
        source.seek(pos)
    if not head.startswith(b"%PDF-"):
        raise ValueError("file does not have a valid PDF header")
    from pypdf import PdfReader

    try:
        reader = PdfReader(str(source) if isinstance(source, Path) else source)
        if reader.is_encrypted:
            try:
                unlocked = bool(reader.decrypt(""))
            except Exception as exc:
                raise ValueError("This PDF is password-protected or uses unsupported encryption.") from exc
            if not unlocked:
                raise ValueError("This PDF is password-protected and cannot be read.")
        total_pages = len(reader.pages)
    except (ValueError, MemoryError):
        raise
    except Exception as exc:
        raise ValueError(f"could not parse PDF: {exc}") from exc
    if total_pages == 0:
        raise ValueError("PDF has no pages")

    scans = scanned_pages.PageReader(source) if isinstance(source, Path) and scanned_pages.available() else None
    try:
        return _read_pdf_pages(reader, total_pages, sink, scans)
    finally:
        if scans:
            scans.close()


def _read_pdf_pages(
    reader: Any, total_pages: int, sink: _SectionSink, scans: scanned_pages.PageReader | None
) -> tuple[int, dict[str, Any], str]:
    extracted_pages = 0
    empty_pages = 0
    recognized: list[int] = []
    unreadable_pages: list[int] = []
    left_scans: list[int] = []
    unscanned_pages: list[int] = []
    unclear_tables: list[int] = []
    table_seconds = 0.0
    last_page_read = 0
    notices: list[str] = []
    page_limit = min(total_pages, MAX_PDF_PAGES)

    for idx in range(1, page_limit + 1):
        failed = False
        try:
            page = reader.pages[idx - 1]
            txt = (page.extract_text() or "").strip()
            may_scan = _may_be_scan(page, txt)
            look = scans is not None and may_scan
        except Exception:  # noqa: BLE001
            txt, failed, may_scan, look = "", True, False, scans is not None
        if look and sink.leave_scans:
            if sink.stop_at_scan:
                # Inline upload handoff: let the background reader handle scanned pages.
                sink.met_scan = True
                break
            # R3-2: Background reader with ocr_scans disabled must NOT drop remaining pages OR mark file ready.
            unscanned_pages.append(idx)
            look = False
        if scans is None and may_scan and not failed:
            # R3-2: When OCR is not installed, scanned pages must be flagged (not silently treated as blank).
            unscanned_pages.append(idx)
        if look and scans.out_of_time:
            left_scans.append(idx)
            look = failed = False
        if look:
            seen = scans.read(idx, unless_text=bool(txt))
            if seen and len(seen.text) > 1.2 * len(txt):  # a scan that already has its words keeps them
                txt, failed = seen.text, False
                recognized.append(idx)
                sink.layout(idx, seen.lines)
            elif seen is None and not txt:
                failed = True
            sink.heartbeat(idx)
        last_page_read = idx
        if failed:
            unreadable_pages.append(idx)
            if idx % 25 == 0:
                sink.heartbeat(idx)
            continue
        if txt:
            extracted_pages += 1
            sections = _pack_chunks(txt, page=idx, heading=f"Page {idx}")
            if idx not in recognized[-1:] and pdf_tables.may_have_gaps(txt):
                began, lined_up, unclear = time.monotonic(), txt, True
                if table_seconds < PDF_TABLE_SECONDS:
                    lined_up, unclear = pdf_tables.keep_columns(page, txt)
                if len(lined_up) > MAX_SECTION_CHARS:
                    lined_up, unclear = txt, True
                if lined_up != txt:  # in one section, so that the rows stay under their column names
                    sections = [{"page": idx, "heading": f"Page {idx}", "text": lined_up.strip("\r\n")}]
                if unclear:
                    unclear_tables.append(idx)
                table_seconds += time.monotonic() - began
            for ch in sections:
                if not sink.add(ch, pages_read=idx):
                    break
        else:
            empty_pages += 1
            if idx % 25 == 0:
                sink.heartbeat(idx)
        if sink.capped:
            notices.append(f"Only the first {idx:,} of {total_pages:,} pages fit in the text limit.")
            break

    if unreadable_pages:
        notices.append(f"Could not read text from {_format_page_ranges(unreadable_pages)}.")
    if unclear_tables:
        notices.append(
            f"A table on {_format_page_ranges(unclear_tables)} may have blank cells that the text does not show, so check"
            " which column a figure is in against the page."
        )
    if left_scans:
        notices.append(
            f"{_format_page_ranges(left_scans).capitalize()} may be scans and were not read, because the file is too long."
            " Split it to read the rest."
        )
    if unscanned_pages and extracted_pages > 0:
        notices.append(f"{_format_page_ranges(unscanned_pages).capitalize()} may be scans and were not read.")
    if not sink.capped and total_pages > MAX_PDF_PAGES:
        notices.append(f"Pages {MAX_PDF_PAGES + 1:,} to {total_pages:,} were not read.")
    if recognized:
        what = "All pages are scans." if len(recognized) == page_limit > 1 else (
            f"{_format_page_ranges(recognized).capitalize()} {'is a scan' if len(recognized) == 1 else 'are scans'}."
        )
        notices.append(f"{what} The words were recognized from the picture, so check figures against the page.")
    if extracted_pages == 0 and not unreadable_pages and not left_scans:
        notices.append(
            f"This PDF has {total_pages:,} {'page' if total_pages == 1 else 'pages'} with no readable text."
            " It may be photos, drawings or a very faint scan."
        )
    truncated = total_pages > MAX_PDF_PAGES or sink.capped or bool(left_scans) or bool(unscanned_pages) or sink.met_scan
    notice = " ".join(dict.fromkeys(notices))[:600]
    meta: dict[str, Any] = {
        "total_pages": total_pages,
        "extracted_pages": extracted_pages,
        "empty_pages": empty_pages,
        "pages_read": last_page_read,
        "truncated": truncated,
    }
    if unreadable_pages:
        meta["unreadable_pages"] = unreadable_pages[:200]
        meta["unreadable_page_count"] = len(unreadable_pages)
    if recognized:
        meta["scanned_page_count"] = len(recognized)
    if extracted_pages == 0:
        meta["no_text"] = True
    if notice:
        meta["notice"] = notice
    mips = _extract_pdf_sensitivity_labels(reader)
    if mips:
        meta["sensitivity_labels"] = mips
    return total_pages, meta, notice


def _docx_notes(zf: zipfile.ZipFile, member: str, budget: list[int], name: str, order: list[str]) -> list[str]:
    """``Footnote 3: …`` for each note the text refers to, numbered in the order they appear, as Word does."""
    element, texts, note, fallback = name.lower(), {}, None, 0
    for event, tag, attrs, text in _iter_zip_xml(zf, member, budget, "DOCX", text_tags=frozenset({"t"})):
        if tag == "Fallback":
            fallback += 1 if event == "start" else -1
        elif fallback:
            continue
        elif tag == element:
            note = next((v for k, v in attrs.items() if k.rsplit(":", 1)[-1] == "id"), None) if event == "start" else None
        elif note is not None and (event == "end") == (tag in ("t", "p")):
            texts.setdefault(note, []).append(text if tag == "t" else " " if tag in ("p", "tab", "br", "cr") else "")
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
            notes: dict[str, list[str]] = {"footnoteReference": [], "endnoteReference": []}  # ids in the order they appear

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
                        notes[tag].append(next((v for k, v in attrs.items() if k.rsplit(":", 1)[-1] == "id"), ""))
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
                                        if cur_p_style.lower().startswith("heading") or cur_p_style.lower() == "title":
                                            flush()
                                            cur_heading = txt[:120]
                                            cur_page = page
                                        push_line(txt)
                                    else:
                                        truncated = True
                                        notices.append(f"Only the first {MAX_DOCX_PARAGRAPHS:,} paragraphs were read.")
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
            # R3-10: Also extract DOCX headers, footers, and comments so deal terms there are always DLP-screened.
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
                for ev, tg, _at, tx in _iter_zip_xml(zf, extra_member, budget, "DOCX", text_tags=frozenset({"t"})):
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


def _extract_a_paragraphs_streaming(zf: zipfile.ZipFile, member: str, budget: list[int]) -> list[str]:
    lines: list[str] = []
    p_depth = 0
    cur_parts: list[str] = []
    for event, tag, _attrs, text in _iter_zip_xml(zf, member, budget, "PPTX", text_tags=frozenset({"t"})):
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
    ordered: list[str] = []
    if "ppt/presentation.xml" in names and "ppt/_rels/presentation.xml.rels" in names:
        rid_to_target: dict[str, str] = {}
        for event, tag, attrs, _txt in _iter_zip_xml(
            zf, "ppt/_rels/presentation.xml.rels", budget, "PPTX", text_tags=frozenset()
        ):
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
        for event, tag, attrs, _txt in _iter_zip_xml(
            zf, "ppt/presentation.xml", budget, "PPTX", text_tags=frozenset()
        ):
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
    stem = Path(sfile).name
    rels_path = f"ppt/slides/_rels/{stem}.rels"
    if rels_path not in names:
        return None
    for event, tag, attrs, _txt in _iter_zip_xml(zf, rels_path, budget, "PPTX", text_tags=frozenset()):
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


def _pptx_has_template_content_type(zf: zipfile.ZipFile, names: set[str], budget: list[int]) -> bool:
    if "[Content_Types].xml" not in names:
        return False
    for event, tag, attrs, _txt in _iter_zip_xml(zf, "[Content_Types].xml", budget, "PPTX", text_tags=frozenset()):
        if event == "start" and tag == "Override":
            ct = (attrs.get("ContentType") or "").lower()
            if "presentationml.template.main+xml" in ct or "powerpoint.template.macroenabled.main+xml" in ct:
                return True
    return False


def _pptx_template_summary(
    zf: zipfile.ZipFile, names: set[str], budget: list[int]
) -> tuple[list[str], str]:
    layout_files = sorted(
        (n for n in names if re.match(r"^ppt/slideLayouts/slideLayout\d+\.xml$", n)),
        key=lambda n: int(re.search(r"slideLayout(\d+)\.xml$", n).group(1)),  # type: ignore[union-attr]
    )
    layout_names: list[str] = []
    for lf in layout_files[:40]:
        for event, tag, attrs, _txt in _iter_zip_xml(zf, lf, budget, "PPTX", text_tags=frozenset()):
            if event == "start" and tag == "cSld":
                lname = (attrs.get("name") or "").strip()
                if lname:
                    layout_names.append(lname[:80])
                break
    theme_name = ""
    theme_files = sorted(n for n in names if re.match(r"^ppt/theme/theme\d+\.xml$", n))
    if theme_files:
        for event, tag, attrs, _txt in _iter_zip_xml(zf, theme_files[0], budget, "PPTX", text_tags=frozenset()):
            if event == "start" and tag == "theme":
                theme_name = (attrs.get("name") or "").strip()[:80]
                break
    return layout_names, theme_name


def _stream_pptx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    zf = _open_ooxml_zip(source, "PPTX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            is_template = _pptx_has_template_content_type(zf, names, budget) or (
                isinstance(source, Path) and source.suffix.lower() == ".potx"
            )
            slide_files = _presentation_slide_order(zf, names, budget)
            if not slide_files:
                layout_files = sorted(
                    (n for n in names if re.match(r"^ppt/slideLayouts/slideLayout\d+\.xml$", n)),
                    key=lambda n: int(re.search(r"slideLayout(\d+)\.xml$", n).group(1)),  # type: ignore[union-attr]
                )
                if "ppt/presentation.xml" not in names or not layout_files:
                    raise ValueError("PPTX archive has no slides")
                layout_names, theme_name = _pptx_template_summary(zf, names, budget)
                kind_lbl = "PowerPoint template" if is_template else "PowerPoint deck (0 slides)"
                summary_parts = [f"{kind_lbl} ({len(layout_files)} slide layouts)"]
                if theme_name:
                    summary_parts.append(f"Theme: {theme_name}")
                if layout_names:
                    summary_parts.append("Layouts: " + ", ".join(layout_names[:30]))
                for ch in _pack_chunks("\n".join(summary_parts), page=1, heading=kind_lbl):
                    sink.add(ch, pages_read=1)
                meta: dict[str, Any] = {
                    "slides": 0,
                    "is_template": is_template,
                    "layouts": layout_names[:30],
                    "truncated": False,
                }
                if theme_name:
                    meta["theme"] = theme_name
                mips = _extract_ooxml_sensitivity_labels(zf, budget, "PPTX")
                if mips:
                    meta["sensitivity_labels"] = mips
                return 0, meta, ""
            notices: list[str] = []
            truncated = len(slide_files) > MAX_PPTX_SLIDES
            if truncated:
                notices.append(f"Slides {MAX_PPTX_SLIDES + 1:,} to {len(slide_files):,} were not read.")
            for idx, sfile in enumerate(slide_files[:MAX_PPTX_SLIDES], start=1):
                lines = _extract_a_paragraphs_streaming(zf, sfile, budget)
                note_file = _slide_notes_target(zf, names, sfile, budget)
                if note_file:
                    note_clean = [
                        ln for ln in _extract_a_paragraphs_streaming(zf, note_file, budget) if not ln.isdigit()
                    ]
                    if note_clean:
                        lines.append("Notes: " + " ".join(note_clean))
                heading = f"Slide {idx}" + (f": {lines[0][:80]}" if lines else "")
                if lines:
                    for ch in _pack_chunks("\n".join(lines), page=idx, heading=heading):
                        if not sink.add(ch, pages_read=idx):
                            truncated = True
                            break
                if sink.capped:
                    notices.append(f"Only the first {idx:,} of {len(slide_files):,} slides fit in the text limit.")
                    break
            notice = " ".join(dict.fromkeys(notices))[:600]
            meta: dict[str, Any] = {"slides": len(slide_files), "truncated": truncated}
            if is_template:
                layout_names, theme_name = _pptx_template_summary(zf, names, budget)
                meta["is_template"] = True
                if layout_names:
                    meta["layouts"] = layout_names[:30]
                if theme_name:
                    meta["theme"] = theme_name
            if sink.total == 0:
                meta["no_text"] = True
            if notice:
                meta["notice"] = notice
            mips = _extract_ooxml_sensitivity_labels(zf, budget, "PPTX")
            if mips:
                meta["sensitivity_labels"] = mips
            return len(slide_files), meta, notice
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported PPTX archive: {exc}") from exc


_XLSX_FMT_NUMBER = 0
_XLSX_FMT_DATE = 1
_XLSX_FMT_DATETIME = 2
_XLSX_FMT_TIME = 3
_XLSX_FMT_DURATION = 4
_XLSX_FMT_PERCENT = 5

_XLSX_DEFAULT_FMT = (_XLSX_FMT_NUMBER, 0, 0)
_XLSX_DATE_FMT_IDS = frozenset({14, 15, 16, 17, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58})
_XLSX_TIME_FMT_IDS = frozenset({18, 19, 20, 21, 32, 33, 34, 35, 45, 47})
_XLSX_FMT_LITERAL_RE = re.compile(r'"[^"]*"|\\.|_.|\*.')
_XLSX_FMT_DURATION_RE = re.compile(r"\[[hms]+\]", re.IGNORECASE)
_XLSX_FMT_BRACKET_RE = re.compile(r"\[[^\]]*\]")
_XLSX_FMT_DEC_RE = re.compile(r"\.([0#?]+)")
_EXCEL_1900_ORD = date(1899, 12, 30).toordinal()
_EXCEL_1904_ORD = date(1904, 1, 1).toordinal()
_DEC_QUANTS = tuple(Decimal(1) if d == 0 else Decimal("0." + "0" * (d - 1) + "1") for d in range(11))


def _classify_xlsx_format_code(code: str) -> tuple[int, int, int]:
    """Classify an Excel number format code into date/datetime/time/duration/percent/number."""
    cleaned = _XLSX_FMT_LITERAL_RE.sub("", code).split(";", 1)[0]
    has_duration = bool(_XLSX_FMT_DURATION_RE.search(cleaned))
    plain = _XLSX_FMT_BRACKET_RE.sub("", cleaned).lower()
    if "%" in plain:
        m = _XLSX_FMT_DEC_RE.search(plain)
        if m:
            frac = m.group(1)
            return (_XLSX_FMT_PERCENT, frac.count("0"), min(len(frac), 10))
        return (_XLSX_FMT_PERCENT, 0, 0)
    has_time = has_duration or "h" in plain or "s" in plain or "am/pm" in plain or "a/p" in plain
    has_date = "y" in plain or "d" in plain or (
        "m" in plain and not has_time and "#" not in plain and "0" not in plain
    )
    if has_date and has_time:
        return (_XLSX_FMT_DATETIME, 0, 0)
    if has_date:
        return (_XLSX_FMT_DATE, 0, 0)
    if has_time:
        return (_XLSX_FMT_DURATION if has_duration else _XLSX_FMT_TIME, 0, 0)
    return _XLSX_DEFAULT_FMT


def _classify_xlsx_numfmt(num_fmt_id: int, custom_fmts: dict[int, str]) -> tuple[int, int, int]:
    if num_fmt_id in custom_fmts:
        return _classify_xlsx_format_code(custom_fmts[num_fmt_id])
    if num_fmt_id == 9:
        return (_XLSX_FMT_PERCENT, 0, 0)
    if num_fmt_id == 10:
        return (_XLSX_FMT_PERCENT, 2, 2)
    if num_fmt_id == 22:
        return (_XLSX_FMT_DATETIME, 0, 0)
    if num_fmt_id == 46:
        return (_XLSX_FMT_DURATION, 0, 0)
    if num_fmt_id in _XLSX_DATE_FMT_IDS:
        return (_XLSX_FMT_DATE, 0, 0)
    if num_fmt_id in _XLSX_TIME_FMT_IDS:
        return (_XLSX_FMT_TIME, 0, 0)
    return _XLSX_DEFAULT_FMT


def _read_xlsx_styles(zf: zipfile.ZipFile, budget: list[int]) -> dict[str, tuple[int, int, int]]:
    """Stream ``xl/styles.xml`` and return a map from ``cellXfs`` string index to non-default format specs."""
    custom_fmts: dict[int, str] = {}
    style_xfs: list[int] = []
    raw_cell_xfs: list[tuple[int | None, int | None, bool]] = []
    in_style_xfs = False
    in_cell_xfs = False

    for event, tag, attrs, _txt in _iter_zip_xml(zf, "xl/styles.xml", budget, "XLSX", text_tags=frozenset()):
        if event == "start":
            if tag == "numFmt":
                nf_id = attrs.get("numFmtId", "")
                if nf_id.isdigit():
                    custom_fmts[int(nf_id)] = attrs.get("formatCode", "")
            elif tag == "cellStyleXfs":
                in_style_xfs = True
            elif tag == "cellXfs":
                in_cell_xfs = True
            elif tag == "xf":
                nf_str = attrs.get("numFmtId")
                nf_val = int(nf_str) if nf_str is not None and nf_str.isdigit() else None
                if in_style_xfs:
                    style_xfs.append(nf_val or 0)
                elif in_cell_xfs:
                    xf_str = attrs.get("xfId")
                    xf_val = int(xf_str) if xf_str is not None and xf_str.isdigit() else None
                    apply_nf = attrs.get("applyNumberFormat", "").lower() not in ("0", "false")
                    raw_cell_xfs.append((nf_val, xf_val, apply_nf))
        else:
            if tag == "cellStyleXfs":
                in_style_xfs = False
            elif tag == "cellXfs":
                in_cell_xfs = False

    resolved: dict[str, tuple[int, int, int]] = {}
    for idx, (nf_val, xf_val, apply_nf) in enumerate(raw_cell_xfs):
        if (not apply_nf or nf_val is None) and xf_val is not None and xf_val < len(style_xfs):
            eff_id = style_xfs[xf_val]
        else:
            eff_id = nf_val or 0
        fmt = _classify_xlsx_numfmt(eff_id, custom_fmts)
        if fmt != _XLSX_DEFAULT_FMT:
            resolved[str(idx)] = fmt
    return resolved


def _serial_to_date(day_int: int, date1904: bool) -> date | None:
    if date1904:
        if 0 <= day_int <= 2_957_003:
            return date.fromordinal(_EXCEL_1904_ORD + day_int)
        return None
    if day_int == 60:
        return date(1900, 2, 28)
    if 1 <= day_int < 60:
        return date.fromordinal(_EXCEL_1900_ORD + 1 + day_int)
    if 61 <= day_int <= 2_958_465:
        return date.fromordinal(_EXCEL_1900_ORD + day_int)
    return None


def _clean_xlsx_number(raw: str) -> str:
    if not raw:
        return raw
    if raw.isdigit() or (len(raw) > 1 and raw[0] == "-" and raw[1:].isdigit()):
        return raw
    try:
        num = float(raw)
    except ValueError:
        return raw
    if not math.isfinite(num):
        return raw
    if num == 0:
        return "0"
    return f"{num:.15g}"


def _format_xlsx_numeric(raw: str, fmt: tuple[int, int, int] | None, date1904: bool) -> str:
    if not raw:
        return raw
    if fmt is None:
        return _clean_xlsx_number(raw)
    try:
        num = float(raw)
    except ValueError:
        return raw
    if not math.isfinite(num):
        return raw
    kind, min_d, max_d = fmt
    if kind == _XLSX_FMT_DATE:
        d = _serial_to_date(math.floor(num + 1e-9), date1904)
        return d.isoformat() if d is not None else _clean_xlsx_number(raw)
    if kind == _XLSX_FMT_DATETIME:
        day_int = math.floor(num)
        secs = round((num - day_int) * 86400)
        if secs >= 86400:
            day_int += 1
            secs -= 86400
        d = _serial_to_date(day_int, date1904)
        if d is None:
            return _clean_xlsx_number(raw)
        hh, rem = divmod(secs, 3600)
        mm, ss = divmod(rem, 60)
        return f"{d.isoformat()}T{hh:02d}:{mm:02d}:{ss:02d}"
    if kind == _XLSX_FMT_TIME:
        total_secs = round((num % 1.0) * 86400) % 86400
        hh, rem = divmod(total_secs, 3600)
        return f"{hh:02d}:{rem // 60:02d}"
    if kind == _XLSX_FMT_DURATION:
        total_secs = round(num * 86400)
        sign = "-" if total_secs < 0 else ""
        hh, rem = divmod(abs(total_secs), 3600)
        return f"{sign}{hh:02d}:{rem // 60:02d}"
    if kind == _XLSX_FMT_PERCENT:
        try:
            pct = Decimal(0) if num == 0 else Decimal(f"{num:.15g}") * 100
            quant = _DEC_QUANTS[max_d]
            q = pct.quantize(quant, rounding=ROUND_HALF_UP)
            if q == 0:
                q = Decimal(0).quantize(quant)
            s = f"{q:f}"
            if min_d < max_d and "." in s:
                head, tail = s.split(".", 1)
                tail = tail.rstrip("0")
                if len(tail) < min_d:
                    tail = tail.ljust(min_d, "0")
                s = f"{head}.{tail}" if tail else head
            return s + "%"
        except InvalidOperation:
            return _clean_xlsx_number(raw)
    return _clean_xlsx_number(raw)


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
                    zf, "xl/sharedStrings.xml", budget, "XLSX", max_elements=MAX_XML_ELEMENTS, text_tags=frozenset({"t"})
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
                                notices.append("Some repeated text values were left out because the workbook is very large.")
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
                for nm in sorted(n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")):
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

                def flush_sheet_chunk(
                    _lines=chunk_lines, _s_idx=s_idx, _sname=sname
                ) -> bool:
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
                    zf, path, budget, "XLSX", max_elements=MAX_XML_ELEMENTS, text_tags=frozenset({"t", "v", "f"})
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
                            cur_row_num = int(r_attr) if r_attr.isdigit() and int(r_attr) >= 1 else (cur_row_num + 1)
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
                                    # B2: Never emit an out-of-range sharedStrings index as a bogus number!
                                    cell_val = ""
                                    truncated = True
                                    notices.append("Some text references in the workbook could not be resolved.")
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
                            cell_txt = (cell_val or cell_formula).replace("\r", " ").replace("\n", " ").strip()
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
                                # Keep contiguous row runs so cell_of() computes exact Excel row numbers.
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

            # R3-10: Also extract XLSX cell comments (xl/comments*.xml) so deal terms in comments are DLP-screened.
            comment_parts = sorted(
                n for n in names if n.startswith("xl/comments") and n.endswith(".xml")
            )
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


def _stream_csv(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    if isinstance(source, Path):
        with open(source, "rb") as bf:
            encoding = _text_encoding(iter(lambda: bf.read(262_144), b""), "CSV file")
        with open(source, encoding=encoding, errors="replace", newline="") as fh:
            return _stream_csv_reader(fh, sink)
    raw = source.getvalue()
    text = raw.decode(_text_encoding([raw], "CSV file"), errors="replace")
    return _stream_csv_reader(io.StringIO(text, newline=""), sink)


def _text_encoding(blocks: Iterable[bytes], what: str) -> str:
    """How a text file is written: UTF-8 (with or without a mark in front), "Unicode text" from Excel, or older Windows."""
    decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
    high = broken = 0
    first = True
    for blk in blocks:
        if first and blk.startswith(_UTF16_MARKS):
            return "utf-16"
        first = False
        if b"\x00" in blk:
            raise ValueError(f"{what} contains binary null bytes")
        if not blk.isascii():
            high += len(blk.translate(None, _ASCII))
            broken += decoder.decode(blk).count("\ufffd")
        else:
            decoder.reset()
    # A stray damaged byte in a UTF-8 file is one thing; when a good part of the special characters is broken, it isn't UTF-8.
    return "cp1252" if broken * 3 > high else "utf-8-sig"


def _csv_separator(sample: str) -> str:
    """What stands between a CSV's fields: ";" when only that cuts its first rows evenly, as Excel saves them where the
    decimal mark is a comma, and "," otherwise. The web's CSV table (TextReviewViewer) decides the same way."""

    def even(separator: str) -> bool:
        reader = csv.reader(io.StringIO(sample, newline=""), delimiter=separator)
        try:
            rows = list(itertools.islice((r for r in reader if any(c.strip() for c in r)), 21))
        except csv.Error:
            return False
        if len(rows) < 21 and len(sample) >= CSV_SAMPLE_CHARS:
            rows = rows[:-1]  # the sample ends partway through this one
        rows = rows[:20]
        return len(rows) > 1 and len(rows[0]) > 1 and all(len(r) == len(rows[0]) for r in rows)

    return ";" if even(";") and not even(",") and not even("\t") else ","


def _stream_csv_reader(fh, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    headers: list[str] = []
    total_rows = 0
    truncated = False
    notices: list[str] = []
    chunk_lines: list[str] = []
    chunk_chars = 0
    chunk_first_row = 0
    chunk_last_row = 0

    def flush_csv() -> bool:
        nonlocal chunk_chars, chunk_first_row, chunk_last_row, truncated
        if not chunk_lines:
            return True
        span = (
            f"rows {chunk_first_row}-{chunk_last_row}"
            if chunk_last_row > chunk_first_row
            else f"rows {chunk_first_row}"
        )
        ok = sink.add({"page": 1, "heading": f"CSV Table · {span}", "text": "\n".join(chunk_lines)}, pages_read=1)
        chunk_lines.clear()
        chunk_chars = 0
        chunk_first_row = 0
        chunk_last_row = 0
        if not ok:
            truncated = True
        return ok

    try:
        sample = fh.read(CSV_SAMPLE_CHARS)
        fh.seek(0)
        reader = csv.reader(fh, delimiter=_csv_separator(sample))
        for row_num, row in enumerate(reader, start=1):
            if row_num == 1:
                headers = [c.strip() for c in row[:MAX_CSV_COLS]]
            if row_num > MAX_CSV_ROWS:
                truncated = True
                notices.append(f"Only the first {MAX_CSV_ROWS:,} rows of this CSV were read.")
                total_rows = row_num
                break
            total_rows = row_num
            if len(row) > MAX_CSV_COLS:
                truncated = True
                notices.append(f"Columns past {MAX_CSV_COLS} were left out.")
            trimmed: list[str] = []
            for c in row[:MAX_CSV_COLS]:
                cleaned = c.replace("\r", " ").replace("\n", " ").strip()
                if len(cleaned) > MAX_CELL_CHARS:
                    # R3-2 / R4-N9: Never silently drop cell text past MAX_CELL_CHARS without marking truncated & noting it!
                    truncated = True
                    notices.append(f"Cells longer than {MAX_CELL_CHARS:,} characters were shortened.")
                    cleaned = cleaned[:MAX_CELL_CHARS]
                trimmed.append(cleaned)
            if any(trimmed):
                line = " | ".join(trimmed)
                if len(line) > MAX_SECTION_CHARS:
                    line = line[:MAX_SECTION_CHARS]
                    truncated = True
                    notices.append(f"Rows longer than {MAX_SECTION_CHARS:,} characters were shortened.")
                if (
                    chunk_lines
                    and (
                        row_num != chunk_last_row + 1
                        or len(chunk_lines) >= SHEET_ROWS_PER_CHUNK
                        or chunk_chars + len(line) + 1 > MAX_SECTION_CHARS
                    )
                    and not flush_csv()
                ):
                    break
                if not chunk_lines:
                    chunk_first_row = row_num
                chunk_last_row = row_num
                chunk_lines.append(line)
                chunk_chars += len(line) + 1
    except csv.Error as exc:
        raise ValueError(f"invalid CSV file: {exc}") from exc

    flush_csv()
    if sink.capped:
        truncated = True
        notices.append(f"Only the first {sink.max_sections:,} sections were read.")
    notice = " ".join(dict.fromkeys(notices))[:600]
    meta: dict[str, Any] = {"columns": headers, "rows": total_rows, "truncated": truncated}
    if notice:
        meta["notice"] = notice
    return 1, meta, notice


def _check_json_depth(value: Any) -> None:
    """Reject deep nesting ourselves so indentation never turns kilobytes into hundreds of megabytes."""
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


def _pretty_json(value: Any) -> str:
    """Indented JSON, no further than is kept: many small values deep inside others grow a hundredfold."""
    out, chars = io.StringIO(), 0
    for part in json.JSONEncoder(indent=2, ensure_ascii=False).iterencode(value):
        out.write(part)
        chars += len(part)
        if chars > MAX_TEXT_CHARS:
            break
    return out.getvalue()


def _stream_text(source: Path | io.BytesIO, kind: str, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    with open(source, "rb") if isinstance(source, Path) else io.BytesIO(source.getvalue()) as raw:
        encoding = _text_encoding(iter(lambda: raw.read(262_144), b""), "text file")
        size = raw.tell()
        raw.seek(0)
        # One more character than is kept tells whether there was more.
        text = io.TextIOWrapper(raw, encoding=encoding, errors="replace", newline="").read(MAX_TEXT_CHARS + 1)
    notices: list[str] = []
    truncated = False
    if kind == "json" and size <= MAX_PRETTY_JSON_BYTES:
        try:
            parsed = json.loads(text)
            _check_json_depth(parsed)
            text = _pretty_json(parsed)
        except (json.JSONDecodeError, RecursionError, ValueError) as exc:
            raise ValueError(f"invalid JSON file: {exc}") from exc
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS]
        truncated = True
        notices.append("Only the first part of this text file was read.")
    for ch in _pack_chunks(text, page=1, heading=kind.upper()):
        if not sink.add(ch, pages_read=1):
            truncated = True
            notices.append(f"Only the first {sink.max_sections:,} sections were read.")
            break
    notice = " ".join(dict.fromkeys(notices))[:600]
    meta: dict[str, Any] = {"chars": len(text), "truncated": truncated}
    if notice:
        meta["notice"] = notice
    return 1, meta, notice


_PARSE_UPLOAD_SEM = threading.Semaphore(2)  # files somebody is waiting for
_BACKGROUND_SEM = threading.Semaphore(2)  # large files, which take minutes and may not hold those up


def _dispatch_parse(source: Path | io.BytesIO, kind: str, sink: _SectionSink) -> tuple[int | None, dict[str, Any], str]:
    if kind == "pdf":
        return _stream_pdf(source, sink)
    if kind == "docx":
        return _stream_docx(source, sink)
    if kind == "pptx":
        return _stream_pptx(source, sink)
    if kind == "xlsx":
        return _stream_xlsx(source, sink)
    if kind == "csv":
        return _stream_csv(source, sink)
    return _stream_text(source, kind, sink)


def extract_file_streaming(
    path: Path,
    filename: str,
    *,
    kind: str | None = None,
    on_batch: BatchCallback | None = None,
    batch_size: int = 50,
    max_sections: int = MAX_SECTIONS,
    leave_scans: bool = False,
) -> ExtractSummary:
    """Stream-parse a file on disk into bounded batches of sections."""
    clean = sanitize_filename(filename)
    resolved_kind = kind or ALLOWED_EXTENSIONS.get(Path(clean).suffix.lower())
    if not resolved_kind:
        raise ValueError(f"unsupported file type for '{clean}'")
    sink = _SectionSink(on_batch=on_batch, batch_size=batch_size, max_sections=max_sections, leave_scans=leave_scans)
    with _BACKGROUND_SEM:
        page_count, meta, notice = _dispatch_parse(path, resolved_kind, sink)
        sink.flush()
    return ExtractSummary(
        name=clean,
        kind=resolved_kind,
        page_count=page_count,
        meta=meta,
        notice=notice,
        sections=sink.total,
        pages_read=sink.pages_read,
    )


def parse_upload_path(
    path: Path,
    filename: str,
    *,
    raw_sha256: str,
    max_sections: int = MAX_INLINE_SECTIONS,
) -> tuple[ParsedUpload, bool]:
    """Parse a file on disk for inline registration. Returns ``(parsed, needs_the_background_reader)``: a file with too
    many sections, or with scanned pages, takes too long for somebody to wait for."""
    clean = sanitize_filename(filename)
    kind = ALLOWED_EXTENSIONS.get(Path(clean).suffix.lower())
    if not kind:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValueError(f"unsupported file type '{Path(clean).suffix.lower() or '(none)'}'; allowed: {allowed}")
    sink = _SectionSink(on_batch=None, max_sections=max_sections, leave_scans=True, stop_at_scan=True)
    with _PARSE_UPLOAD_SEM:
        page_count, meta, notice = _dispatch_parse(path, kind, sink)
    meta["raw_sha256"] = raw_sha256
    return (
        ParsedUpload(
            name=clean,
            kind=kind,
            page_count=page_count,
            meta=meta,
            chunks=sink.collected,
            notice=notice,
        ),
        sink.capped or sink.met_scan,
    )


def parse_upload(filename: str, data: bytes) -> ParsedUpload:
    """In-memory upload parser (used by generated files and direct callers)."""
    clean, kind = check_upload_head(filename, data[:4096], len(data))
    raw_sha256 = "sha256:" + hashlib.sha256(data).hexdigest()
    sink = _SectionSink(on_batch=None, max_sections=MAX_INLINE_SECTIONS)
    with _PARSE_UPLOAD_SEM:
        page_count, meta, notice = _dispatch_parse(io.BytesIO(data), kind, sink)
    meta["raw_sha256"] = raw_sha256
    return ParsedUpload(
        name=clean,
        kind=kind,
        page_count=page_count,
        meta=meta,
        chunks=sink.collected,
        notice=notice,
    )
