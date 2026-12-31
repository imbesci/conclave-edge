from __future__ import annotations

import re
from dataclasses import dataclass, field

from lxml import etree

from edge_api.office.docx_review.reading import (
    _CELL_CHANGES,
    _FORMAT_CHANGES,
    _ONLY_IN_WORD,
    _RUN_CHANGES,
    _SPACE,
    AGENT,
    MAIN,
    _open,
    _places,
    _rows,
    _w,
)
from edge_api.office.office_xml import Package


@dataclass
class Tracked:
    """One change a person can accept or reject: neighbouring pieces by the same author."""

    part: str
    paragraph: etree._Element | None
    place: str
    author: str
    date: str
    key: tuple
    runs: list[etree._Element] = field(default_factory=list)
    marks: list[etree._Element] = field(default_factory=list)
    formats: list[etree._Element] = field(default_factory=list)
    cells: list[etree._Element] = field(default_factory=list)

    def describe(self, number: int) -> dict:
        kinds = {_RUN_CHANGES[r.tag] for r in self.runs}
        before = "".join(
            _raw_text(r, "delText" if r.tag == _w("del") else "t")
            for r in self.runs
            if _RUN_CHANGES[r.tag] == "delete"
        )
        after = "".join(_raw_text(r) for r in self.runs if _RUN_CHANGES[r.tag] == "insert")
        if kinds:
            kind = "replace" if len(kinds) == 2 else kinds.pop()
        elif self.marks:
            kind = _RUN_CHANGES[self.marks[0].tag]
        elif self.cells:
            kind = _CELL_CHANGES[self.cells[0].tag]
            texts = (_raw_text(next(el.iterancestors(_w("tc"))), "t", "delText").strip() for el in self.cells)
            text = " | ".join(x for x in texts if x)
            before, after = (text, "") if kind == "delete" else ("", text)
        else:
            kind = "format"
        return {
            "id": f"c{number}",
            "kind": kind,
            "place": self.place,
            "author": self.author,
            "date": self.date,
            "before": before[:4000],
            "after": after[:4000],
            **self._around(),
        }

    def _around(self) -> dict:
        """The words on either side, so that a change can be read in its sentence."""
        if self.paragraph is None or not self.runs:
            return {"lead": "", "trail": ""}
        lead, trail, seen = "", "", False
        ours = set(self.runs)
        for run in self.paragraph.iter(_w("r")):
            if any(a in ours for a in run.iterancestors()):
                seen = True
                continue
            if any(a.tag in (_w("del"), _w("moveFrom")) for a in run.iterancestors()):
                continue
            text = _raw_text(run)
            if seen:
                trail += text
            else:
                lead += text
        return {"lead": lead[-80:], "trail": trail[:80]}


def _raw_text(node: etree._Element, *tags: str) -> str:
    """The text in ``node``: what is there now (``t``, unless told otherwise), or what was deleted (``delText``)."""
    wanted = {_w(t) for t in tags or ("t",)}
    return "".join(
        (n.text or "") if n.tag in wanted else _SPACE.get(n.tag, "")
        for n in node.iter()
        if isinstance(n.tag, str)
    )


def _parts(package: Package) -> list[tuple[str, str]]:
    names = {"header": "Header", "footer": "Footer", "footnotes": "Footnote", "endnotes": "Endnote"}
    out = [(MAIN, "")]
    for n in sorted(package.names):
        if m := re.fullmatch(r"word/(header|footer|footnotes|endnotes)\d*\.xml", n):
            out.append((n, names[m[1]]))
    return out


def _add_cell_change(out: list[Tracked], el: etree._Element, part: str, where: str, names: dict) -> None:
    """Word marks an inserted or deleted column cell by cell: the cells of one column are one change."""
    cell = next(el.iterancestors(_w("tc")))
    table = next(el.iterancestors(_w("tbl")))
    column = next((n for n, c in enumerate(_rows(next(el.iterancestors(_w("tr"))), "tc")) if c is cell), 0)
    author, date = el.get(_w("author"), ""), el.get(_w("date"), "")
    key = (part, "cell", table, el.tag, column, author, date)
    group = next((t for t in reversed(out) if t.key == key), None)
    if group is None:
        name = next((names[p] for p in cell.iter(_w("p")) if p in names), "Table").split(",")[0]
        group = Tracked(part, None, where or f"{name}, column {column + 1}", author, date, key)
        out.append(group)
    group.cells.append(el)


def _tracked(package: Package) -> list[Tracked]:
    out: list[Tracked] = []
    for part, where in _parts(package):
        root = package.xml(part)
        names = {p.node: p.name for p in _places(root)} if part == MAIN else {}
        move, previous = "", None
        for el in root.iter():
            if el.tag in (_w("moveFromRangeStart"), _w("moveToRangeStart")):
                move = el.get(_w("name"), "")
                continue
            if el.tag in _CELL_CHANGES:
                _add_cell_change(out, el, part, where, names)
                continue
            formatting = el.tag in _FORMAT_CHANGES
            if el.tag not in _RUN_CHANGES and not formatting:
                continue
            outer = el.getparent()
            on_mark = outer.tag in (_w("rPr"), _w("trPr"))
            p = next((a for a in el.iterancestors(_w("p"))), None)
            author, date = el.get(_w("author"), ""), el.get(_w("date"), "")
            place = where or (
                names.get(p, "") if p is not None else "Table row" if outer.tag == _w("trPr") else ""
            )
            kind = (
                "format"
                if formatting
                else "move"
                if el.tag in (_w("moveFrom"), _w("moveTo")) and move
                else "text"
            )
            if kind == "move":
                key = (part, "move", move)
                group = next((t for t in reversed(out) if t.key == key), None)
            else:
                key = (part, kind, p if p is not None else outer, author, date)
                if author.startswith(AGENT):
                    group = next((t for t in reversed(out) if t.key == key), None)
                else:
                    group = out[-1] if out and out[-1].key == key else None
                    if group and kind == "text" and not on_mark and group.runs:
                        group = group if el.getprevious() is previous else None
            if group is None:
                group = Tracked(part, p, place, author, date, key)
                out.append(group)
            if formatting:
                group.formats.append(el)
            elif on_mark:
                group.marks.append(el)
            else:
                group.runs.append(el)
                previous = el
    return out


def read_changes(data: bytes) -> tuple[list[dict], int]:
    """The changes a person can settle here, and how many more are in the file that only Word can settle."""
    package, _root = _open(data)
    return [t.describe(n) for n, t in enumerate(_tracked(package))], _only_in_word(package)


def list_changes(data: bytes) -> list[dict]:
    return read_changes(data)[0]


def _only_in_word(package: Package) -> int:
    return sum(1 for part, _where in _parts(package) for _ in package.xml(part).iter(*_ONLY_IN_WORD))
