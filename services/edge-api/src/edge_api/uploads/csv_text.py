from __future__ import annotations

import codecs
import csv
import io
import itertools
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from edge_api.uploads.limits import MAX_CELL_CHARS, MAX_SECTION_CHARS, SHEET_ROWS_PER_CHUNK
from edge_api.uploads.patterns import _ASCII, _UTF16_MARKS
from edge_api.uploads.sections import _SectionSink

MAX_CSV_ROWS = 50_000


MAX_CSV_COLS = 64


CSV_SAMPLE_CHARS = 65_536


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
            rows = rows[:-1]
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
        ok = sink.add(
            {"page": 1, "heading": f"CSV Table · {span}", "text": "\n".join(chunk_lines)}, pages_read=1
        )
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
