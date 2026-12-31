from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from urllib.parse import quote

from edge_api.uploads.limits import ALLOWED_EXTENSIONS, MAX_NAME_BYTES, MAX_NAME_CHARS, MAX_UPLOAD_BYTES
from edge_api.uploads.patterns import _UTF16_MARKS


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
