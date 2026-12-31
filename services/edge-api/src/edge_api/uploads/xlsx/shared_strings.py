from __future__ import annotations

import zipfile
from collections.abc import Iterator

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_CELL_CHARS, MAX_SHARED_STRINGS, MAX_XML_ELEMENTS
from edge_api.uploads.xml_stream import _iter_zip_xml

SHARED_STRINGS = "xl/sharedStrings.xml"


def _string_items(events: Iterator[tuple]) -> Iterator[str]:
    """The text of each ``<si>``, without the pronunciation hints (``<rPh>``) that Excel keeps beside it."""
    in_item = False
    hint_depth = 0
    parts: list[str] = []
    for event, tag, _attrs, text in events:
        if event == "start":
            if tag == "si":
                in_item = True
                hint_depth = 0
                parts.clear()
            elif tag == "rPh" and in_item:
                hint_depth += 1
        elif tag == "rPh" and hint_depth > 0:
            hint_depth -= 1
        elif tag == "t" and in_item and hint_depth == 0 and text:
            parts.append(text)
        elif tag == "si" and in_item:
            in_item = False
            yield "".join(parts)
            parts.clear()


def read_shared_strings(zf: zipfile.ZipFile, budget: list[int], left_out: LeftOut) -> list[str]:
    """The texts that cells refer to by number."""
    if SHARED_STRINGS not in zf.namelist():
        return []
    events = _iter_zip_xml(
        zf, SHARED_STRINGS, budget, "XLSX", max_elements=MAX_XML_ELEMENTS, text_tags=frozenset({"t"})
    )
    strings: list[str] = []
    for text in _string_items(events):
        if len(text) > MAX_CELL_CHARS:
            left_out.add("Some very long cell values were shortened.")
        strings.append(text[:MAX_CELL_CHARS])
        if len(strings) >= MAX_SHARED_STRINGS:
            left_out.add("Some repeated text values were left out because the workbook is very large.")
            break
    return strings
