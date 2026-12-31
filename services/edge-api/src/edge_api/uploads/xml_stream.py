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


class _XmlReader:
    """Collects the events of one XML part and refuses anything over the limits."""

    def __init__(self, label: str, max_elements: int, max_depth: int, text_tags: frozenset[str]) -> None:
        self.label, self.max_elements, self.max_depth, self.text_tags = (
            label,
            max_elements,
            max_depth,
            text_tags,
        )
        self.depth = 0
        self.seen = 0
        self.seen_names: set[str] = set()
        self.unique_name_bytes = 0
        self.tag_stack: list[list[Any]] = []
        self.batch: list[tuple[str, str, dict[str, str], str]] = []

    def forbid_dtd(self, *_args):
        raise ValueError(
            f"invalid or unsafe XML in {self.label} archive: DTD/entity declarations are forbidden"
        )

    def _record_name(self, nm: str) -> None:
        if nm not in self.seen_names:
            self.seen_names.add(nm)
            self.unique_name_bytes += len(nm)
            if (
                len(self.seen_names) > MAX_XML_UNIQUE_NAMES
                or self.unique_name_bytes > MAX_XML_UNIQUE_NAME_BYTES
            ):
                raise ValueError(f"{self.label} XML exceeds maximum unique name limit")

    def on_start(self, name: str, attrs: dict[str, str]) -> None:
        self.depth += 1
        self.seen += 1
        if self.depth > self.max_depth:
            raise ValueError(f"{self.label} XML exceeds maximum nesting depth ({self.max_depth})")
        if self.seen > self.max_elements:
            raise ValueError(f"{self.label} XML exceeds maximum element count ({self.max_elements})")
        if len(name) > MAX_XML_TAG_LEN:
            raise ValueError(f"{self.label} XML tag name exceeds maximum allowed length")
        self._record_name(name)
        if attrs:
            if len(attrs) > MAX_XML_ATTRS:
                raise ValueError(
                    f"{self.label} XML element exceeds maximum attribute count ({MAX_XML_ATTRS})"
                )
            total_attr = 0
            for ak, av in attrs.items():
                lk, lv = len(ak), len(av)
                is_gfxdata = ak == "o:gfxdata" or ak.endswith(":gfxdata")
                val_limit = MAX_XML_GFXDATA_LEN if is_gfxdata else MAX_XML_ATTR_VAL_LEN
                if lk > MAX_XML_ATTR_KEY_LEN or lv > val_limit:
                    raise ValueError(f"{self.label} XML attribute exceeds maximum allowed length")
                if (ak == "xmlns" or ak.startswith("xmlns:")) and lv > MAX_XML_NS_LEN:
                    raise ValueError(f"{self.label} XML namespace exceeds maximum allowed length")
                self._record_name(ak)
                if not is_gfxdata:
                    total_attr += lk + lv
            if total_attr > MAX_XML_ATTR_TOTAL_BYTES:
                raise ValueError(f"{self.label} XML element attributes exceed maximum size")
        local = name.rsplit(":", 1)[-1]
        self.tag_stack.append([local, [] if local in self.text_tags else None, 0])
        self.batch.append(("start", local, attrs if attrs else _EMPTY_ATTRS, ""))

    def on_char(self, chunk: str) -> None:
        if not self.tag_stack:
            return
        top = self.tag_stack[-1]
        buf = top[1]
        if buf is not None and top[2] < MAX_XML_TEXT_BYTES:
            rem = MAX_XML_TEXT_BYTES - top[2]
            part = chunk if len(chunk) <= rem else chunk[:rem]
            buf.append(part)
            top[2] += len(part)

    def on_end(self, _name: str) -> None:
        self.depth = max(0, self.depth - 1)
        if self.tag_stack:
            local, buf, _n = self.tag_stack.pop()
            txt = "".join(buf) if buf else ""
            self.batch.append(("end", local, _EMPTY_ATTRS, txt))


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
    reader = _XmlReader(label, max_elements, max_depth, text_tags)
    parser.StartDoctypeDeclHandler = reader.forbid_dtd
    parser.EntityDeclHandler = reader.forbid_dtd
    parser.UnparsedEntityDeclHandler = reader.forbid_dtd
    parser.NotationDeclHandler = reader.forbid_dtd
    parser.ExternalEntityRefHandler = reader.forbid_dtd
    parser.StartElementHandler = reader.on_start
    parser.CharacterDataHandler = reader.on_char
    parser.EndElementHandler = reader.on_end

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
            if reader.batch:
                yield from reader.batch
                reader.batch.clear()
        parser.Parse(b"", True)
        if reader.batch:
            yield from reader.batch
            reader.batch.clear()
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
