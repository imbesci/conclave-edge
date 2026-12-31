from __future__ import annotations

import hashlib
import io
import threading
from pathlib import Path
from typing import Any

from edge_api.uploads.csv_text import _stream_csv
from edge_api.uploads.docx.reading import _stream_docx
from edge_api.uploads.limits import ALLOWED_EXTENSIONS, MAX_INLINE_SECTIONS, MAX_SECTIONS
from edge_api.uploads.models import BatchCallback, ExtractSummary, ParsedUpload
from edge_api.uploads.names import check_upload_head, sanitize_filename
from edge_api.uploads.pdf_text import _stream_pdf
from edge_api.uploads.plain_text import _stream_text
from edge_api.uploads.pptx_text import _stream_pptx
from edge_api.uploads.sections import _SectionSink
from edge_api.uploads.xlsx.reading import _stream_xlsx

_PARSE_UPLOAD_SEM = threading.Semaphore(2)


_BACKGROUND_SEM = threading.Semaphore(2)


def _dispatch_parse(
    source: Path | io.BytesIO, kind: str, sink: _SectionSink
) -> tuple[int | None, dict[str, Any], str]:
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
    sink = _SectionSink(
        on_batch=on_batch, batch_size=batch_size, max_sections=max_sections, leave_scans=leave_scans
    )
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
        raise ValueError(
            f"unsupported file type '{Path(clean).suffix.lower() or '(none)'}'; allowed: {allowed}"
        )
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
