"""Safe streaming parsing and chunking for uploaded files (PDF, Excel .xlsx, Word .docx, PowerPoint .pptx, CSV, Markdown, TXT, JSON).

Supports large deal-room files (up to 100 MB, 2,000 PDF pages, 50,000 spreadsheet rows per sheet) with bounded memory:
XML members inside OOXML archives stream directly from zipfile streams in 4 KB chunks into raw `xml.parsers.expat`
(`namespace_separator=None`, zero DOM allocation). Retains every existing defense against spoofed magic bytes, ZIP
bombs, path traversal, XXE/DTD/entities, deeply nested or unique-name/namespace/attribute-bomb XML, encrypted PDFs,
deeply nested JSON, and oversized CSV fields. Nothing is cut off silently: any truncation is recorded in `meta` and a
plain-English `notice`.
"""

from __future__ import annotations

import os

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


MAX_DOCX_PARAGRAPHS = 50_000


MAX_PPTX_SLIDES = 500


MAX_PDF_PAGES = 2_000


PDF_TABLE_SECONDS = 20.0


SCAN_TEXT_CHARS = 400


MAX_TEXT_CHARS = 20_000_000


MAX_PRETTY_JSON_BYTES = 4 * 1024 * 1024


MAX_INLINE_SECTIONS = 2_000


MAX_SECTIONS = 60_000


MAX_CHUNKS = MAX_SECTIONS


MAX_CHUNK_CHARS = 2_000


MAX_SECTION_CHARS = 7_500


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


MAX_NAME_CHARS, MAX_NAME_BYTES = 160, 200
