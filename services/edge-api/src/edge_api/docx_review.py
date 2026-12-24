"""Word documents: list their paragraphs, write edits as tracked changes with comments, and accept or reject changes.

Everything the edits don't touch stays as it was: runs are split only where a change starts or ends and keep their
formatting, and footnote marks, pictures and fields inside a changed stretch stay in place. Paragraph references follow
the document's own order: ``p12`` is the thirteenth block of the body, ``t12r0c1p0`` a paragraph in a cell of the table
that is the thirteenth block.
"""

from __future__ import annotations

import copy
import difflib
import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from lxml import etree

from .office_xml import SAME, CannotEdit, Package, applied, clean_text, edit_str, pick_spans, refuse

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
_RID = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
MAIN = "word/document.xml"
COMMENTS = "word/comments.xml"
AGENT = "Conclave agent"


def _w(name: str) -> str:
    return f"{{{W}}}{name}"


_CONTAINERS = {_w(n) for n in ("hyperlink", "smartTag", "sdt", "sdtContent", "customXml", "fldSimple", "dir", "bdo", "ins", "moveTo")}
_SPACE = {_w("tab"): "\t", _w("br"): "\n", _w("cr"): "\n", _w("noBreakHyphen"): "-"}
_TEXTUAL = {_w("t"), _w("softHyphen"), _w("lastRenderedPageBreak"), *_SPACE}
_RUN_CHANGES = {_w("ins"): "insert", _w("del"): "delete", _w("moveTo"): "insert", _w("moveFrom"): "delete"}
_FORMAT_CHANGES = {
    _w(n) for n in ("rPrChange", "pPrChange", "sectPrChange", "tblPrChange", "tblGridChange", "trPrChange", "tcPrChange", "tblPrExChange")
}
_CELL_CHANGES = {_w("cellIns"): "insert", _w("cellDel"): "delete"}
_ONLY_IN_WORD = (_w("cellMerge"), _w("numberingChange"))  # tracked, but not settled here


# ---------------------------------------------------------------- reading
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
        raise CannotEdit("This Word document uses a format that can't be changed here. Save it again as .docx in Word first.")
    return package, root


def _writable(package: Package) -> None:
    if package.signed:
        raise CannotEdit("This document is digitally signed. Changing it would break the signature.")


def list_blocks(data: bytes) -> list[dict]:
    """Every paragraph with text, in order: ``{ref, text, place}``."""
    _package, root = _open(data)
    return [{"ref": p.ref, "text": t, "place": p.name} for p in _places(root) if (t := paragraph_text(p.node)).strip()]


# ---------------------------------------------------------------- writing tracked changes
class _Ids:
    def __init__(self, root: etree._Element) -> None:
        used = [int(v) for v in root.xpath("//@w:id", namespaces={"w": W}) if re.fullmatch(r"-?\d{1,9}", str(v))]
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


def _insert(p: etree._Element, at: int, text: str, mark: _Mark, after: etree._Element | None) -> etree._Element:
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
        # Inside someone else's insertion: end theirs before ours and start it again after.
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
        if merged and not old[merged[-1][1] : start].strip():  # only a space between two changes: one change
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
        style is not None and re.match(r"(?i)(heading|title|subtitle|toc)", style.get(_w("val"), "")) is not None
    )


def _new_paragraph(after: etree._Element, model: etree._Element, text: str, mark: _Mark) -> etree._Element:
    """A tracked paragraph after ``after``, looking like ``model``: body text, never a second heading."""
    if _is_heading(model):
        model = next((n for n in model.itersiblings(_w("p")) if not _is_heading(n) and paragraph_text(n).strip()), model)
    p = etree.Element(_w("p"))
    ppr = model.find(_w("pPr"))
    if ppr is not None:
        ppr = copy.deepcopy(ppr)
        drop = ["sectPr", "pPrChange", "rPr", *(["pStyle", "numPr", "outlineLvl"] if _is_heading(model) else [])]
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
    return not any(n.tag == _w("p") for n in beside) or (below is None and above is not None and above.tag == _w("tbl"))


def _add_comment(package: Package, first: etree._Element, last: etree._Element, comment: dict) -> None:
    """Put a Word comment around ``first`` to ``last``, which are in one paragraph."""
    part = package.related(MAIN, f"{_RID}/comments")
    if part:
        root = package.xml(part)
    else:
        part = COMMENTS
        root = etree.Element(_w("comments"), nsmap={"w": W})
        package.add(part, root, "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml")
        package.relate(MAIN, f"{_RID}/comments", "comments.xml")
    used = [int(c.get(_w("id"))) for c in root if re.fullmatch(r"\d{1,9}", c.get(_w("id"), ""))]
    cid = str(max([-1, *used]) + 1)

    name = clean_text(str(comment.get("author_name") or "Someone"))[:120]
    box = etree.SubElement(root, _w("comment"))
    box.set(_w("id"), cid)
    box.set(_w("author"), name)
    box.set(_w("date"), _stamp(comment.get("created_at")))
    box.set(_w("initials"), "".join(w[0] for w in name.split()[:3]).upper())
    lines = [
        str(comment.get("body") or ""),
        *(f"{r.get('author_name') or 'Someone'}: {r.get('body') or ''}" for r in comment.get("replies") or [] if isinstance(r, dict)),
    ]
    body_lines = [x for text in lines for x in clean_text(text).split("\n") if x.strip()]
    if not body_lines:
        body_lines = [""]
    for n, line in enumerate(body_lines):
        p = etree.SubElement(box, _w("p"))
        if n == 0:
            etree.SubElement(etree.SubElement(p, _w("r")), _w("annotationRef"))
        if line:
            p.append(_text_run(line, None))
    package.touch(part)

    def top(node: etree._Element) -> etree._Element | None:
        while node is not None:
            parent = node.getparent()
            if parent is None:
                return None
            if parent.tag == _w("p"):
                return node
            node = parent
        return None

    first_top, last_top = top(first), top(last)
    if first_top is None or last_top is None or first_top.getparent() is not last_top.getparent():
        root.remove(box)
        return
    start, end = etree.Element(_w("commentRangeStart")), etree.Element(_w("commentRangeEnd"))
    for el in (start, end):
        el.set(_w("id"), cid)
    first_top.addprevious(start)
    last_top.addnext(end)
    ref = etree.Element(_w("r"))
    etree.SubElement(ref, _w("commentReference")).set(_w("id"), cid)
    end.addnext(ref)


def _stamp(value: object) -> str:
    try:
        when = datetime.fromisoformat(str(value))
    except ValueError:
        when = datetime.now(UTC)
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    return when.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _restore_element(target: etree._Element, snapshot: etree._Element) -> None:
    target.attrib.clear()
    target.attrib.update(snapshot.attrib)
    target.text, target.tail = snapshot.text, snapshot.tail
    for child in list(target):
        target.remove(child)
    for child in snapshot:
        target.append(child)


def _find_by_id(container: etree._Element, change_id: str | None) -> etree._Element | None:
    if not change_id:
        return None
    for el in container.iter():
        if el.tag in _RUN_CHANGES and el.get(_w("id")) == change_id:
            return el
    return None


def apply_edits(data: bytes, edits: list[dict], comments: list[dict], *, asked_by: str, now: datetime | None = None) -> tuple[bytes, list[dict]]:
    """Write ``edits`` as tracked changes, each comment they settle as a Word comment. ``(new file, outcome per edit)``."""
    package, root = _open(data)
    _writable(package)
    places = {p.ref: p for p in _places(root)}
    ids = _Ids(root)
    when = now or datetime.now(UTC)
    said = {c["comment_id"]: c for c in comments if isinstance(c, dict) and "comment_id" in c}
    texts = {ref: paragraph_text(p.node) for ref, p in places.items()}

    def find(e: dict) -> tuple[str, str] | None:
        p = places.get(edit_str(e, "ref"))
        return (texts[p.ref], p.name) if p else None

    checked = pick_spans(edits, find)
    outcomes: list[dict | None] = [None] * len(checked)
    touched: dict[str, tuple[etree._Element, str | None, str | None]] = {}
    added_last: dict[str, etree._Element] = {}  # two additions after one paragraph stay in the order they were asked for
    # Later places first, so that positions before them stay right. New paragraphs go in last.
    order = sorted(
        range(len(checked)), key=lambda i: (checked[i].get("action") == "insert_after", -(checked[i]["span"] or (0, 0))[0])
    )
    for i in order:
        e = checked[i]
        if e["refused"]:
            outcomes[i] = refuse(e, e["refused"], e["place"])
            continue
        p = places[edit_str(e, "ref")].node
        new = clean_text(edit_str(e, "new"))
        if len(new) > 100_000:
            outcomes[i] = refuse(e, "The new text is too long to add here.", e["place"])
            continue
        # One second apart, so that the pieces of one edit can be told from the next.
        mark = _Mark(f"{AGENT} for {clean_text(asked_by)}"[:200], _stamp((when + timedelta(seconds=i - len(checked))).isoformat()), ids)
        cid = edit_str(e, "comment_id")
        if e.get("action") == "insert_after":
            made: list[etree._Element] = []
            try:
                last = added_last.get(edit_str(e, "ref"), p)
                for line in [x for x in new.split("\n") if x.strip()]:
                    last = _new_paragraph(last, p, line, mark)
                    made.append(last)
                if not made:
                    outcomes[i] = refuse(e, "There is no text to add.", e["place"])
                    continue
                added_last[edit_str(e, "ref")] = last
                first_ins = made[0].find(_w("ins"))
                ins_id = first_ins.get(_w("id")) if first_ins is not None else None
                touched.setdefault(cid, (made[0], ins_id, ins_id))
                outcomes[i] = applied(e, f"After {e['place'][0].lower()}{e['place'][1:]}", "", new)
            except (CannotEdit, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
                for node in made:
                    parent = node.getparent()
                    if parent is not None:
                        parent.remove(node)
                outcomes[i] = refuse(e, str(exc) or "This edit couldn't be applied.", e["place"])
            continue
        start, end = e["span"]
        old = texts[edit_str(e, "ref")][start:end]
        if new == old:
            outcomes[i] = refuse(e, SAME, e["place"])
            continue
        snapshot = copy.deepcopy(p)
        try:
            changed: list[etree._Element] = []
            for a, b, text in reversed(_word_changes(old, new)):
                _cut(p, start + a)
                _cut(p, start + b)
                gone = _delete(p, start + a, start + b, mark) if b > a else []
                added = [_insert(p, start + a, text, mark, gone[-1] if gone else None)] if text else []
                changed = [*gone, *added, *changed]
            if not new and old == texts[edit_str(e, "ref")] and not _must_stay(p):
                _paragraph_mark(p, "del", mark)
            if changed:
                touched[cid] = (p, changed[0].get(_w("id")), changed[-1].get(_w("id")))
            outcomes[i] = applied(e, e["place"], old, new)
        except (CannotEdit, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
            _restore_element(p, snapshot)
            outcomes[i] = refuse(e, str(exc) or "This edit couldn't be applied.", e["place"])
    for cid, (target_p, first_id, last_id) in touched.items():
        if cid in said:
            first, last = _find_by_id(target_p, first_id), _find_by_id(target_p, last_id)
            if first is not None and last is not None:
                _add_comment(package, first, last, said[cid])
    package.touch(MAIN)
    done = [o for o in outcomes if o]
    return (package.save() if any(o["status"] == "applied" for o in done) else data), done


# ---------------------------------------------------------------- reading and settling tracked changes
@dataclass
class Tracked:
    """One change a person can accept or reject: neighbouring pieces by the same author."""

    part: str
    paragraph: etree._Element | None
    place: str
    author: str
    date: str
    key: tuple
    runs: list[etree._Element] = field(default_factory=list)  # w:ins, w:del, w:moveFrom, w:moveTo around text
    marks: list[etree._Element] = field(default_factory=list)  # the same names, on a paragraph mark or a table row
    formats: list[etree._Element] = field(default_factory=list)
    cells: list[etree._Element] = field(default_factory=list)  # w:cellIns or w:cellDel, one per cell of a column

    def describe(self, number: int) -> dict:
        kinds = {_RUN_CHANGES[r.tag] for r in self.runs}
        before = "".join(
            _raw_text(r, "delText" if r.tag == _w("del") else "t") for r in self.runs if _RUN_CHANGES[r.tag] == "delete"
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
            "id": f"c{number}", "kind": kind, "place": self.place, "author": self.author, "date": self.date,
            "before": before[:4000], "after": after[:4000], **self._around(),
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
    return "".join((n.text or "") if n.tag in wanted else _SPACE.get(n.tag, "") for n in node.iter() if isinstance(n.tag, str))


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
            place = where or (names.get(p, "") if p is not None else "Table row" if outer.tag == _w("trPr") else "")
            kind = "format" if formatting else "move" if el.tag in (_w("moveFrom"), _w("moveTo")) and move else "text"
            # Pieces of one edit by the agent carry the same second. Otherwise only pieces that touch belong together.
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


def _unwrap(el: etree._Element) -> None:
    for t in el.iter(_w("delText"), _w("delInstrText")):
        # Text inside another deletion that is still open stays marked as deleted.
        if not any(a is not el and a.tag in (_w("del"), _w("moveFrom")) for a in t.iterancestors()):
            t.tag = _w("t") if t.tag == _w("delText") else _w("instrText")
    for child in list(el):
        el.addprevious(child)
    el.getparent().remove(el)


def _is_comment_only_run(run: etree._Element) -> bool:
    kids = [n for n in run if n.tag != _w("rPr")]
    return bool(kids) and all(n.tag == _w("commentReference") for n in kids)


def _has_live_content(p: etree._Element) -> bool:
    """Whether ``p`` holds any run beyond comment references and formatting."""
    for run in p.iter(_w("r")):
        kids = [n for n in run if n.tag != _w("rPr")]
        if kids and not all(n.tag == _w("commentReference") for n in kids):
            return True
    return False


def _drop_comment_markers(container: etree._Element, cids: set[str]) -> bool:
    """Remove start, end, and reference markers for ``cids`` inside ``container`` (and runs left empty)."""
    if not cids:
        return False
    changed = False
    for tag in ("commentRangeStart", "commentRangeEnd", "commentReference"):
        for el in list(container.iter(_w(tag))):
            if el.get(_w("id")) not in cids:
                continue
            outer = el.getparent()
            if outer is None:
                continue
            outer.remove(el)
            changed = True
            if outer.tag == _w("r") and not [n for n in outer if n.tag != _w("rPr")]:
                parent = outer.getparent()
                if parent is not None:
                    parent.remove(outer)
    return changed


def _scan_comments(root: etree._Element) -> tuple[set[str], set[str], set[str], set[str]]:
    """``(starts, ends, refs, ids whose range wraps at least one live run)`` in ``root``."""
    starts: set[str] = set()
    ends: set[str] = set()
    refs: set[str] = set()
    with_content: set[str] = set()
    active: set[str] = set()
    for el in root.iter():
        tag = el.tag
        if tag == _w("commentRangeStart"):
            cid = el.get(_w("id"))
            if cid is not None:
                starts.add(cid)
                active.add(cid)
        elif tag == _w("commentRangeEnd"):
            cid = el.get(_w("id"))
            if cid is not None:
                ends.add(cid)
                active.discard(cid)
        elif tag == _w("commentReference"):
            cid = el.get(_w("id"))
            if cid is not None:
                refs.add(cid)
        elif active and tag == _w("r") and not _is_comment_only_run(el) and any(n.tag != _w("rPr") for n in el):
            with_content |= active
    return starts, ends, refs, with_content


def _merge_into_next(p: etree._Element) -> None:
    """What Word does when a paragraph mark goes: its content joins the paragraph below."""
    if p.getparent() is None:
        return
    below = next((n for n in p.itersiblings() if n.tag in (_w("p"), _w("tbl"))), None)
    if not _has_live_content(p):
        # Drop any comment whose whole range lived inside this now-empty paragraph so it never leaks onto a neighbour.
        local_starts = {el.get(_w("id")) for el in p.iter(_w("commentRangeStart")) if el.get(_w("id")) is not None}
        local_ends = {el.get(_w("id")) for el in p.iter(_w("commentRangeEnd")) if el.get(_w("id")) is not None}
        _drop_comment_markers(p, local_starts & local_ends)
        if _must_stay(p):
            return
        leftover = [n for n in p if n.tag != _w("pPr")]
        if leftover:
            if below is not None and below.tag == _w("p"):
                ppr = below.find(_w("pPr"))
                at = 0 if ppr is None else below.index(ppr) + 1
                for n, node in enumerate(leftover):
                    below.insert(at + n, node)
            else:
                above = next((n for n in p.itersiblings(preceding=True) if n.tag == _w("p")), None)
                if above is not None:
                    for node in leftover:
                        above.append(node)
        p.getparent().remove(p)
        return
    if below is None or below.tag != _w("p"):
        return
    content = [n for n in p if n.tag != _w("pPr")]
    ppr = below.find(_w("pPr"))
    at = 0 if ppr is None else below.index(ppr) + 1
    for n, node in enumerate(content):
        below.insert(at + n, node)
    p.getparent().remove(p)


# What sits beside the old formatting without being part of it, and whether it comes before or after the rest.
_BESIDE_FORMAT = {
    _w("pPrChange"): ({_w("rPr"), _w("sectPr")}, "after"),
    _w("sectPrChange"): ({_w("headerReference"), _w("footerReference")}, "before"),
    _w("rPrChange"): (set(_RUN_CHANGES), "before"),
    _w("trPrChange"): ({_w("ins"), _w("del")}, "after"),
    _w("tcPrChange"): ({*_CELL_CHANGES, _w("cellMerge")}, "after"),
}


def _restore_format(change: etree._Element) -> None:
    now, old = change.getparent(), change[0] if len(change) else None
    beside, at = _BESIDE_FORMAT.get(change.tag, (set(), "after"))
    kept = [n for n in now if n.tag in beside]
    kinds = {n.tag for n in kept}
    back = [n for n in old if n.tag not in kinds] if old is not None else []
    for n in list(now):
        now.remove(n)
    for n in [*kept, *back] if at == "before" else [*back, *kept]:
        now.append(n)


def _remove_row(row: etree._Element) -> None:
    """Take a row out, and its table when that was the last one."""
    if row.getparent() is None:
        return
    table = next(row.iterancestors(_w("tbl")), None)
    row.getparent().remove(row)
    if table is None or any(True for _ in _rows(table, "tr")) or table.getparent() is None:
        return
    around = table.getparent()
    around.remove(table)
    if around.tag == _w("tc") and not any(n.tag == _w("p") for n in around):
        etree.SubElement(around, _w("p"))  # a cell can't be without a paragraph


def _remove_cell(cell: etree._Element) -> None:
    row = next(cell.iterancestors(_w("tr")), None)
    if row is None:
        return
    cell.getparent().remove(cell)
    if not any(True for _ in _rows(row, "tc")):
        _remove_row(row)


def _settle(root: etree._Element, t: Tracked, accept: bool) -> None:
    for el in reversed(t.runs):
        if (_RUN_CHANGES[el.tag] == "insert") == accept:
            _unwrap(el)
        else:
            el.getparent().remove(el)
    for el in t.marks:
        outer = el.getparent()
        stays = (_RUN_CHANGES[el.tag] == "insert") == accept
        if outer.tag == _w("trPr"):
            row = next(el.iterancestors(_w("tr")))
            outer.remove(el)
            if not stays:
                _remove_row(row)
            continue
        p = next(el.iterancestors(_w("p")), None)
        outer.remove(el)
        if not len(outer) and outer.getparent() is not None:
            outer.getparent().remove(outer)
        if not stays and p is not None:
            _merge_into_next(p)
    for el in t.cells:
        cell = next(el.iterancestors(_w("tc")))
        el.getparent().remove(el)
        if (_CELL_CHANGES[el.tag] == "insert") != accept:
            _remove_cell(cell)
    for el in t.formats:
        if accept:
            el.getparent().remove(el)
        else:
            _restore_format(el)
    if t.key[1] == "move":
        _drop_move_marks(root, t.key[2])


def _drop_move_marks(root: etree._Element, name: str) -> None:
    ids = set()
    for tag in ("moveFromRangeStart", "moveToRangeStart"):
        for el in list(root.iter(_w(tag))):
            if el.get(_w("name")) == name:
                ids.add((tag.replace("Start", "End"), el.get(_w("id"))))
                el.getparent().remove(el)
    for tag, i in ids:
        for el in list(root.iter(_w(tag))):
            if el.get(_w("id")) == i:
                el.getparent().remove(el)


def _cleanup_comments(package: Package, had_content: dict[str, set[str]]) -> None:
    """Remove comment markers whose target disappeared or became unbalanced, and prune unreferenced Word comments."""
    comments_part = package.related(MAIN, f"{_RID}/comments")
    comments_root = package.xml(comments_part) if comments_part else None
    known_ids = {
        c.get(_w("id")) for c in comments_root if c.tag == _w("comment") and c.get(_w("id")) is not None
    } if comments_root is not None else set()

    surviving_refs: set[str] = set()
    for part, _where in _parts(package):
        root = package.xml(part)
        starts, ends, refs, now_content = _scan_comments(root)
        all_ids = starts | ends | refs
        if not all_ids:
            continue
        balanced = starts & ends & refs
        if comments_root is not None:
            balanced &= known_ids
        else:
            balanced = set()
        emptied = had_content.get(part, set()) - now_content
        dead = (all_ids - balanced) | emptied
        if _drop_comment_markers(root, dead):
            package.touch(part)
        surviving_refs |= balanced - dead

    if comments_root is not None and comments_part is not None:
        removed = False
        for c in list(comments_root):
            if c.tag == _w("comment") and c.get(_w("id")) not in surviving_refs:
                comments_root.remove(c)
                removed = True
        if not any(c.tag == _w("comment") for c in comments_root):
            for n in list(package.names):
                if n == comments_part or re.fullmatch(r"word/(comments|commentsExtended|commentsIds|commentsExtensible)\d*\.xml", n):
                    package.drop(n)
        elif removed:
            package.touch(comments_part)


def settle_changes(data: bytes, *, accept: Callable[[str], bool | None], remove_comments: bool = False) -> tuple[bytes, dict]:
    """Accept (True), reject (False) or leave (None) each change by its id.

    Returns ``(new file, {accepted, rejected, left, unsupported})``; ``unsupported`` ones can only be settled in Word."""
    package, _root = _open(data)
    _writable(package)
    counts = {"accepted": 0, "rejected": 0, "left": 0, "unsupported": _only_in_word(package)}
    decided: list[tuple[Tracked, bool]] = []
    for n, t in enumerate(_tracked(package)):
        choice = accept(f"c{n}")
        counts["left" if choice is None else "accepted" if choice else "rejected"] += 1
        if choice is not None:
            decided.append((t, choice))
    had_content = {part: _scan_comments(package.xml(part))[3] for part, _where in _parts(package)} if decided else {}
    for t, choice in reversed(decided):  # inner changes come after the ones around them
        _settle(package.xml(t.part), t, choice)
        package.touch(t.part)
    if remove_comments:
        _remove_comments(package)
    elif decided:
        _cleanup_comments(package, had_content)
    return package.save(), counts


def _remove_comments(package: Package) -> None:
    for part, _where in _parts(package):
        root = package.xml(part)
        changed = False
        for tag in ("commentRangeStart", "commentRangeEnd", "commentReference"):
            for el in list(root.iter(_w(tag))):
                outer = el.getparent()
                if outer is None:
                    continue
                outer.remove(el)
                changed = True
                if outer.tag == _w("r") and not [n for n in outer if n.tag != _w("rPr")]:
                    parent = outer.getparent()
                    if parent is not None:
                        parent.remove(outer)
        if changed:
            package.touch(part)
    for n in list(package.names):
        if re.fullmatch(r"word/(comments|commentsExtended|commentsIds|commentsExtensible)\d*\.xml", n):
            package.drop(n)
