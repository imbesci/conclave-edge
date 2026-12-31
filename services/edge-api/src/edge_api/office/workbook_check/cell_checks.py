from __future__ import annotations

from collections import defaultdict

from edge_api.office.workbook_check.cells import _coord, _strip_strings
from edge_api.office.workbook_check.cycles import CycleFinder
from edge_api.office.workbook_check.findings import FindingList
from edge_api.office.workbook_check.limits import _EXT_LINK_RE, EXCEL_ERRORS, MAX_RANGE_EXPAND
from edge_api.office.workbook_check.workbook import Workbook

type Place = tuple[str, int, int]

_MOST_SHOWN = 6


def check_error_values(book: Workbook, findings: FindingList) -> None:
    for sheet in book.sheets.values():
        for cell, value in sheet.shown.items():
            error = value.strip().upper() if isinstance(value, str) else ""
            if error in EXCEL_ERRORS:
                label = _coord(*cell)
                verb = "evaluates to" if cell in sheet.formulas else "contains error"
                findings.add("error_value", "high", sheet.name, label, f"{label} {verb} {error}.")


def check_external_links(book: Workbook, findings: FindingList) -> None:
    has_found = False
    for sheet, cell, formula in book.formulas():
        link = _EXT_LINK_RE.search(_strip_strings(formula))
        if link:
            has_found = True
            label = _coord(*cell)
            target = link.group(0).rstrip("!")
            message = f"{label} links to another workbook ({target}), so its value can go stale or break."
            findings.add("external_link", "high", sheet.name, label, message)
    if book.has_external_links and not has_found:
        first_sheet = next(iter(book.sheets), "")
        message = "This workbook contains external links to another workbook."
        findings.add("external_link", "high", first_sheet, "", message)


def _links_between_formulas(book: Workbook) -> dict[Place, set[Place]]:
    links: dict[Place, set[Place]] = defaultdict(set)
    for sheet, cell, _formula in book.formulas():
        used = links[(sheet.name, *cell)]
        for ref in book.references(sheet.name, cell):
            if ref.size > MAX_RANGE_EXPAND:
                continue
            formulas = book.sheets[ref.sheet].formulas
            for row in range(ref.first_row, ref.last_row + 1):
                for col in range(ref.first_col, ref.last_col + 1):
                    if (row, col) in formulas:
                        used.add((ref.sheet, row, col))
    return links


def check_circular_references(book: Workbook, findings: FindingList) -> set[Place]:
    """Returns the cells that are part of a circle: their value cannot be worked out."""
    circular: set[Place] = set()
    sheet_names = book.sheet_names
    for cycle in CycleFinder(_links_between_formulas(book)).find():
        circular.update(cycle)
        cycle.sort(key=lambda place: (sheet_names.index(place[0]), *place[1:]))
        sheet, *cell = cycle[0]
        label = _coord(*cell)
        if len(cycle) == 1:
            message = f"{label} references itself in a circular formula."
        else:
            path = " -> ".join(
                _coord(row, col) if name == sheet else f"{name}!{_coord(row, col)}"
                for name, row, col in cycle[:_MOST_SHOWN]
            )
            more = " -> ..." if len(cycle) > _MOST_SHOWN else ""
            message = f"{label} is part of a circular reference ({path}{more})."
        findings.add("circular_reference", "high", sheet, label, message)
    return circular
