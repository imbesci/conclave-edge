from __future__ import annotations

import copy
import math

from lxml import etree

from edge_api.office.office_xml import (
    BAD_ACTION,
    BAD_EDIT,
    GONE,
    OVERLAP,
    SAME,
    VALID_ACTIONS,
    CannotEdit,
    applied,
    clean_text,
    edit_str,
    refuse,
)
from edge_api.office.xlsx_formulas import cell_name, problem, split_cell, stale_cells
from edge_api.office.xlsx_review.listing import _why_not
from edge_api.office.xlsx_review.matching import _is_figure, _matches, _unfit
from edge_api.office.xlsx_review.numbers import _MAX_EXCEL_NUMBER, _to_serial, parse_number
from edge_api.office.xlsx_review.workbook import _SPACE, WORKBOOK, Cell, Sheet, Workbook, _plain, _s


def _unshare(sheet: Sheet, si: str) -> None:
    """Give every cell of a shared formula its own copy, so that one of them can change."""
    for cell in sheet.cells.values():
        f = cell.node.find(_s("f"))
        if f is not None and f.get("t") == "shared" and f.get("si") == si:
            if not cell.formula:
                raise CannotEdit(
                    "A formula next to this cell can't be read, so the cell can't be changed here."
                )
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
        value.text = (
            str(int(number)) if abs(number) < 1e15 and float(number).is_integer() else repr(float(number))
        )
        node.insert(0, value)
        return Cell(
            row,
            col,
            node,
            "date" if kind == "date" else "number",
            new if kind == "date" else _plain(value.text),
        )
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


def apply_edits(
    data: bytes, edits: list[dict], comments: list[dict] | None = None, **_kw
) -> tuple[bytes, list[dict]]:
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
            sheet_name = (
                sheet_name.strip("'").replace("''", "'") if sheet_name not in book.parts else sheet_name
            )
            at = split_cell(ref)
            if at is None or not book.parts.get(sheet_name, ("", False))[1]:
                outcomes.append(refuse(e, GONE))
                continue
            sheet, place = book.sheet(sheet_name), f"{sheet_name}!{cell_name(*at)}"
            cell = sheet.cells.get(at)
            old, new = edit_str(e, "old"), clean_text(edit_str(e, "new")).strip()
            action = e.get("action")
            if action == "insert_after":
                outcomes.append(
                    refuse(e, "Rows and cells can't be added in between. Add them in Excel.", place)
                )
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
        formulas |= {
            (name, r, c): cell.formula for (r, c), cell in sheet.cells.items() if cell.formula or cell.locked
        }
        for at, top, left, bottom, right in sheet.blocks:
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
        before = {
            _s(n)
            for n in (
                "fileVersion",
                "fileSharing",
                "workbookPr",
                "workbookProtection",
                "bookViews",
                "sheets",
                "functionGroups",
                "externalReferences",
                "definedNames",
            )
        }
        last = [n for n in book.root if n.tag in before]
        if last:
            last[-1].addnext(calc)
        else:
            book.root.append(calc)
    calc.set("fullCalcOnLoad", "1")
    book.package.touch(WORKBOOK)
