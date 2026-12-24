"""Write a calculator's workbook, laid out by core as cells, to an .xlsx file."""

from __future__ import annotations

import io
import zipfile
from typing import Any
from xml.etree import ElementTree as ET

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from .excel_common import ALIGN_TOP_LEFT as _LEFT
from .excel_common import ALIGN_TOP_RIGHT as _RIGHT
from .excel_common import ALIGN_TOP_WRAP as _WRAP
from .excel_common import (
    FONT_BODY,
    FONT_BOLD,
    FONT_FAMILY,
    FONT_INPUT,
    FONT_SUB,
    FONT_TITLE,
    INPUT_FILL,
    clean_excel_text,
    write_text_cell,
)
from .excel_common import HEAD_UNDERLINE as _LINE
from .excel_common import SUB_INK as _GREY

NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"

# Blue on pale yellow is the usual sign for a number that is meant to be changed.
_STYLES: dict[str, dict[str, Any]] = {
    "title": {"font": FONT_TITLE},
    "head": {"font": FONT_BOLD, "border": _LINE, "alignment": Alignment(wrap_text=True, vertical="bottom")},
    "group": {"font": Font(name=FONT_FAMILY, size=10, bold=True, color=_GREY)},
    "label": {"font": FONT_BODY, "alignment": _LEFT},
    "input": {"font": FONT_INPUT, "fill": INPUT_FILL, "alignment": Alignment(vertical="top")},
    "value": {"font": FONT_BODY, "alignment": _RIGHT},
    "result": {"font": FONT_BOLD, "alignment": _RIGHT},
    "helper": {"font": FONT_SUB},
    "note": {"font": FONT_SUB, "alignment": Alignment(vertical="top")},
    "text": {"font": FONT_BODY, "alignment": _WRAP},
}


def render(plan: dict[str, Any]) -> bytes:
    """The file for a plan. Text stays text even when it starts like a formula, and formulas carry their current values."""
    book = Workbook()
    book.remove(book.active)
    book.properties.creator = "Conclave"
    book.properties.title = clean_excel_text(plan["title"], max_len=200)
    book.calculation.fullCalcOnLoad = True
    known: list[dict[str, Any]] = []
    for sheet in plan["sheets"]:
        ws = book.create_sheet(sheet["name"])
        ws.sheet_view.showGridLines = False
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        for k, width in enumerate(sheet["widths"], 1):
            ws.column_dimensions[get_column_letter(k)].width = width
        if sheet["freeze"]:
            ws.freeze_panes = sheet["freeze"]
        values: dict[str, Any] = {}
        for row, col, kind, content, value, style, number_format in sheet["cells"]:
            cell = ws.cell(row=row, column=col)
            if kind == "f":
                cell.value = f"={content}"
                values[cell.coordinate] = value
            elif kind == "s":
                # A label that starts with = or + is somebody's text, never something to run.
                write_text_cell(cell, content, quote_prefix=True)
            else:
                cell.value = content
            for name, setting in _STYLES.get(style, {}).items():
                setattr(cell, name, setting)
            if number_format:
                cell.number_format = " ".join(clean_excel_text(number_format, max_len=120).split())
        for row, col, choices in sheet["lists"]:
            rule = DataValidation(type="list", formula1=choices if "!" in choices else f'"{choices}"', allow_blank=False)
            ws.add_data_validation(rule)
            rule.add(ws.cell(row=row, column=col))
        known.append(values)
    out = io.BytesIO()
    book.save(out)
    return _with_values(out.getvalue(), known)


def _with_values(data: bytes, known: list[dict[str, Any]]) -> bytes:
    """Put the worked-out value next to each formula, for viewers that show a workbook without recalculating it."""
    ET.register_namespace("", NS)
    source, out = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for name in source.namelist():
            part = source.read(name)
            if name.startswith("xl/worksheets/sheet") and name.endswith(".xml"):
                values = known[int(name.removeprefix("xl/worksheets/sheet").removesuffix(".xml")) - 1]
                part = _fill(part, values)
            target.writestr(name, part)
    return out.getvalue()


def _fill(part: bytes, values: dict[str, Any]) -> bytes:
    root = ET.fromstring(part)
    for cell in root.iter(f"{{{NS}}}c"):
        if cell.find(f"{{{NS}}}f") is None:
            continue
        shown = cell.find(f"{{{NS}}}v")
        if shown is None:
            shown = ET.SubElement(cell, f"{{{NS}}}v")
        value = values.get(cell.get("r", ""))
        cell.attrib.pop("t", None)
        if isinstance(value, bool):
            cell.set("t", "b")
            shown.text = "1" if value else "0"
        elif isinstance(value, (int, float)):
            shown.text = repr(value)
        elif isinstance(value, str):
            cell.set("t", "str")
            shown.text = value
        else:
            cell.set("t", "e")
            shown.text = "#N/A"
    return ET.tostring(root, encoding="UTF-8", xml_declaration=True)
