from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

from edge_api.uploads.archives import opened_ooxml
from edge_api.uploads.docx.body import BodyReader
from edge_api.uploads.docx.other_parts import read_notes, read_plain_part
from edge_api.uploads.docx.section_writer import SectionWriter
from edge_api.uploads.left_out import LeftOut, file_details
from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED
from edge_api.uploads.sections import _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_ooxml_sensitivity_labels
from edge_api.uploads.xml_stream import _iter_zip_xml

DOCUMENT = "word/document.xml"
COMMENTS = "word/comments.xml"
NOTES = (("footnoteReference", "Footnotes"), ("endnoteReference", "Endnotes"))


def _write_notes(
    zf: zipfile.ZipFile, budget: list[int], writer: SectionWriter, references: dict[str, list[str]]
) -> None:
    for kind, heading in NOTES:
        member = f"word/{heading.lower()}.xml"
        if references[kind] and member in zf.namelist() and not writer.is_full:
            writer.heading = heading
            for line in read_notes(zf, member, budget, heading[:-1], references[kind]):
                writer.add(line)
            writer.flush()


def _write_headers_footers_and_comments(
    zf: zipfile.ZipFile, budget: list[int], writer: SectionWriter
) -> None:
    for member in sorted(set(zf.namelist())):
        is_header = member.startswith("word/header")
        is_footer = member.startswith("word/footer")
        if not (member == COMMENTS or ((is_header or is_footer) and member.endswith(".xml"))):
            continue
        if writer.is_full:
            break
        writer.heading = "Comments" if member == COMMENTS else "Header" if "header" in member else "Footer"
        for line in read_plain_part(zf, budget, member):
            writer.add(line)
        writer.flush()


def _stream_docx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    """Streaming DOCX parser supporting w:sdt content controls, nested tables, <w:tab/>, and mc:Fallback dedup."""
    budget = [MAX_OOXML_UNCOMPRESSED]
    left_out = LeftOut()
    writer = SectionWriter(sink, left_out)
    body = BodyReader(writer, left_out)
    with opened_ooxml(source, "DOCX") as zf:
        if DOCUMENT not in zf.namelist():
            raise ValueError("DOCX archive is missing word/document.xml")
        body.read(_iter_zip_xml(zf, DOCUMENT, budget, "DOCX", text_tags=frozenset({"t"})))
        _write_notes(zf, budget, writer, body.note_references)
        _write_headers_footers_and_comments(zf, budget, writer)
        if sink.capped:
            left_out.add(f"Only the first {sink.max_sections:,} sections were read.")
        labels = _extract_ooxml_sensitivity_labels(zf, budget, "DOCX")
        counts = {"paragraphs": body.paragraphs, "tables": body.tables.count}
        return writer.page, file_details(counts, sink, left_out, labels), left_out.notice
