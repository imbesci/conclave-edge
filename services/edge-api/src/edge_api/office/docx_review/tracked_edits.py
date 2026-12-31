from __future__ import annotations

import copy
import difflib
import re
from dataclasses import dataclass

from lxml import etree

from edge_api.office.docx_review.reading import _TEXTUAL, XML_SPACE, W, _pieces, _w, paragraph_text


class _Ids:
    def __init__(self, root: etree._Element) -> None:
        used = [
            int(v) for v in root.xpath("//@w:id", namespaces={"w": W}) if re.fullmatch(r"-?\d{1,9}", str(v))
        ]
        self._next = max([0, *used]) + 1

    def take(self) -> str:
        self._next += 1
        return str(self._next - 1)


@dataclass
class _Mark:
    """Who made a change and when, and a source of ids for it."""

    author: str
    date: str
    ids: _Ids

    def element(self, name: str) -> etree._Element:
        el = etree.Element(_w(name))
        el.set(_w("id"), self.ids.take())
        el.set(_w("author"), self.author)
        el.set(_w("date"), self.date)
        return el


def _text_run(text: str, rpr: etree._Element | None) -> etree._Element:
    run = etree.Element(_w("r"))
    if rpr is not None:
        keep = copy.deepcopy(rpr)
        for change in keep.findall(_w("rPrChange")):
            keep.remove(change)
        run.append(keep)
    for part in re.split(r"(\t|\n)", text):
        if part in ("\t", "\n"):
            etree.SubElement(run, _w("tab" if part == "\t" else "br"))
        elif part:
            t = etree.SubElement(run, _w("t"))
            t.text = part
            t.set(XML_SPACE, "preserve")
    return run


def _split(run: etree._Element, nodes: list[etree._Element]) -> etree._Element:
    """Move ``nodes`` (the tail of ``run``) into a new run after it, with the same formatting."""
    tail = etree.Element(run.tag, run.attrib)
    rpr = run.find(_w("rPr"))
    if rpr is not None:
        tail.append(copy.deepcopy(rpr))
    for n in nodes:
        tail.append(n)
    run.addnext(tail)
    return tail


def _cut(p: etree._Element, at: int) -> None:
    """Make sure a run ends at character ``at`` of the paragraph."""
    for x in _pieces(p):
        if x.start < at < x.end:
            right = etree.Element(x.node.tag, x.node.attrib)
            right.text, x.node.text = x.text[at - x.start :], x.text[: at - x.start]
            for t in (x.node, right):
                t.set(XML_SPACE, "preserve")
            x.node.addnext(right)
            _split(x.run, list(x.run)[x.run.index(right) :])
            return
        if x.start == at:
            before = [n for n in list(x.run)[: x.run.index(x.node)] if n.tag != _w("rPr")]
            if before:
                _split(x.run, list(x.run)[x.run.index(x.node) :])
            return


def _isolate(run: etree._Element) -> list[etree._Element]:
    """Split a run so that text and other things (footnote marks, pictures, fields) are in different runs. Returns the text ones."""
    out, current = [], run
    while True:
        nodes = [n for n in current if n.tag != _w("rPr")]
        if not nodes:
            return out
        textual = nodes[0].tag in _TEXTUAL
        n = next((i for i, x in enumerate(nodes) if (x.tag in _TEXTUAL) != textual), len(nodes))
        rest = _split(current, nodes[n:]) if n < len(nodes) else None
        if textual:
            out.append(current)
        if rest is None:
            return out
        current = rest


def _delete(p: etree._Element, start: int, end: int, mark: _Mark) -> list[etree._Element]:
    """Mark the text between two run boundaries as deleted. Returns the ``w:del`` elements."""
    out: list[etree._Element] = []
    for run in dict.fromkeys(x.run for x in _pieces(p) if x.start >= start and x.end <= end):
        for part in _isolate(run):
            before = part.getprevious()
            if out and before is out[-1]:
                box = out[-1]
            else:
                box = mark.element("del")
                part.addprevious(box)
                out.append(box)
            box.append(part)
            for t in part.findall(_w("t")):
                t.tag = _w("delText")
                t.set(XML_SPACE, "preserve")
    return out


def _insert(
    p: etree._Element, at: int, text: str, mark: _Mark, after: etree._Element | None
) -> etree._Element:
    """Insert text at a run boundary, or right after ``after``, formatted like the text it stands next to."""
    box = mark.element("ins")
    pieces = _pieces(p)
    if after is not None:
        source = after.find(_w("r"))
        anchor, behind = after, True
    elif pieces:
        left = [x for x in pieces if x.end <= at]
        near = left[-1] if left else pieces[0]
        source, anchor, behind = near.run, near.run, bool(left)
    else:
        ppr = p.find(_w("pPr"))
        box.append(_text_run(text, ppr.find(_w("rPr")) if ppr is not None else None))
        _strip_mark_changes(box)
        if ppr is not None:
            ppr.addnext(box)
        else:
            p.insert(0, box)
        return box
    box.append(_text_run(text, source.find(_w("rPr")) if source is not None else None))
    outer = anchor.getparent()
    if outer.tag in (_w("ins"), _w("moveTo")):
        siblings = list(outer)
        cut = siblings.index(anchor) + (1 if behind else 0)
        if cut < len(siblings):
            rest = etree.Element(outer.tag, outer.attrib)
            rest.set(_w("id"), mark.ids.take())
            for n in siblings[cut:]:
                rest.append(n)
            outer.addnext(rest)
        outer.addnext(box)
        if not len(outer):
            outer.getparent().remove(outer)
    elif behind:
        anchor.addnext(box)
    else:
        anchor.addprevious(box)
    return box


def _strip_mark_changes(box: etree._Element) -> None:
    for rpr in box.iter(_w("rPr")):
        for tag in ("ins", "del", "moveFrom", "moveTo"):
            for n in rpr.findall(_w(tag)):
                rpr.remove(n)


def _word_changes(old: str, new: str) -> list[tuple[int, int, str]]:
    """``(start, end, new text)`` for the words that differ, or one change for the whole when little is shared."""
    a, b = re.findall(r"\s+|\S+", old), re.findall(r"\s+|\S+", new)
    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    ops = [op for op in matcher.get_opcodes() if op[0] != "equal"]
    starts = [0]
    for token in a:
        starts.append(starts[-1] + len(token))
    kept = sum(len("".join(a[m.a : m.a + m.size]).strip()) for m in matcher.get_matching_blocks())
    if not ops or kept < 0.3 * max(len(old), len(new)) or len(ops) > 12:
        head = 0
        while head < min(len(a), len(b)) and a[head] == b[head]:
            head += 1
        tail = 0
        while tail < min(len(a), len(b)) - head and a[-1 - tail] == b[-1 - tail]:
            tail += 1
        return [(starts[head], starts[len(a) - tail], "".join(b[head : len(b) - tail]))]
    merged: list[tuple[int, int, str]] = []
    for _tag, i1, i2, j1, j2 in ops:
        start, end, text = starts[i1], starts[i2], "".join(b[j1:j2])
        if merged and not old[merged[-1][1] : start].strip():
            merged[-1] = (merged[-1][0], end, merged[-1][2] + old[merged[-1][1] : start] + text)
        else:
            merged.append((start, end, text))
    return merged


def _paragraph_mark(p: etree._Element, name: str, mark: _Mark) -> None:
    """Record the paragraph itself as inserted or deleted."""
    ppr = p.find(_w("pPr"))
    if ppr is None:
        ppr = etree.Element(_w("pPr"))
        p.insert(0, ppr)
    rpr = ppr.find(_w("rPr"))
    if rpr is None:
        rpr = etree.Element(_w("rPr"))
        later = next((n for n in ppr if n.tag in (_w("sectPr"), _w("pPrChange"))), None)
        if later is not None:
            later.addprevious(rpr)
        else:
            ppr.append(rpr)
    rpr.insert(0, mark.element(name))


def _is_heading(p: etree._Element) -> bool:
    style = p.find(f"{_w('pPr')}/{_w('pStyle')}")
    return p.find(f"{_w('pPr')}/{_w('outlineLvl')}") is not None or (
        style is not None
        and re.match(r"(?i)(heading|title|subtitle|toc)", style.get(_w("val"), "")) is not None
    )


def _new_paragraph(after: etree._Element, model: etree._Element, text: str, mark: _Mark) -> etree._Element:
    """A tracked paragraph after ``after``, looking like ``model``: body text, never a second heading."""
    if _is_heading(model):
        model = next(
            (n for n in model.itersiblings(_w("p")) if not _is_heading(n) and paragraph_text(n).strip()),
            model,
        )
    p = etree.Element(_w("p"))
    ppr = model.find(_w("pPr"))
    if ppr is not None:
        ppr = copy.deepcopy(ppr)
        drop = [
            "sectPr",
            "pPrChange",
            "rPr",
            *(["pStyle", "numPr", "outlineLvl"] if _is_heading(model) else []),
        ]
        for n in [n for n in ppr if n.tag in {_w(d) for d in drop}]:
            ppr.remove(n)
        p.append(ppr)
    _paragraph_mark(p, "ins", mark)
    pieces = _pieces(model)
    box = mark.element("ins")
    box.append(_text_run(text, pieces[-1].run.find(_w("rPr")) if pieces and not _is_heading(model) else None))
    p.append(box)
    after.addnext(p)
    return p


def _must_stay(p: etree._Element) -> bool:
    """Whether a paragraph can't be removed: a cell needs one, and a table must have one after it."""
    beside = [n for n in p.getparent() if n is not p and n.tag in (_w("p"), _w("tbl"))]
    above = next((n for n in p.itersiblings(preceding=True) if n.tag in (_w("p"), _w("tbl"))), None)
    below = next((n for n in p.itersiblings() if n.tag in (_w("p"), _w("tbl"))), None)
    return not any(n.tag == _w("p") for n in beside) or (
        below is None and above is not None and above.tag == _w("tbl")
    )
