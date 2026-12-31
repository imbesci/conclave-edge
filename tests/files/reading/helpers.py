"""Audit regression tests for area `files` (edge-api and chat-adapter)."""

from __future__ import annotations

import io
import zipfile
from xml.etree import ElementTree as ET

import openpyxl

_SS_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def _wb_bytes(wb: openpyxl.Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _rows_wb(title: str, rows: list[list]) -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = title
    for row in rows:
        ws.append(row)
    return wb


def _with_cached(
    source: bytes | openpyxl.Workbook,
    cached: dict[str, object],
    sheet_xml_path: str = "xl/worksheets/sheet1.xml",
) -> bytes:
    """Inject cached formula values/errors into an XLSX worksheet (openpyxl writes formulas without cached <v>)."""
    data = _wb_bytes(source) if isinstance(source, openpyxl.Workbook) else source
    out = io.BytesIO()
    ET.register_namespace("", _SS_NS)
    with (
        zipfile.ZipFile(io.BytesIO(data), "r") as zin,
        zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout,
    ):
        for item in zin.infolist():
            raw = zin.read(item.filename)
            if item.filename == sheet_xml_path:
                root = ET.fromstring(raw)
                for cell in root.iter(f"{{{_SS_NS}}}c"):
                    ref = cell.attrib.get("r", "")
                    if ref in cached:
                        val_str = str(cached[ref])
                        if val_str.startswith("#"):
                            cell.attrib["t"] = "e"
                        v_el = cell.find(f"{{{_SS_NS}}}v")
                        if v_el is None:
                            v_el = ET.SubElement(cell, f"{{{_SS_NS}}}v")
                        v_el.text = val_str
                raw = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, raw)
    return out.getvalue()


def _all_text(parsed) -> str:
    return "\n".join(c["text"] for c in parsed.chunks)
