from __future__ import annotations

import re
from collections.abc import Callable

from lxml import etree

from edge_api.office.docx_review.changes import Tracked, _only_in_word, _parts, _tracked
from edge_api.office.docx_review.reading import (
    _CELL_CHANGES,
    _RID,
    _RUN_CHANGES,
    MAIN,
    _open,
    _rows,
    _w,
    _writable,
)
from edge_api.office.docx_review.tracked_edits import _must_stay
from edge_api.office.office_xml import Package


def _unwrap(el: etree._Element) -> None:
    for t in el.iter(_w("delText"), _w("delInstrText")):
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
        elif (
            active and tag == _w("r") and not _is_comment_only_run(el) and any(n.tag != _w("rPr") for n in el)
        ):
            with_content |= active
    return starts, ends, refs, with_content


def _merge_into_next(p: etree._Element) -> None:
    """What Word does when a paragraph mark goes: its content joins the paragraph below."""
    if p.getparent() is None:
        return
    below = next((n for n in p.itersiblings() if n.tag in (_w("p"), _w("tbl"))), None)
    if not _has_live_content(p):
        local_starts = {
            el.get(_w("id")) for el in p.iter(_w("commentRangeStart")) if el.get(_w("id")) is not None
        }
        local_ends = {
            el.get(_w("id")) for el in p.iter(_w("commentRangeEnd")) if el.get(_w("id")) is not None
        }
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
        etree.SubElement(around, _w("p"))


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
    known_ids = (
        {c.get(_w("id")) for c in comments_root if c.tag == _w("comment") and c.get(_w("id")) is not None}
        if comments_root is not None
        else set()
    )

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
                if n == comments_part or re.fullmatch(
                    r"word/(comments|commentsExtended|commentsIds|commentsExtensible)\d*\.xml", n
                ):
                    package.drop(n)
        elif removed:
            package.touch(comments_part)


def settle_changes(
    data: bytes, *, accept: Callable[[str], bool | None], remove_comments: bool = False
) -> tuple[bytes, dict]:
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
    had_content = (
        {part: _scan_comments(package.xml(part))[3] for part, _where in _parts(package)} if decided else {}
    )
    for t, choice in reversed(decided):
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
