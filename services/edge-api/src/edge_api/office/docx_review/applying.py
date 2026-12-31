from __future__ import annotations

import copy
from datetime import UTC, datetime, timedelta

from lxml import etree

from edge_api.office.docx_review.comments import _add_comment, _stamp
from edge_api.office.docx_review.reading import (
    _RUN_CHANGES,
    AGENT,
    MAIN,
    _open,
    _places,
    _w,
    _writable,
    paragraph_text,
)
from edge_api.office.docx_review.tracked_edits import (
    _cut,
    _delete,
    _Ids,
    _insert,
    _Mark,
    _must_stay,
    _new_paragraph,
    _paragraph_mark,
    _word_changes,
)
from edge_api.office.office_xml import SAME, CannotEdit, applied, clean_text, edit_str, pick_spans, refuse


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


def apply_edits(
    data: bytes, edits: list[dict], comments: list[dict], *, asked_by: str, now: datetime | None = None
) -> tuple[bytes, list[dict]]:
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
    added_last: dict[str, etree._Element] = {}
    order = sorted(
        range(len(checked)),
        key=lambda i: (checked[i].get("action") == "insert_after", -(checked[i]["span"] or (0, 0))[0]),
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
        mark = _Mark(
            f"{AGENT} for {clean_text(asked_by)}"[:200],
            _stamp((when + timedelta(seconds=i - len(checked))).isoformat()),
            ids,
        )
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
