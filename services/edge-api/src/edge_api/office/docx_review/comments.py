from __future__ import annotations

import re
from datetime import UTC, datetime

from lxml import etree

from edge_api.office.docx_review.reading import _RID, COMMENTS, MAIN, W, _w
from edge_api.office.docx_review.tracked_edits import _text_run
from edge_api.office.office_xml import Package, clean_text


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
        *(
            f"{r.get('author_name') or 'Someone'}: {r.get('body') or ''}"
            for r in comment.get("replies") or []
            if isinstance(r, dict)
        ),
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
