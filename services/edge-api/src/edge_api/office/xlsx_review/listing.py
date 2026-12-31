from __future__ import annotations

import posixpath

from edge_api.office.xlsx_formulas import cell_name, split_cell
from edge_api.office.xlsx_review.workbook import MAX_BLOCKS, NEAR_ROWS, Cell, Sheet, Workbook, _s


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
            (n, c)
            for n, c in cells
            if c.row <= (8 if n in wanted or not wanted else 3)
            or any(a <= c.row <= b for a, b in wanted.get(n, []))
        ][:MAX_BLOCKS]
    return [
        {"ref": f"{n}!{cell_name(c.row, c.col)}", "text": c.text, "place": f"{n}!{cell_name(c.row, c.col)}"}
        for n, c in cells
    ], partial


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
    if (
        guard is not None
        and guard.get("sheet") in ("1", "true")
        and (cell is None or book.style(cell.node).locked)
    ):
        return "This sheet is protected. Unprotect it in Excel first."
    if cell is not None and cell.locked:
        return cell.locked
    if any(a <= row <= c and b <= col <= d and (row, col) != (a, b) for a, b, c, d in _merged(sheet)):
        return "This cell is part of a merged cell. Change the merged cell's first cell instead."
    if any(row == r and a <= col <= b for r, a, b in _table_headings(book, sheet)):
        return "This is a heading of an Excel table, and formulas may use its name. Change it in Excel."
    return ""
