"""Word documents: list their paragraphs, write edits as tracked changes with comments, and accept or reject changes.

Everything the edits don't touch stays as it was: runs are split only where a change starts or ends and keep their
formatting, and footnote marks, pictures and fields inside a changed stretch stay in place. Paragraph references follow
the document's own order: ``p12`` is the thirteenth block of the body, ``t12r0c1p0`` a paragraph in a cell of the table
that is the thirteenth block.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass

from lxml import etree

from edge_api.office.office_xml import CannotEdit, Package

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"


_RID = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


MAIN = "word/document.xml"


COMMENTS = "word/comments.xml"


AGENT = "Conclave agent"


def _w(name: str) -> str:
    return f"{{{W}}}{name}"


_CONTAINERS = {
    _w(n)
    for n in (
        "hyperlink",
        "smartTag",
        "sdt",
        "sdtContent",
        "customXml",
        "fldSimple",
        "dir",
        "bdo",
        "ins",
        "moveTo",
    )
}


_SPACE = {_w("tab"): "\t", _w("br"): "\n", _w("cr"): "\n", _w("noBreakHyphen"): "-"}


_TEXTUAL = {_w("t"), _w("softHyphen"), _w("lastRenderedPageBreak"), *_SPACE}


_RUN_CHANGES = {_w("ins"): "insert", _w("del"): "delete", _w("moveTo"): "insert", _w("moveFrom"): "delete"}


_FORMAT_CHANGES = {
    _w(n)
    for n in (
        "rPrChange",
        "pPrChange",
        "sectPrChange",
        "tblPrChange",
        "tblGridChange",
        "trPrChange",
        "tcPrChange",
        "tblPrExChange",
    )
}


_CELL_CHANGES = {_w("cellIns"): "insert", _w("cellDel"): "delete"}


_ONLY_IN_WORD = (_w("cellMerge"), _w("numberingChange"))


@dataclass
class Place:
    ref: str
    name: str
    node: etree._Element


def _blocks(parent: etree._Element) -> Iterator[etree._Element]:
    for child in parent:
        if child.tag in (_w("p"), _w("tbl")):
            yield child
        elif child.tag in (_w("sdt"), _w("sdtContent"), _w("customXml"), _w("ins"), _w("moveTo")):
            yield from _blocks(child)


def _rows(table: etree._Element, tag: str) -> Iterator[etree._Element]:
    for child in table:
        if child.tag == _w(tag):
            yield child
        elif child.tag in (_w("sdt"), _w("sdtContent"), _w("customXml")):
            yield from _rows(child, tag)


def _cell_paragraphs(cell: etree._Element) -> Iterator[etree._Element]:
    for block in _blocks(cell):
        if block.tag == _w("p"):
            yield block
        else:
            for row in _rows(block, "tr"):
                for inner in _rows(row, "tc"):
                    yield from _cell_paragraphs(inner)


def _places(root: etree._Element) -> list[Place]:
    body = root.find(_w("body"))
    if body is None:
        raise CannotEdit("This isn't a Word document that can be changed here.")
    out: list[Place] = []
    paragraphs = tables = 0
    for n, block in enumerate(_blocks(body)):
        if block.tag == _w("p"):
            paragraphs += 1
            out.append(Place(f"p{n}", f"Paragraph {paragraphs}", block))
            continue
        tables += 1
        for r, row in enumerate(_rows(block, "tr")):
            for c, cell in enumerate(_rows(row, "tc")):
                for i, p in enumerate(_cell_paragraphs(cell)):
                    out.append(Place(f"t{n}r{r}c{c}p{i}", f"Table {tables}, row {r + 1}, column {c + 1}", p))
    return out


@dataclass
class Piece:
    """One stretch of visible text: a child of a run and where its text starts in the paragraph."""

    run: etree._Element
    node: etree._Element
    start: int
    text: str

    @property
    def end(self) -> int:
        return self.start + len(self.text)


def _runs(node: etree._Element) -> Iterator[etree._Element]:
    for child in node:
        if child.tag == _w("r"):
            yield child
        elif child.tag in _CONTAINERS:
            yield from _runs(child)


def _pieces(p: etree._Element) -> list[Piece]:
    out, at = [], 0
    for run in _runs(p):
        for node in run:
            text = node.text or "" if node.tag == _w("t") else _SPACE.get(node.tag, "")
            if text:
                out.append(Piece(run, node, at, text))
                at += len(text)
    return out


def paragraph_text(p: etree._Element) -> str:
    return "".join(x.text for x in _pieces(p))


def _open(data: bytes) -> tuple[Package, etree._Element]:
    package = Package(data, "DOCX")
    if MAIN not in package.names:
        raise CannotEdit("This isn't a Word document that can be changed here.")
    root = package.xml(MAIN)
    if root.tag != _w("document"):
        raise CannotEdit(
            "This Word document uses a format that can't be changed here. Save it again as .docx in Word first."
        )
    return package, root


def _writable(package: Package) -> None:
    if package.signed:
        raise CannotEdit("This document is digitally signed. Changing it would break the signature.")


def list_blocks(data: bytes) -> list[dict]:
    """Every paragraph with text, in order: ``{ref, text, place}``."""
    _package, root = _open(data)
    return [
        {"ref": p.ref, "text": t, "place": p.name}
        for p in _places(root)
        if (t := paragraph_text(p.node)).strip()
    ]
