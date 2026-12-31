from __future__ import annotations

import re
import zipfile

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.sections import _pack_chunks, _SectionSink
from edge_api.uploads.xml_stream import _iter_zip_xml


def _comment_lines(zf: zipfile.ZipFile, member: str, budget: list[int]) -> list[str]:
    lines: list[str] = []
    parts: list[str] = []
    for event, tag, _attrs, text in _iter_zip_xml(zf, member, budget, "XLSX", text_tags=frozenset({"t"})):
        if event == "end" and tag == "t" and text:
            parts.append(text)
        elif event == "end" and tag == "comment":
            line = re.sub(r"\s+", " ", "".join(parts)).strip()
            parts.clear()
            if line:
                lines.append(line)
    return lines


def read_comments(
    zf: zipfile.ZipFile, budget: list[int], sink: _SectionSink, left_out: LeftOut, pages_read: int
) -> None:
    members = sorted(m for m in zf.namelist() if m.startswith("xl/comments") and m.endswith(".xml"))
    for member in members:
        if sink.capped:
            break
        text = "\n".join(_comment_lines(zf, member, budget))
        for chunk in _pack_chunks(text, page=1, heading="Workbook Comments"):
            if not sink.add(chunk, pages_read=pages_read):
                left_out.add()
                break
