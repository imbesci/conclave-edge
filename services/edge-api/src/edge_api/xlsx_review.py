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
from datetime import date, datetime, timedelta
from typing import NamedTuple

from lxml import etree

from .office_xml import (
    BAD_ACTION,
    BAD_EDIT,
    GONE,
    OVERLAP,
    SAME,
    VALID_ACTIONS,
    CannotEdit,
    Package,
    applied,
    clean_text,
    edit_str,
    find_spans,
    refuse,
)
from .xlsx_formulas import cell_name, problem, shifted, split_cell, stale_cells

S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
WORKBOOK = "xl/workbook.xml"
STYLES = "xl/styles.xml"
MAX_BLOCKS = 5_000
NEAR_ROWS = 15
_MAX_EXCEL_NUMBER = 1e308


def _s(name: str) -> str:
    return f"{{{S}}}{name}"


@dataclass
class Cell:
    row: int
    col: int
    node: etree._Element
    kind: str  # number | date | text | bool | error | empty: what the cell holds, or what its formula gave
    value: str
    formula: str = ""
    locked: str = ""  # why the formula can't be replaced: an array or a data table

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
    # Array formulas and data tables: the cell that holds the formula, then the first and last row and column it fills.
    blocks: list[tuple[tuple[int, int], int, int, int, int]] = field(default_factory=list)


# ---------------------------------------------------------------- reading
_DATE_IDS = {14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58}


def _is_date_format(code: str) -> bool:
    plain = re.sub(r'"[^"]*"|\\.|\[[^\]]*\]|_.|\*.', "", code.split(";")[0]).lower()
    return bool(re.search(r"[dy]", plain)) and not re.search(r"[#0]", plain.replace(".0", ""))


class Style(NamedTuple):
    dated: bool = False
    locked: bool = True  # on a protected sheet
    text: bool = False  # the cell keeps whatever is typed as text
    percent: bool = False


class Workbook:
    def __init__(self, data: bytes) -> None:
        self.package = Package(data, "XLSX")
        if WORKBOOK not in self.package.names:
            raise CannotEdit("This isn't an Excel workbook that can be changed here.")
        self.root = self.package.xml(WORKBOOK)
        if self.root.tag != _s("workbook"):
            raise CannotEdit("This workbook uses a format that can't be changed here. Save it again as .xlsx in Excel first.")
        props = self.root.find(_s("workbookPr"))
        self.epoch = date(1904, 1, 1) if props is not None and props.get("date1904") in ("1", "true") else date(1899, 12, 30)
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
                targets[rel.get("Id")] = target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"xl/{target}")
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
            out.append(Style(dated, locked, fmt == "49" or code == "@", fmt in ("9", "10") or "%" in re.sub(r'"[^"]*"|\\.', "", code)))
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
                cell.formula, cell.locked = "", "The formula in this cell can't be changed here. Change it in Excel."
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


def _from_serial(v: str, epoch: date) -> str:
    try:
        num = float(v)
        if not math.isfinite(num):
            return ""
        return (epoch + timedelta(days=int(num))).isoformat()
    except (ValueError, OverflowError):
        return ""


def _to_serial(text: str, epoch: date) -> int | None:
    for pattern in ("%Y-%m-%d", "%d %b %Y", "%d %B %Y", "%b %d, %Y", "%B %d, %Y"):
        try:
            days = (datetime.strptime(text.strip(), pattern).date() - epoch).days
            return days if days >= 0 else None
        except ValueError:
            continue
    return None


def _parse_number_raw(text: str) -> tuple[bool, float | None]:
    """``(looks like a number, finite value within Excel's range or None)``."""
    plain = re.sub(r"[,\s$\u20ac\u00a3]", "", text)
    negative = plain.startswith("(") and plain.endswith(")")
    plain = plain[1:-1] if negative else plain
    m = re.fullmatch(r"([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d{1,3})?)(%|x)?", plain)
    if not m:
        return False, None
    value = float(m[1]) / (100 if m[2] == "%" else 1)
    if not math.isfinite(value) or abs(value) >= _MAX_EXCEL_NUMBER:
        return True, None
    return True, (-value if negative else value)


def parse_number(text: str) -> float | None:
    """A typed figure as a number: ``1,250``, ``$4.2``, ``(3.1)``, ``18%``, ``4.8x``."""
    return _parse_number_raw(text)[1]


def list_blocks(data: bytes, near: list[tuple[str, str]] = ()) -> tuple[list[dict], bool]:
    """``([{ref, text, place}], whether some cells were left out)`` for the cells with something in them.

    A large workbook comes with the rows around ``near`` (``(sheet, "C14" or "C14:D20")``) and the top rows of each sheet.
    """
    book = Workbook(data)
    visible = [name for name, (_part, shown) in book.parts.items() if shown]
    cells = [(name, c) for name in visible for c in book.sheet(name).cells.values() if c.text]
    partial = len(cells) > MAX_BLOCKS
    if partial:
        wanted: dict[str, list[tuple[int, int]]] = {}
        for name, where in near:
            ends = [split_cell(x) for x in where.split(":")]
            if ends and all(ends):
                rows = [e[0] for e in ends]
                wanted.setdefault(name, []).append((min(rows) - NEAR_ROWS, max(rows) + NEAR_ROWS))
        cells = [
            (n, c) for n, c in cells if c.row <= (8 if n in wanted or not wanted else 3) or any(a <= c.row <= b for a, b in wanted.get(n, []))
        ][:MAX_BLOCKS]
    return [
        {"ref": f"{n}!{cell_name(c.row, c.col)}", "text": c.text, "place": f"{n}!{cell_name(c.row, c.col)}"} for n, c in cells
    ], partial


# ---------------------------------------------------------------- writing
def _merged(sheet: Sheet) -> list[tuple[int, int, int, int]]:
    out = []
    for m in sheet.root.iter(_s("mergeCell")):
        ends = [split_cell(x) for x in m.get("ref", "").split(":")]
        if len(ends) == 2 and all(ends):
            out.append((*ends[0], *ends[1]))
    return out


def _table_headings(book: Workbook, sheet: Sheet) -> list[tuple[int, int, int]]:
    """``(row, first column, last column)`` of the heading row of every Excel table on the sheet."""
    folder, leaf = sheet.part.rsplit("/", 1)
    rels = f"{folder}/_rels/{leaf}.rels"
    out = []
    for rel in book.package.xml(rels) if rels in book.package.names else ():
        if rel.get("TargetMode") == "External" or not str(rel.get("Type", "")).endswith("/table"):
            continue
        target = rel.get("Target", "")
        part = target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"{folder}/{target}")
        if part in book.package.names:
            table = book.package.xml(part)
            ends = [split_cell(x) for x in table.get("ref", "").split(":")]
            if table.get("headerRowCount", "1") != "0" and len(ends) == 2 and all(ends):
                out.append((ends[0][0], ends[0][1], ends[1][1]))
    return out


def _why_not(book: Workbook, sheet: Sheet, row: int, col: int, cell: Cell | None) -> str:
    """Why this cell can't be changed, or an empty string."""
    if cell is None and sheet.root.find(_s("sheetData")) is None:
        return "This sheet can't be changed here."
    guard = sheet.root.find(_s("sheetProtection"))
    if guard is not None and guard.get("sheet") in ("1", "true") and (cell is None or book.style(cell.node).locked):
        return "This sheet is protected. Unprotect it in Excel first."
    if cell is not None and cell.locked:
        return cell.locked
    if any(a <= row <= c and b <= col <= d and (row, col) != (a, b) for a, b, c, d in _merged(sheet)):
        return "This cell is part of a merged cell. Change the merged cell's first cell instead."
    if any(row == r and a <= col <= b for r, a, b in _table_headings(book, sheet)):
        return "This is a heading of an Excel table, and formulas may use its name. Change it in Excel."
    return ""


# A figure as it would be typed into an empty cell: "1,250", "$4.2", "(3.1)", "18%". Not "00123", a phone number or "4.8x".
_FIGURE_RE = re.compile(r"\(?[+-]?[$\u20ac\u00a3]?(?!0\d)(?:\d{1,3}(?:,\d{3})+|\d{1,15})?(?:\.\d{1,15})?%?\)?")


def _is_figure(cell: Cell, entry: str) -> bool:
    """Whether a figure typed over text is a number now ("TBD" becomes 42.5), or still text (an ID such as "00123")."""
    return bool(_FIGURE_RE.fullmatch(entry)) and not _parse_number_raw(cell.value)[0]


def _unfit(book: Workbook, sheet: Sheet, at: tuple[int, int], cell: Cell | None, entry: str) -> str:
    """Why ``entry`` can't stand in a cell of this kind, or an empty string. Stored as text, it would drop out of every sum."""
    above = sheet.cells.get((at[0] - 1, at[1]))
    like = cell or above  # a new cell gets the format of the one above it
    style, kind = book.style(like.node) if like else Style(), cell.kind if cell else "empty"
    if style.text:
        return ""
    if kind == "date" or (style.dated and (kind != "text" or re.search(r"\d", entry))):
        if _to_serial(entry, book.epoch) is None:
            return "This cell holds a date. Write it like 2026-05-15 or 15 May 2026, so that day and month can't be mixed up."
        return ""
    if kind == "text":
        return ""
    looks_num, parsed = _parse_number_raw(entry)
    if looks_num and parsed is None:
        return "This number is too large for an Excel cell."
    if kind != "number":
        return ""
    if parsed is None:
        return "This cell holds a number. Write a plain figure such as 4200000 or 2.5%, without words or units like m or bps."
    held, percent = parse_number(cell.value), entry.rstrip(" )").endswith("%")
    if percent and not style.percent and held is not None and abs(held) >= 1:
        return "This cell holds a plain number, not a percentage. Write the figure without the % sign."
    if style.percent and not percent and abs(parsed) >= 1 and not (held is not None and abs(held) >= 1):
        return "This cell shows a percentage. Write the figure with a % sign."
    return ""


def _matches(cell: Cell | None, old: str) -> tuple[int, int] | None:
    """Where in the cell's entry the old text is: all of it, or one stretch of a longer text."""
    entry = cell.text if cell else ""
    if not old.strip():
        return (0, 0) if not entry.strip() else None
    if entry.strip() == old.strip():
        return (0, len(entry))
    if cell and not cell.formula and cell.kind in ("number", "date"):
        typed, held = parse_number(old), parse_number(entry)
        same = typed is not None and held is not None and abs(typed - held) <= 1e-9 * max(1.0, abs(held))
        return (0, len(entry)) if same else None
    if cell and cell.value and cell.value.strip() == old.strip():  # the result of a formula, quoted as seen
        return (0, len(entry))
    spans = find_spans(entry, old)
    return spans[0] if len(spans) == 1 else None


def _unshare(sheet: Sheet, si: str) -> None:
    """Give every cell of a shared formula its own copy, so that one of them can change."""
    for cell in sheet.cells.values():
        f = cell.node.find(_s("f"))
        if f is not None and f.get("t") == "shared" and f.get("si") == si:
            if not cell.formula:
                raise CannotEdit("A formula next to this cell can't be read, so the cell can't be changed here.")
            for key in ("t", "si", "ref"):
                f.attrib.pop(key, None)
            f.text = cell.formula[1:]


def _place_cell(sheet: Sheet, row: int, col: int) -> etree._Element:
    """The element for a cell that has none yet, in its right place in the sheet."""
    data = sheet.root.find(_s("sheetData"))
    if data is None:
        raise CannotEdit("This sheet can't be changed here.")
    line = sheet.rows.get(row)
    if line is None:
        line = etree.Element(_s("row"), r=str(row))
        after = max((r for r in sheet.rows if r < row), default=None)
        if after is None:
            data.insert(0, line)
        else:
            sheet.rows[after].addnext(line)
        sheet.rows[row] = line
    line.set("r", str(row))
    line.attrib.pop("spans", None)
    node = etree.Element(_s("c"), r=cell_name(row, col))
    left = [c.node for (r, k), c in sorted(sheet.cells.items()) if r == row and k < col]
    if left:
        left[-1].addnext(node)
    else:
        line.insert(0, node)
    # Look like the cell above: a new figure in a column gets the column's format.
    above = sheet.cells.get((row - 1, col))
    if above is not None and above.node.get("s"):
        node.set("s", above.node.get("s"))
    size = sheet.root.find(_s("dimension"))
    ends = [split_cell(x) for x in (size.get("ref", "") if size is not None else "").split(":")]
    if size is not None and all(ends):
        (r1, c1), (r2, c2) = ends[0], ends[-1]
        size.set("ref", f"{cell_name(min(r1, row), min(c1, col))}:{cell_name(max(r2, row), max(c2, col))}")
    return node


def _write(book: Workbook, node: etree._Element, new: str, was: Cell | None) -> Cell:
    """Put ``new`` in a cell the way typing it would, keeping the cell's kind and format."""
    for child in list(node):
        if child.tag in (_s("f"), _s("v"), _s("is")):
            node.remove(child)
    node.attrib.pop("t", None)
    row, col = split_cell(node.get("r"))
    if new.startswith("="):
        f = etree.Element(_s("f"))
        f.text = new[1:]
        node.insert(0, f)
        return Cell(row, col, node, was.kind if was else "empty", "", new)
    if not new:
        return Cell(row, col, node, "empty", "")
    kind = was.kind if was else "empty"
    number: float | None = None
    style = book.style(node)
    if style.text:
        pass
    elif kind == "date" or style.dated:
        number = _to_serial(new, book.epoch)
    elif kind == "bool" and new.upper() in ("TRUE", "FALSE"):
        node.set("t", "b")
        etree.SubElement(node, _s("v")).text = "1" if new.upper() == "TRUE" else "0"
        return Cell(row, col, node, "bool", new.upper())
    elif kind != "text" or _is_figure(was, new):
        number = parse_number(new)
        if number is not None and kind != "number" and new.rstrip(")").endswith("%") and not style.percent:
            book.show_percent(node)
    if number is not None and math.isfinite(number) and abs(number) < _MAX_EXCEL_NUMBER:
        value = etree.Element(_s("v"))
        value.text = str(int(number)) if abs(number) < 1e15 and float(number).is_integer() else repr(float(number))
        node.insert(0, value)
        return Cell(row, col, node, "date" if kind == "date" else "number", new if kind == "date" else _plain(value.text))
    node.set("t", "inlineStr")
    inline = etree.Element(_s("is"))
    text = etree.SubElement(inline, _s("t"))
    text.text = new
    text.set(_SPACE, "preserve")
    node.insert(0, inline)
    return Cell(row, col, node, "text", new)


def _names(book: Workbook) -> set[str]:
    return {n.get("name", "").upper() for n in book.root.iter(_s("definedName"))}


def _restore_node(node: etree._Element, backup: etree._Element) -> None:
    node.attrib.clear()
    node.attrib.update(backup.attrib)
    node.text, node.tail = backup.text, backup.tail
    for child in list(node):
        node.remove(child)
    for child in backup:
        node.append(child)


def apply_edits(data: bytes, edits: list[dict], comments: list[dict] | None = None, **_kw) -> tuple[bytes, list[dict]]:
    """Write ``edits`` into their cells. ``(new file, outcome per edit)``."""
    book = Workbook(data)
    if book.package.signed:
        raise CannotEdit("This workbook is digitally signed. Changing it would break the signature.")
    names, sheets = _names(book), set(book.parts)
    outcomes: list[dict] = []
    changed: set[tuple[str, int, int]] = set()
    formulas_changed = False
    for e in edits:
        if not isinstance(e, dict):
            outcomes.append(refuse(e, BAD_EDIT))
            continue
        place = ""
        try:
            sheet_name, _, ref = edit_str(e, "ref").rpartition("!")
            sheet_name = sheet_name.strip("'").replace("''", "'") if sheet_name not in book.parts else sheet_name
            at = split_cell(ref)
            if at is None or not book.parts.get(sheet_name, ("", False))[1]:
                outcomes.append(refuse(e, GONE))
                continue
            sheet, place = book.sheet(sheet_name), f"{sheet_name}!{cell_name(*at)}"
            cell = sheet.cells.get(at)
            old, new = edit_str(e, "old"), clean_text(edit_str(e, "new")).strip()
            action = e.get("action")
            if action == "insert_after":
                outcomes.append(refuse(e, "Rows and cells can't be added in between. Add them in Excel.", place))
                continue
            if action is not None and action not in VALID_ACTIONS:
                outcomes.append(refuse(e, BAD_ACTION, place))
                continue
            if (sheet_name, *at) in changed:
                outcomes.append(refuse(e, OVERLAP, place))
                continue
            span = _matches(cell, clean_text(old))
            if span is None:
                outcomes.append(refuse(e, GONE, place))
                continue
            before = cell.text if cell else ""
            entry = before[: span[0]] + new + before[span[1] :] if span != (0, len(before)) else new
            reason = _why_not(book, sheet, *at, cell)
            if not reason and entry == before:
                reason = SAME
            if not reason and len(entry) > 32_000:
                reason = "The new text is longer than a cell can hold."
            if not reason and entry.startswith("="):
                reason = problem(entry, sheets, names)
            if not reason and entry and not entry.startswith("="):
                reason = _unfit(book, sheet, at, cell, entry)
            if reason:
                outcomes.append(refuse(e, reason, place))
                continue
            if cell is not None:
                f = cell.node.find(_s("f"))
                if f is not None and f.get("t") == "shared":
                    _unshare(sheet, f.get("si"))
            had_row = at[0] in sheet.rows
            backup = copy.deepcopy(cell.node) if cell is not None else None
            node = cell.node if cell is not None else _place_cell(sheet, *at)
            try:
                written = _write(book, node, entry, cell)
            except Exception:
                if backup is not None:
                    _restore_node(node, backup)
                else:
                    parent = node.getparent()
                    if parent is not None:
                        parent.remove(node)
                    if not had_row and at[0] in sheet.rows:
                        line = sheet.rows.pop(at[0])
                        if line.getparent() is not None:
                            line.getparent().remove(line)
                raise
            sheet.cells[at] = written
            formulas_changed |= bool(cell and cell.formula) or entry.startswith("=")
            changed.add((sheet_name, *at))
            book.package.touch(sheet.part)
            outcomes.append(applied(e, place, _shown(cell), entry))
        except (CannotEdit, ValueError, OverflowError, TypeError, KeyError, IndexError) as exc:
            outcomes.append(refuse(e, str(exc) or "This edit couldn't be applied.", place))
    if changed:
        _clear_results(book, changed)
        _recalculate_on_open(book)
        if formulas_changed:
            book.package.drop("xl/calcChain.xml")
    return (book.package.save() if changed else data), outcomes


def _shown(cell: Cell | None) -> str:
    """A cell for the list of changes: a formula with the figure it gave."""
    if cell is None:
        return ""
    return f"{cell.formula} (gave {cell.value})" if cell.formula and cell.value else cell.text


def _clear_results(book: Workbook, changed: set[tuple[str, int, int]]) -> None:
    formulas = {}
    for name in book.parts:
        sheet = book.sheet(name)
        formulas |= {(name, r, c): cell.formula for (r, c), cell in sheet.cells.items() if cell.formula or cell.locked}
        for at, top, left, bottom, right in sheet.blocks:  # the cells an array formula fills depend on what it reads
            for r, c in sheet.cells:
                if top <= r <= bottom and left <= c <= right:
                    formulas[(name, r, c)] = sheet.cells[at].formula
    for name, r, c in stale_cells(formulas, changed) - changed:
        sheet = book.sheet(name)
        for v in sheet.cells[(r, c)].node.findall(_s("v")):
            v.getparent().remove(v)
            book.package.touch(sheet.part)
        if sheet.cells[(r, c)].node.get("t") in ("str", "e", "b"):
            del sheet.cells[(r, c)].node.attrib["t"]


def _recalculate_on_open(book: Workbook) -> None:
    calc = book.root.find(_s("calcPr"))
    if calc is None:
        calc = etree.Element(_s("calcPr"))
        before = {_s(n) for n in (
            "fileVersion", "fileSharing", "workbookPr", "workbookProtection", "bookViews", "sheets", "functionGroups",
            "externalReferences", "definedNames",
        )}  # fmt: skip
        last = [n for n in book.root if n.tag in before]
        if last:
            last[-1].addnext(calc)
        else:
            book.root.append(calc)
    calc.set("fullCalcOnLoad", "1")
    book.package.touch(WORKBOOK)
