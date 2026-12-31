from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

from edge_api.uploads.archives import opened_ooxml
from edge_api.uploads.left_out import LeftOut, file_details
from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED, MAX_SHEETS, MAX_XML_ELEMENTS
from edge_api.uploads.sections import _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_ooxml_sensitivity_labels
from edge_api.uploads.xlsx.cells import CellReader, CellValues
from edge_api.uploads.xlsx.comments import read_comments
from edge_api.uploads.xlsx.formats import _read_xlsx_styles
from edge_api.uploads.xlsx.row_chunks import RowChunks
from edge_api.uploads.xlsx.shared_strings import read_shared_strings
from edge_api.uploads.xlsx.sheet_list import SheetPart, read_sheet_list
from edge_api.uploads.xlsx.sheet_rows import SheetReader
from edge_api.uploads.xml_stream import _iter_zip_xml


def _read_sheets(
    zf: zipfile.ZipFile, budget: list[int], sheets: list[SheetPart], values: CellValues, sink: _SectionSink
) -> tuple[list[str], int]:
    """Read the sheets until the file reaches its limit on sections: their names, and how many rows were read."""
    left_out = values.left_out
    names: list[str] = []
    rows = 0
    for number, (name, path) in enumerate(sheets, start=1):
        names.append(name)
        if sink.capped:
            break
        reader = SheetReader(name, CellReader(values), RowChunks(number, name, sink, left_out), left_out)
        reader.read(
            _iter_zip_xml(
                zf,
                path,
                budget,
                "XLSX",
                max_elements=MAX_XML_ELEMENTS,
                text_tags=frozenset({"t", "v", "f"}),
            )
        )
        rows += reader.row_count
        if sink.capped:
            left_out.add(f"Only the first {sink.max_sections:,} sections were read.")
            break
    return names, rows


def _stream_xlsx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    """Streaming XLSX parser: handles up to 50,000 rows per sheet with exact cell positions and O(1) XML RAM."""
    budget = [MAX_OOXML_UNCOMPRESSED]
    left_out = LeftOut()
    with opened_ooxml(source, "XLSX") as zf:
        formats = _read_xlsx_styles(zf, budget) if "xl/styles.xml" in zf.namelist() else {}
        strings = read_shared_strings(zf, budget, left_out)
        date1904, sheets = read_sheet_list(zf, budget)
        if len(sheets) > MAX_SHEETS:
            left_out.add(f"Only the first {MAX_SHEETS} of {len(sheets)} sheets were read.")
        values = CellValues(strings, formats, date1904, left_out)
        names, rows = _read_sheets(zf, budget, sheets[:MAX_SHEETS], values, sink)
        read_comments(zf, budget, sink, left_out, pages_read=len(names) or 1)
        labels = _extract_ooxml_sensitivity_labels(zf, budget, "XLSX")
        return (
            len(names),
            file_details({"sheets": names, "rows": rows}, sink, left_out, labels),
            left_out.notice,
        )
