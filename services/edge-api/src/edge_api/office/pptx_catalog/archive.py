from __future__ import annotations

import posixpath
import zipfile
import zlib
from pathlib import Path
from urllib.parse import unquote

from lxml import etree as LET

from edge_api.office.pptx_catalog.limits import (
    _NS_REL,
    _XML_PARSER,
    MAX_ARCHIVE_ENTRIES,
    MAX_ARCHIVE_ENTRY_BYTES,
    MAX_ARCHIVE_RATIO,
    MAX_ARCHIVE_TOTAL_BYTES,
    MAX_TEMPLATE_BYTES,
)


def _rel_path(part: str) -> str:
    return f"{posixpath.dirname(part)}/_rels/{posixpath.basename(part)}.rels".lstrip("/")


def _resolve_target(owner: str, target: str) -> str:
    t = target.split("#", 1)[0]
    if t.startswith("/"):
        return posixpath.normpath(t).lstrip("/")
    return posixpath.normpath(posixpath.join(posixpath.dirname(owner), t)).lstrip("/")


def _parse_xml(raw: bytes) -> LET._Element:
    return LET.fromstring(raw, parser=_XML_PARSER)


def _load_bounded_zip(path: Path) -> tuple[dict[str, bytes], dict[str, int]]:
    raw_size = path.stat().st_size
    if raw_size <= 0 or raw_size > MAX_TEMPLATE_BYTES:
        raise ValueError(
            f"slide pack template must be between 1 byte and {MAX_TEMPLATE_BYTES / 1_000_000:.1f} MB"
        )
    with path.open("rb") as fh:
        if fh.read(4) != b"PK\x03\x04":
            raise ValueError("slide pack template must be a valid OOXML .pptx or .potx file")
    parts: dict[str, bytes] = {}
    entry_sizes: dict[str, int] = {}
    total_uncomp = 0
    try:
        with zipfile.ZipFile(path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ARCHIVE_ENTRIES:
                raise ValueError("slide pack template contains too many ZIP entries")
            for info in infos:
                name = info.filename.replace("\\", "/")
                if name.startswith("/") or ".." in name.split("/"):
                    raise ValueError("slide pack template contains unsafe archive path")
                if info.is_dir():
                    continue
                if info.file_size > MAX_ARCHIVE_ENTRY_BYTES:
                    raise ValueError("slide pack template contains an oversized entry")
                if info.compress_size > 0 and info.file_size / info.compress_size > MAX_ARCHIVE_RATIO:
                    raise ValueError("slide pack template exceeds safe compression ratio")
                total_uncomp += info.file_size
                if total_uncomp > MAX_ARCHIVE_TOTAL_BYTES:
                    raise ValueError("slide pack template uncompressed size exceeds safety limit")
                entry_sizes[name] = int(info.file_size)
                low = name.lower()
                if low.endswith((".xml", ".rels")):
                    parts[name] = zf.read(info)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, zlib.error, RuntimeError) as exc:
        raise ValueError("slide pack template is not a valid PowerPoint archive") from exc
    if "ppt/presentation.xml" not in parts or "ppt/_rels/presentation.xml.rels" not in parts:
        raise ValueError("slide pack template is missing ppt/presentation.xml")
    return parts, entry_sizes


def _rel_map_for_slide(parts: dict[str, bytes], slide_part: str) -> dict[str, tuple[str, str, str]]:
    rpath = _rel_path(slide_part)
    if rpath not in parts:
        return {}
    out: dict[str, tuple[str, str, str]] = {}
    try:
        for rel in _parse_xml(parts[rpath]).findall(f"{{{_NS_REL}}}Relationship"):
            rid = (rel.get("Id") or "").strip()
            rtype = (rel.get("Type") or "").strip()
            tgt = (rel.get("Target") or "").strip()
            tmode = (rel.get("TargetMode") or "").strip().lower()
            if rid:
                out[rid] = (rtype, tgt, tmode)
    except Exception:
        return {}
    return out


def _resolve_media_entry_ci(entry_sizes: dict[str, int], owner_part: str, target: str) -> str | None:
    raw = _resolve_target(owner_part, target)
    if raw and raw in entry_sizes:
        return raw
    dec = _resolve_target(owner_part, unquote(target or ""))
    if dec and dec in entry_sizes:
        return dec
    lower_map = {k.lower(): k for k in entry_sizes}
    for cand in (raw, dec):
        if cand and cand.lower() in lower_map:
            return lower_map[cand.lower()]
    return None
