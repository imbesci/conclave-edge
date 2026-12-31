from __future__ import annotations

import zipfile
from typing import Any
from xml.parsers import expat

from edge_api.uploads.limits import (
    MAX_XML_ATTR_KEY_LEN,
    MAX_XML_ATTR_TOTAL_BYTES,
    MAX_XML_ATTR_VAL_LEN,
    MAX_XML_ATTRS,
    MAX_XML_DEPTH,
    MAX_XML_ELEMENTS,
    MAX_XML_GFXDATA_LEN,
    MAX_XML_NS_LEN,
    MAX_XML_PENDING_BYTES,
    MAX_XML_TAG_LEN,
    MAX_XML_TEXT_BYTES,
    MAX_XML_UNIQUE_NAME_BYTES,
    MAX_XML_UNIQUE_NAMES,
)
from edge_api.uploads.patterns import _EMPTY_ATTRS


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
