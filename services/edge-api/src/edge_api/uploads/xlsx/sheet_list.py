from __future__ import annotations

import zipfile
from pathlib import Path
from typing import NamedTuple

from edge_api.uploads.xml_stream import _iter_zip_xml

WORKBOOK = "xl/workbook.xml"
RELATIONSHIPS = "xl/_rels/workbook.xml.rels"


class SheetPart(NamedTuple):
    name: str
    path: str


def _tags(zf: zipfile.ZipFile, member: str, budget: list[int]):
    for event, tag, attrs, _text in _iter_zip_xml(zf, member, budget, "XLSX", text_tags=frozenset()):
        if event == "start":
            yield tag, attrs


def _relationship_targets(zf: zipfile.ZipFile, budget: list[int]) -> dict[str, str]:
    targets: dict[str, str] = {}
    for tag, attrs in _tags(zf, RELATIONSHIPS, budget):
        if tag == "Relationship":
            relationship_id = attrs.get("Id", "")
            target = attrs.get("Target", "").lstrip("/")
            if relationship_id and target:
                targets[relationship_id] = target if target.startswith("xl/") else f"xl/{target}"
    return targets


def _listed_sheets(zf: zipfile.ZipFile, budget: list[int], members: set[str]) -> tuple[bool, list[SheetPart]]:
    targets = _relationship_targets(zf, budget) if RELATIONSHIPS in members else {}
    date1904 = False
    sheets: list[SheetPart] = []
    for tag, attrs in _tags(zf, WORKBOOK, budget):
        if tag == "workbookPr" and attrs.get("date1904", "").lower() in ("1", "true"):
            date1904 = True
        elif tag == "sheet":
            relationship_id = next((v for k, v in attrs.items() if k.endswith(":id")), "")
            path = targets.get(relationship_id, "")
            if path in members:
                sheets.append(SheetPart(attrs.get("name", "Sheet"), path))
    return date1904, sheets


def read_sheet_list(zf: zipfile.ZipFile, budget: list[int]) -> tuple[bool, list[SheetPart]]:
    """Whether dates count from 1904, and the sheets in the workbook's order. A workbook that lists no sheets still
    gives the ones found in it."""
    members = set(zf.namelist())
    date1904, sheets = _listed_sheets(zf, budget, members) if WORKBOOK in members else (False, [])
    if not sheets:
        found = sorted(m for m in members if m.startswith("xl/worksheets/sheet") and m.endswith(".xml"))
        sheets = [SheetPart(Path(member).stem, member) for member in found]
    if not sheets:
        raise ValueError("XLSX workbook has no worksheets")
    return date1904, sheets
