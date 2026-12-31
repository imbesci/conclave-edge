from __future__ import annotations

import io
import re
import time
from pathlib import Path
from typing import Any

from edge_api.uploads import pdf_tables, scanned_pages
from edge_api.uploads.limits import MAX_PDF_PAGES, MAX_SECTION_CHARS, PDF_TABLE_SECONDS, SCAN_TEXT_CHARS
from edge_api.uploads.sections import _pack_chunks, _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_pdf_sensitivity_labels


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
    except Exception:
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

    scans = (
        scanned_pages.PageReader(source) if isinstance(source, Path) and scanned_pages.available() else None
    )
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
        except Exception:
            txt, failed, may_scan, look = "", True, False, scans is not None
        if look and sink.leave_scans:
            if sink.stop_at_scan:
                sink.met_scan = True
                break
            unscanned_pages.append(idx)
            look = False
        if scans is None and may_scan and not failed:
            unscanned_pages.append(idx)
        if look and scans.out_of_time:
            left_scans.append(idx)
            look = failed = False
        if look:
            seen = scans.read(idx, unless_text=bool(txt))
            if seen and len(seen.text) > 1.2 * len(txt):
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
                if lined_up != txt:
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
        what = (
            "All pages are scans."
            if len(recognized) == page_limit > 1
            else (
                f"{_format_page_ranges(recognized).capitalize()} {'is a scan' if len(recognized) == 1 else 'are scans'}."
            )
        )
        notices.append(
            f"{what} The words were recognized from the picture, so check figures against the page."
        )
    if extracted_pages == 0 and not unreadable_pages and not left_scans:
        notices.append(
            f"This PDF has {total_pages:,} {'page' if total_pages == 1 else 'pages'} with no readable text."
            " It may be photos, drawings or a very faint scan."
        )
    truncated = (
        total_pages > MAX_PDF_PAGES
        or sink.capped
        or bool(left_scans)
        or bool(unscanned_pages)
        or sink.met_scan
    )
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
