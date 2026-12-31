from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any

from edge_api.uploads.csv_text import _text_encoding
from edge_api.uploads.limits import MAX_JSON_DEPTH, MAX_PRETTY_JSON_BYTES, MAX_TEXT_CHARS
from edge_api.uploads.sections import _pack_chunks, _SectionSink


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
