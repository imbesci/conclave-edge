"""Excel workbooks: list their cells, and write edits into single cells.

Only the changed cells, their sheet's bookkeeping and the results that depended on them are touched. Formats, column
widths, charts, names and every other part of the workbook stay as they were. Results that depended on a changed cell are
cleared, never left showing the old figure: Excel and the viewer work them out again when the file is opened.
"""

from __future__ import annotations

import copy
import math
import posixpath
import re
from dataclasses import dataclass, field
from datetime import date
from typing import NamedTuple

from lxml import etree

from edge_api.office.office_xml import CannotEdit, Package
from edge_api.office.xlsx_formulas import cell_name, shifted, split_cell
from edge_api.office.xlsx_review.numbers import _from_serial

S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


_SPACE = "{http://www.w3.org/XML/1998/namespace}space"


WORKBOOK = "xl/workbook.xml"


STYLES = "xl/styles.xml"


MAX_BLOCKS = 5_000


NEAR_ROWS = 15


def _s(name: str) -> str:
    return f"{{{S}}}{name}"


@dataclass
class Cell:
    row: int
    col: int
    node: etree._Element
    kind: str
    value: str
    formula: str = ""
    locked: str = ""

    @property
    def text(self) -> str:
        return self.formula or self.value


@dataclass
class Sheet:
    name: str
    part: str
    root: etree._Element
    cells: dict[tuple[int, int], Cell] = field(default_factory=dict)
    rows: dict[int, etree._Element] = field(default_factory=dict)
    blocks: list[tuple[tuple[int, int], int, int, int, int]] = field(default_factory=list)


_DATE_IDS = {14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58}


def _is_date_format(code: str) -> bool:
    plain = re.sub(r'"[^"]*"|\\.|\[[^\]]*\]|_.|\*.', "", code.split(";")[0]).lower()
    return bool(re.search(r"[dy]", plain)) and not re.search(r"[#0]", plain.replace(".0", ""))


class Style(NamedTuple):
    dated: bool = False
    locked: bool = True
    text: bool = False
    percent: bool = False


class Workbook:
    def __init__(self, data: bytes) -> None:
        self.package = Package(data, "XLSX")
        if WORKBOOK not in self.package.names:
            raise CannotEdit("This isn't an Excel workbook that can be changed here.")
        self.root = self.package.xml(WORKBOOK)
        if self.root.tag != _s("workbook"):
            raise CannotEdit(
                "This workbook uses a format that can't be changed here. Save it again as .xlsx in Excel first."
            )
        props = self.root.find(_s("workbookPr"))
        self.epoch = (
            date(1904, 1, 1)
            if props is not None and props.get("date1904") in ("1", "true")
            else date(1899, 12, 30)
        )
        self._strings = self._shared_strings()
        self._formats = self._cell_formats()
        self._sheets: dict[str, Sheet] = {}
        self.parts = self._sheet_parts()

    def _sheet_parts(self) -> dict[str, tuple[str, bool]]:
        """``{sheet name: (part, visible)}`` in the workbook's order."""
        rels = "xl/_rels/workbook.xml.rels"
        targets = {}
        for rel in self.package.xml(rels) if rels in self.package.names else ():
            target = rel.get("Target", "")
            if rel.get("TargetMode") != "External" and str(rel.get("Type", "")).endswith("/worksheet"):
                targets[rel.get("Id")] = (
                    target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"xl/{target}")
                )
        out = {}
        for el in self.root.iter(_s("sheet")):
            part = targets.get(el.get(f"{{{_R}}}id"))
            if part in self.package.names:
                out[el.get("name", "")] = (part, el.get("state", "visible") == "visible")
        return out

    def _shared_strings(self) -> list[str]:
        name = "xl/sharedStrings.xml"
        if name not in self.package.names:
            return []
        return [_string(si) for si in self.package.xml(name).iter(_s("si"))]

    def _cell_formats(self) -> list[Style]:
        if STYLES not in self.package.names:
            return []
        root = self.package.xml(STYLES)
        codes = {n.get("numFmtId"): n.get("formatCode", "") for n in root.iter(_s("numFmt"))}
        xfs = root.find(_s("cellXfs"))
        out = []
        for xf in xfs if xfs is not None else ():
            fmt = xf.get("numFmtId", "0")
            code = codes.get(fmt, "")
            dated = _is_date_format(code) if code else fmt.isdigit() and int(fmt) in _DATE_IDS
            guard = xf.find(_s("protection"))
            locked = guard is None or guard.get("locked") not in ("0", "false")
            out.append(
                Style(
                    dated,
                    locked,
                    fmt == "49" or code == "@",
                    fmt in ("9", "10") or "%" in re.sub(r'"[^"]*"|\\.', "", code),
                )
            )
        return out

    def style(self, node: etree._Element) -> Style:
        i = node.get("s", "0")
        return self._formats[int(i)] if i.isdigit() and int(i) < len(self._formats) else Style()

    def show_percent(self, node: etree._Element) -> None:
        """Give a cell the look of a percentage, as Excel does when one is typed into it."""
        i, xfs = node.get("s", "0"), None
        if STYLES in self.package.names:
            xfs = self.package.xml(STYLES).find(_s("cellXfs"))
        if xfs is None or not i.isdigit() or int(i) >= len(xfs) or len(xfs) != len(self._formats):
            return
        xf = copy.deepcopy(xfs[int(i)])
        xf.set("numFmtId", "10")
        xf.set("applyNumberFormat", "1")
        xfs.append(xf)
        xfs.set("count", str(len(xfs)))
        node.set("s", str(len(xfs) - 1))
        self._formats.append(self._formats[int(i)]._replace(percent=True))
        self.package.touch(STYLES)

    def sheet(self, name: str) -> Sheet:
        if name not in self._sheets:
            part, _visible = self.parts[name]
            sheet = Sheet(name, part, self.package.xml(part))
            self._read(sheet)
            self._sheets[name] = sheet
        return self._sheets[name]

    def _read(self, sheet: Sheet) -> None:
        shared: dict[str, tuple[str, str]] = {}
        later: list[tuple[Cell, str]] = []
        data = sheet.root.find(_s("sheetData"))
        row_no = 0
        for row in data if data is not None else ():
            if row.tag != _s("row"):
                continue
            row_no = int(row.get("r")) if (row.get("r") or "").isdigit() else row_no + 1
            sheet.rows[row_no] = row
            col = 0
            for node in row:
                if node.tag != _s("c"):
                    continue
                at = split_cell(node.get("r") or "")
                col = at[1] if at else col + 1
                node.set("r", cell_name(row_no, col))
                cell = self._cell(row_no, col, node)
                sheet.cells[(row_no, col)] = cell
                f = node.find(_s("f"))
                if f is not None:
                    kind, text = f.get("t", "normal"), f.text or ""
                    if kind == "shared" and f.get("si") is not None:
                        if text:
                            shared[f.get("si")] = (f"={text}", node.get("r"))
                            cell.formula = f"={text}"
                        else:
                            later.append((cell, f.get("si")))
                    else:
                        cell.formula = f"={text}" if text else ""
                        if kind in ("array", "dataTable"):
                            sheet.blocks.append(((row_no, col), *_range(f.get("ref", ""), (row_no, col))))
        for cell, si in later:
            try:
                cell.formula = shifted(shared[si][0], shared[si][1], cell_name(cell.row, cell.col))
            except (KeyError, ValueError):
                cell.formula, cell.locked = (
                    "",
                    "The formula in this cell can't be changed here. Change it in Excel.",
                )
        for _at, top, left, bottom, right in sheet.blocks:
            for (r, c), cell in sheet.cells.items():
                if top <= r <= bottom and left <= c <= right:
                    cell.locked = "This cell is part of an array formula or a data table. Change it in Excel."

    def _cell(self, row: int, col: int, node: etree._Element) -> Cell:
        kind, v = node.get("t", "n"), node.findtext(_s("v")) or ""
        if kind == "s":
            text = self._strings[int(v)] if v.isdigit() and int(v) < len(self._strings) else ""
            return Cell(row, col, node, "text", text)
        if kind == "inlineStr":
            inline = node.find(_s("is"))
            return Cell(row, col, node, "text", _string(inline) if inline is not None else "")
        if kind == "str":
            return Cell(row, col, node, "text", v)
        if kind == "b":
            return Cell(row, col, node, "bool", "TRUE" if v in ("1", "true") else "FALSE")
        if kind == "e":
            return Cell(row, col, node, "error", v)
        if not v:
            return Cell(row, col, node, "date" if self.style(node).dated else "empty", "")
        if kind == "d":
            return Cell(row, col, node, "date", v[:10])
        if self.style(node).dated and (day := _from_serial(v, self.epoch)):
            return Cell(row, col, node, "date", day)
        return Cell(row, col, node, "number", _plain(v))


def _range(ref: str, default: tuple[int, int]) -> tuple[int, int, int, int]:
    ends = [split_cell(x) or default for x in ref.split(":")]
    return (*ends[0], *ends[-1])


def _string(si: etree._Element) -> str:
    """The text of a string, without the reading aids some languages carry."""
    return "".join(t.text or "" for t in si.iter(_s("t")) if t.getparent().tag != _s("rPh"))


def _plain(v: str) -> str:
    """A number the way a person would type it: files hold 0.18 as 0.17999999999999999."""
    try:
        num = float(v)
        return format(num, ".15g") if math.isfinite(num) else v
    except ValueError:
        return v
