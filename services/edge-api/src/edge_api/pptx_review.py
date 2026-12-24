"""PowerPoint decks: list slide paragraphs, and write text edits into them.

Only the slides that change are re-serialized; themes, masters, layouts, charts, images and every other slide stay byte
for byte as they were. References are ``s{slide}p{n}`` in each slide's order (1-based slide, 0-based paragraph).
"""

from __future__ import annotations

import copy
import posixpath
from dataclasses import dataclass

from lxml import etree

from .office_xml import SAME, CannotEdit, Package, applied, clean_text, edit_str, pick_spans, refuse

P = "http://schemas.openxmlformats.org/presentationml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PRESENTATION = "ppt/presentation.xml"


def _p(name: str) -> str:
    return f"{{{P}}}{name}"


def _a(name: str) -> str:
    return f"{{{A}}}{name}"


@dataclass
class SlidePlace:
    ref: str
    part: str
    name: str
    node: etree._Element


@dataclass
class Piece:
    run: etree._Element
    node: etree._Element
    start: int
    text: str

    @property
    def end(self) -> int:
        return self.start + len(self.text)


def _open(data: bytes) -> tuple[Package, list[tuple[int, str]]]:
    package = Package(data, "PPTX")
    if PRESENTATION not in package.names:
        raise CannotEdit("This isn't a PowerPoint deck that can be changed here.")
    root = package.xml(PRESENTATION)
    if root.tag != _p("presentation"):
        raise CannotEdit("This presentation uses a format that can't be changed here. Save it again as .pptx first.")
    rels_name = "ppt/_rels/presentation.xml.rels"
    targets: dict[str, str] = {}
    for rel in package.xml(rels_name) if rels_name in package.names else ():
        target = rel.get("Target", "")
        if target:
            targets[rel.get("Id", "")] = (
                target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"ppt/{target}")
            )
    slides: list[tuple[int, str]] = []
    sld_lst = root.find(_p("sldIdLst"))
    for idx, el in enumerate(sld_lst if sld_lst is not None else (), start=1):
        if el.tag != _p("sldId"):
            continue
        part = targets.get(el.get(f"{{{R}}}id", ""))
        if part and part in package.names:
            slides.append((idx, part))
    return package, slides


def _shape_name(paragraph: etree._Element) -> str:
    for anc in paragraph.iterancestors():
        if anc.tag == _p("sp"):
            cnv = anc.find(f"{_p('nvSpPr')}/{_p('cNvPr')}")
            if cnv is not None and (name := (cnv.get("name") or "").strip()):
                return name
        elif anc.tag == _p("graphicFrame"):
            cnv = anc.find(f"{_p('nvGraphicFramePr')}/{_p('cNvPr')}")
            if cnv is not None and (name := (cnv.get("name") or "").strip()):
                return name
    return ""


def _pieces(p: etree._Element) -> list[Piece]:
    out: list[Piece] = []
    at = 0
    for child in p:
        if child.tag in (_a("r"), _a("fld")):
            t = child.find(_a("t"))
            if t is not None and t.text:
                out.append(Piece(child, t, at, t.text))
                at += len(t.text)
        elif child.tag == _a("br"):
            out.append(Piece(child, child, at, "\n"))
            at += 1
    return out


def _text(p: etree._Element) -> str:
    return "".join(x.text for x in _pieces(p))


def _places(package: Package, slides: list[tuple[int, str]]) -> list[SlidePlace]:
    out: list[SlidePlace] = []
    for slide_no, part in slides:
        root = package.xml(part)
        for n, p in enumerate(root.iter(_a("p"))):
            shape = _shape_name(p)
            place = f"Slide {slide_no}, {shape}" if shape else f"Slide {slide_no}"
            out.append(SlidePlace(f"s{slide_no}p{n}", part, place, p))
    return out


def list_blocks(data: bytes) -> list[dict]:
    """Every non-empty paragraph on every slide, in slide order."""
    package, slides = _open(data)
    return [{"ref": pl.ref, "text": t, "place": pl.name} for pl in _places(package, slides) if (t := _text(pl.node)).strip()]


def _replace_span(p: etree._Element, start: int, end: int, new: str) -> None:
    pieces = _pieces(p)
    touched = [x for x in pieces if x.end > start and x.start < end]
    if not touched:
        return
    first, last = touched[0], touched[-1]
    prefix = first.text[: max(0, start - first.start)] if first.node.tag == _a("t") else ""
    suffix = last.text[max(0, end - last.start) :] if last.node.tag == _a("t") else ""
    replacement = prefix + new + suffix
    if first.node.tag == _a("t"):
        first.node.text = replacement
        drop_from = 1
    else:
        run = etree.Element(_a("r"))
        etree.SubElement(run, _a("t")).text = replacement
        first.run.addprevious(run)
        drop_from = 0
    for x in touched[drop_from:]:
        if x.run is not first.run or drop_from == 0:
            parent = x.run.getparent()
            if parent is not None:
                parent.remove(x.run)


def _insert_after(p: etree._Element, text: str) -> list[etree._Element]:
    ppr = p.find(_a("pPr"))
    runs = [c for c in p if c.tag == _a("r")]
    rpr = runs[-1].find(_a("rPr")) if runs else None
    made: list[etree._Element] = []
    cursor = p
    for line in [x for x in text.split("\n") if x.strip()]:
        np = etree.Element(_a("p"))
        if ppr is not None:
            np.append(copy.deepcopy(ppr))
        run = etree.SubElement(np, _a("r"))
        if rpr is not None:
            run.append(copy.deepcopy(rpr))
        etree.SubElement(run, _a("t")).text = line
        cursor.addnext(np)
        cursor = np
        made.append(np)
    return made


def _restore_element(target: etree._Element, snapshot: etree._Element) -> None:
    target.attrib.clear()
    target.attrib.update(snapshot.attrib)
    target.text, target.tail = snapshot.text, snapshot.tail
    for child in list(target):
        target.remove(child)
    for child in snapshot:
        target.append(child)


def apply_edits(data: bytes, edits: list[dict], comments: list[dict] | None = None, **_kw) -> tuple[bytes, list[dict]]:
    """Write ``edits`` into their slide paragraphs. ``(new file, outcome per edit)``."""
    _ = comments
    package, slides = _open(data)
    if package.signed:
        raise CannotEdit("This presentation is digitally signed. Changing it would break the signature.")
    places = {pl.ref: pl for pl in _places(package, slides)}
    texts = {ref: _text(pl.node) for ref, pl in places.items()}

    def find(e: dict) -> tuple[str, str] | None:
        pl = places.get(edit_str(e, "ref"))
        return (texts[pl.ref], pl.name) if pl else None

    checked = pick_spans(edits, find)
    outcomes: list[dict | None] = [None] * len(checked)
    order = sorted(
        range(len(checked)),
        key=lambda i: (checked[i].get("action") == "insert_after", -(checked[i]["span"] or (0, 0))[0]),
    )
    touched_any = False
    for i in order:
        e = checked[i]
        if e["refused"]:
            outcomes[i] = refuse(e, e["refused"], e["place"])
            continue
        pl = places[edit_str(e, "ref")]
        new = clean_text(edit_str(e, "new"))
        if len(new) > 100_000:
            outcomes[i] = refuse(e, "The new text is too long to add here.", e["place"])
            continue
        if e.get("action") == "insert_after":
            made: list[etree._Element] = []
            try:
                made = _insert_after(pl.node, new)
                if not made:
                    outcomes[i] = refuse(e, "There is no text to add.", e["place"])
                    continue
                package.touch(pl.part)
                touched_any = True
                outcomes[i] = applied(e, f"After {e['place']}", "", new)
            except (CannotEdit, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
                for node in made:
                    parent = node.getparent()
                    if parent is not None:
                        parent.remove(node)
                outcomes[i] = refuse(e, str(exc) or "This edit couldn't be applied.", e["place"])
            continue
        start, end = e["span"]
        old = texts[pl.ref][start:end]
        if new == old:
            outcomes[i] = refuse(e, SAME, e["place"])
            continue
        snapshot = copy.deepcopy(pl.node)
        try:
            _replace_span(pl.node, start, end, new)
            package.touch(pl.part)
            touched_any = True
            outcomes[i] = applied(e, e["place"], old, new)
        except (CannotEdit, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
            _restore_element(pl.node, snapshot)
            outcomes[i] = refuse(e, str(exc) or "This edit couldn't be applied.", e["place"])
    done = [o for o in outcomes if o]
    return (package.save() if touched_any else data), done
