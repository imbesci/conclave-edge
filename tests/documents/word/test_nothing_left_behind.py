from __future__ import annotations

import io
import zipfile

import docx
from edge_api.office.docx_review import applying, reading, settling
from edge_api.office.docx_review import changes as docx_review_changes
from lxml import etree

from tests.documents.word.helpers import (
    COMMENT,
    _all,
    _apply,
    _docx,
    _edit,
    _raw,
    _texts,
    _xml,
    check_word_rules,
)
from tests.documents.word.xml_checks import W


def _all_paragraphs(data: bytes) -> tuple[list[str], list[list[list[str]]]]:
    """Every body paragraph text (including empty ones) and every table cell's paragraph list."""
    doc = docx.Document(io.BytesIO(data))
    body = [p.text for p in doc.paragraphs]
    tables = [[[p.text for p in cell.paragraphs] for row in t.rows for cell in row.cells] for t in doc.tables]
    return body, tables


def _assert_no_dangling_comments(data: bytes) -> None:
    """Every comment marker is balanced, points to an existing comment, wraps live text, and no unused comments remain."""
    check_word_rules(data)
    zf = zipfile.ZipFile(io.BytesIO(data))
    root = etree.fromstring(zf.read("word/document.xml"))
    starts, ends, refs, with_content = settling._scan_comments(root)
    assert starts == ends == refs
    assert starts == with_content, f"Empty comment range left behind: {starts - with_content}"
    if "word/comments.xml" in zf.namelist():
        known = {
            c.get(f"{{{W}}}id")
            for c in etree.fromstring(zf.read("word/comments.xml"))
            if c.tag == f"{{{W}}}comment"
        }
        assert known == refs and len(known) > 0, f"Unreferenced comments left behind: {known - refs}"
    else:
        assert not refs


def test_rejecting_inserted_paragraph_with_comment_leaves_nothing_behind():
    """Rejecting an insert_after paragraph carrying a comment leaves no empty paragraph and no stray comment markers."""
    raw = _docx(lambda d: d.add_paragraph("First paragraph."))
    blocks = reading.list_blocks(raw)
    edited, results = applying.apply_edits(
        raw,
        [
            {
                "comment_id": "cmt_1",
                "ref": blocks[0]["ref"],
                "old": "First paragraph.",
                "new": "Inserted second paragraph.",
                "action": "insert_after",
            }
        ],
        [
            {
                "comment_id": "cmt_1",
                "author_name": "Bo Park",
                "body": "Add second paragraph",
                "created_at": "2026-05-01T10:00:00+00:00",
            }
        ],
        asked_by="Ada Lovelace",
    )
    assert results[0]["status"] == "applied"
    check_word_rules(edited)

    rejected, _counts = settling.settle_changes(edited, accept=lambda _i: False)
    assert [p.text for p in docx.Document(io.BytesIO(rejected)).paragraphs] == ["First paragraph."]
    _assert_no_dangling_comments(rejected)
    assert "word/comments.xml" not in zipfile.ZipFile(io.BytesIO(rejected)).namelist()

    accepted, _counts = settling.settle_changes(edited, accept=lambda _i: True)
    assert [p.text for p in docx.Document(io.BytesIO(accepted)).paragraphs] == [
        "First paragraph.",
        "Inserted second paragraph.",
    ]
    _assert_no_dangling_comments(accepted)


def test_accept_and_reject_everything_leaves_exact_text_across_headings_lists_tables_and_comments(memo):
    """Accepting or rejecting all edits across headings, lists, tables, and multi-edit paragraphs leaves zero empty paragraphs or stray comment markers."""
    orig_body, orig_tables = _all_paragraphs(memo)
    comments = [{**COMMENT, "comment_id": f"cmt_{n}", "body": f"Review note {n}"} for n in range(1, 9)]
    edited, out = _apply(
        memo,
        _edit("p0", "Credit memo", "Q4 Credit memo", cid="cmt_1"),
        _edit("p0", "Credit memo", "Added intro one.\nAdded intro two.", cid="cmt_2", action="insert_after"),
        _edit("p1", "Net leverage", "Senior leverage", cid="cmt_3"),
        _edit("p1", "4.2x", "4.2x (pro forma)", cid="cmt_4"),
        _edit("p1", "below the covenant.", "below covenant.", cid="cmt_5"),
        _edit("p2", "First risk", "Middle risk", cid="cmt_6", action="insert_after"),
        _edit("p3", "Second risk", "", cid="cmt_7"),
        _edit("t4r1c1p0", "120.4", "125.0", cid="cmt_8"),
        _edit("t4r1c0p0", "FY25", "Audited", cid="cmt_8", action="insert_after"),
        _edit("p5", "Closing words.", "Postscript.", cid="cmt_2", action="insert_after"),
        comments=comments,
    )
    assert {o["status"] for o in out} == {"applied"}, out
    check_word_rules(edited)

    rejected = _all(edited, False)
    rej_body, rej_tables = _all_paragraphs(rejected)
    assert rej_body == orig_body
    assert rej_tables == orig_tables
    assert docx_review_changes.list_changes(rejected) == []
    _assert_no_dangling_comments(rejected)

    accepted = _all(edited, True)
    acc_body, acc_tables = _all_paragraphs(accepted)
    assert acc_body == [
        "Q4 Credit memo",
        "Added intro one.",
        "Added intro two.",
        "Senior leverage was 4.2x (pro forma) at close, below covenant.",
        "First risk",
        "Middle risk",
        "Closing words.",
        "Postscript.",
    ]
    assert acc_tables == [[["Year"], ["EBITDA"], ["FY25", "Audited"], ["125.0"]]]
    assert docx_review_changes.list_changes(accepted) == []
    _assert_no_dangling_comments(accepted)

    clean = _all(edited, False, remove_comments=True)
    assert _all_paragraphs(clean) == (orig_body, orig_tables)
    assert "word/comments.xml" not in zipfile.ZipFile(io.BytesIO(clean)).namelist()
    _assert_no_dangling_comments(clean)


def test_settling_cleans_orphaned_comment_markers_in_deleted_runs_and_table_rows():
    """Removing a tracked insertion or table row that held part of a comment cleans up orphaned markers and unused comments."""
    by = 'w:author="Cy" w:date="2026-01-01T00:00:00Z"'
    base = _raw(
        f'<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Keep </w:t></w:r>'
        f'<w:ins w:id="1" {by}><w:r><w:t>extra</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:ins></w:p>'
        f"<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid>"
        f"<w:tr><w:tc><w:p><w:r><w:t>Row 1</w:t></w:r></w:p></w:tc></w:tr>"
        f'<w:tr><w:trPr><w:ins w:id="2" {by}/></w:trPr><w:tc><w:p>'
        f'<w:commentRangeStart w:id="1"/><w:r><w:t>Row 2</w:t></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>'
        f"</w:p></w:tc></w:tr></w:tbl><w:p/>"
    )
    pkg = reading.Package(base, "DOCX")
    croot = etree.Element(f"{{{W}}}comments", nsmap={"w": W})
    for cid in ("0", "1"):
        c = etree.SubElement(croot, f"{{{W}}}comment")
        c.set(f"{{{W}}}id", cid)
        c.set(f"{{{W}}}author", "Cy")
        c.set(f"{{{W}}}date", "2026-01-01T00:00:00Z")
        p = etree.SubElement(c, f"{{{W}}}p")
        etree.SubElement(etree.SubElement(p, f"{{{W}}}r"), f"{{{W}}}t").text = f"Note {cid}"
    pkg.add(
        "word/comments.xml",
        croot,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml",
    )
    pkg.relate(reading.MAIN, f"{reading._RID}/comments", "comments.xml")
    with_comments = pkg.save()

    rejected = _all(with_comments, False)
    _assert_no_dangling_comments(rejected)
    assert "word/comments.xml" not in zipfile.ZipFile(io.BytesIO(rejected)).namelist()
    assert _texts(rejected) == ["Keep ", "Row 1"]


def test_accepting_deleted_final_paragraph_and_partial_settle_leave_no_blanks():
    """Deleting the last body paragraph (when not after a table) leaves no blank paragraph, and partial settling keeps surviving comments."""

    def build(d):
        d.add_paragraph("Keep this paragraph.")
        d.add_paragraph("Remove this final paragraph.")

    raw = _docx(build)
    edited, out = _apply(
        raw,
        _edit("p0", "Keep this paragraph.", "Inserted note.", cid="cmt_1", action="insert_after"),
        _edit("p1", "Remove this final paragraph.", "", cid="cmt_2"),
        comments=(
            {**COMMENT, "comment_id": "cmt_1", "body": "Add note"},
            {**COMMENT, "comment_id": "cmt_2", "body": "Drop final line"},
        ),
    )
    assert [o["status"] for o in out] == ["applied", "applied"]
    check_word_rules(edited)

    accepted = _all(edited, True)
    assert [p.text for p in docx.Document(io.BytesIO(accepted)).paragraphs] == [
        "Keep this paragraph.",
        "Inserted note.",
    ]
    _assert_no_dangling_comments(accepted)
    assert len(_xml(accepted, "word/comments.xml")) == 1

    rejected = _all(edited, False)
    assert [p.text for p in docx.Document(io.BytesIO(rejected)).paragraphs] == [
        "Keep this paragraph.",
        "Remove this final paragraph.",
    ]
    _assert_no_dangling_comments(rejected)
    assert len(_xml(rejected, "word/comments.xml")) == 1

    changes = docx_review_changes.list_changes(edited)
    mixed, counts = settling.settle_changes(
        edited, accept=lambda cid: changes[int(cid[1:])]["kind"] == "delete"
    )
    assert counts == {"accepted": 1, "rejected": 1, "left": 0, "unsupported": 0}
    assert [p.text for p in docx.Document(io.BytesIO(mixed)).paragraphs] == ["Keep this paragraph."]
    _assert_no_dangling_comments(mixed)
    assert "word/comments.xml" not in zipfile.ZipFile(io.BytesIO(mixed)).namelist()
