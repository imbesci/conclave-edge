from __future__ import annotations

import io
import zipfile
from pathlib import Path

import docx
import pytest
from edge_api.office.docx_review import applying, reading, settling, tracked_edits
from edge_api.office.docx_review import changes as docx_review_changes
from edge_api.office.office_xml import CannotEdit
from lxml import etree

from tests.documents.word.helpers import _all, _apply, _edit, _raw, _texts, _xml, check_word_rules
from tests.documents.word.xml_checks import NS, W


def test_changes_other_people_tracked_in_word():
    by = 'w:author="Cy" w:date="2026-01-01T00:00:00Z"'
    data = _raw(
        f'<w:p><w:pPr><w:rPr><w:del w:id="1" {by}/></w:rPr></w:pPr><w:r><w:t>One</w:t></w:r></w:p><w:p><w:r><w:t>Two</w:t></w:r></w:p>'
        f'<w:p><w:moveFromRangeStart w:id="2" w:name="m1" {by}/><w:moveFrom w:id="3" {by}><w:r><w:t>Moved</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="2"/><w:r><w:t>here</w:t></w:r></w:p>'
        f'<w:p><w:moveToRangeStart w:id="4" w:name="m1" {by}/><w:moveTo w:id="5" {by}><w:r><w:t>Moved</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="4"/></w:p>'
        f'<w:p><w:r><w:rPr><w:b/><w:rPrChange w:id="6" {by}><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr><w:t>Styled</w:t></w:r></w:p>'
        f"<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Row 1</w:t></w:r></w:p></w:tc></w:tr>"
        f'<w:tr><w:trPr><w:ins w:id="9" {by}/></w:trPr><w:tc><w:p><w:r><w:t>Row 2</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>'
    )
    assert [c["kind"] for c in docx_review_changes.list_changes(data)] == [
        "delete",
        "replace",
        "format",
        "insert",
    ]
    yes, no = _all(data, True), _all(data, False)
    assert _texts(yes) == ["OneTwo", "here", "Moved", "Styled", "Row 1", "Row 2"]
    assert _texts(no) == ["One", "Two", "Movedhere", "Styled", "Row 1"]
    assert _xml(yes).find(".//w:rPr/w:b", NS) is not None and _xml(no).find(".//w:rPr/w:i", NS) is not None
    for x in (yes, no):
        check_word_rules(x)
        assert docx_review_changes.list_changes(x) == [] and b"moveFromRange" not in zipfile.ZipFile(
            io.BytesIO(x)
        ).read("word/document.xml")


BY = 'w:author="Cy" w:date="2026-01-01T00:00:00Z"'


def _table(*rows: tuple, after: str = "<w:p/>") -> str:
    """A table from rows of (text, mark in the cell's properties)."""
    cells = "".join(
        "<w:tr>"
        + "".join(
            f"<w:tc><w:tcPr>{mark}</w:tcPr><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>"
            for text, mark in row
        )
        + "</w:tr>"
        for row in rows
    )
    return f"<w:tbl><w:tblPr/><w:tblGrid/>{cells}</w:tbl>{after}"


def test_a_tracked_table_column_is_one_change_that_can_be_settled():
    gone, new = f'<w:cellDel w:id="1" {BY}/>', f'<w:cellIns w:id="2" {BY}/>'
    data = _raw(
        _table((("Fee", ""), ("Old", gone), ("New", new)), (("Agency", ""), ("1.25%", gone), ("1.50%", new)))
    )
    changes = docx_review_changes.list_changes(data)
    assert [(c["kind"], c["place"], c["before"], c["after"]) for c in changes] == [
        ("delete", "Table 1, column 2", "Old | 1.25%", ""),
        ("insert", "Table 1, column 3", "", "New | 1.50%"),
    ]
    yes, counts = settling.settle_changes(data, accept=lambda _i: True)
    assert counts == {"accepted": 2, "rejected": 0, "left": 0, "unsupported": 0}
    assert _texts(yes) == ["Fee", "New", "Agency", "1.50%"]
    assert _texts(_all(data, False)) == ["Fee", "Old", "Agency", "1.25%"]
    for x in (yes, _all(data, False)):
        check_word_rules(x)
        assert not _xml(x).xpath("//w:cellIns | //w:cellDel", namespaces=NS)


def test_a_table_goes_with_its_last_tracked_cell_even_when_its_row_was_deleted_too():
    gone = f'<w:cellDel w:id="1" {BY}/>'
    inner = _table((("Inner", gone),), after="").replace(
        "<w:tr>", f'<w:tr><w:trPr><w:del w:id="3" {BY}/></w:trPr>'
    )
    data = _raw(
        f"<w:tbl><w:tblPr/><w:tblGrid/><w:tr><w:tc>{inner}</w:tc></w:tr></w:tbl><w:p><w:r><w:t>End</w:t></w:r></w:p>"
    )
    out = _all(data, True)
    assert _texts(out) == ["End"] and _xml(out).find(".//w:tc/w:p", NS) is not None


def test_changes_only_word_can_settle_are_counted():
    merge = f'<w:cellMerge w:id="1" {BY} w:vMerge="cont"/>'
    data = _raw(
        _table((("One", merge),)) + f'<w:p><w:ins w:id="2" {BY}><w:r><w:t>New</w:t></w:r></w:ins></w:p>'
    )
    changes, only_in_word = docx_review_changes.read_changes(data)
    assert len(changes) == 1 and only_in_word == 1
    assert settling.settle_changes(data, accept=lambda _i: True)[1] == {
        "accepted": 1,
        "rejected": 0,
        "left": 0,
        "unsupported": 1,
    }


def test_rejecting_a_page_setup_change_keeps_the_header_and_footer(memo):
    change = f'<w:sectPrChange w:id="900" {BY}><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:sectPrChange>'
    src, out = zipfile.ZipFile(io.BytesIO(memo)), io.BytesIO()
    with zipfile.ZipFile(out, "w") as zf:
        for n in src.namelist():
            part = src.read(n)
            zf.writestr(
                n,
                part.replace(b"</w:sectPr>", change.encode() + b"</w:sectPr>")
                if n == "word/document.xml"
                else part,
            )
    after = _all(out.getvalue(), False)
    section = _xml(after).find("w:body/w:sectPr", NS)
    assert [etree.QName(n).localname for n in section] == ["headerReference", "pgSz"]
    assert docx.Document(io.BytesIO(after)).sections[0].header.paragraphs[0].text == "Confidential"


def test_rejecting_formatting_leaves_an_insertion_beside_it_to_decide():
    data = _raw(
        f'<w:p><w:pPr><w:rPr><w:ins w:id="1" {BY}/><w:b/><w:rPrChange w:id="2" {BY}><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr></w:pPr>'
        "<w:r><w:t>One</w:t></w:r></w:p><w:p><w:r><w:t>Two</w:t></w:r></w:p>"
    )
    kinds = {c["id"]: c["kind"] for c in docx_review_changes.list_changes(data)}
    one, _counts = settling.settle_changes(data, accept=lambda i: False if kinds[i] == "format" else None)
    assert [c["kind"] for c in docx_review_changes.list_changes(one)] == ["insert"]
    assert _texts(_all(data, False)) == ["OneTwo"]


def test_hostile_and_unsupported_files_are_refused(memo):
    def swap(name, content):
        src, out = zipfile.ZipFile(io.BytesIO(memo)), io.BytesIO()
        with zipfile.ZipFile(out, "w") as zf:
            for n in src.namelist():
                zf.writestr(n, content if n == name else src.read(n))
            if name not in src.namelist():
                zf.writestr(name, content)
        return out.getvalue()

    bomb = f'<!DOCTYPE d [<!ENTITY a "aaaa"><!ENTITY b SYSTEM "file:///etc/passwd">]><w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>&a;&b;</w:t></w:r></w:p></w:body></w:document>'
    for bad in (
        b"",
        b"PK\x03\x04 nonsense",
        b"plain text",
        swap("word/document.xml", bomb),
        swap("word/document.xml", bomb.encode("utf-16")),
        swap("word/document.xml", "<w:oops"),
        swap("../evil.xml", "x"),
    ):
        with pytest.raises(CannotEdit):
            reading.list_blocks(bad)
    with pytest.raises(CannotEdit, match="signed"):
        _apply(swap("_xmlsignatures/sig1.xml", "<x/>"), _edit("p1", "4.2x", "4.8x"))
    data, _ = _apply(memo, _edit("p5", "Closing words.", "A \x07<w:b/> & B\ttab\nline"))
    check_word_rules(data)
    assert _texts(_all(data, True))[-1] == "A <w:b/> & B\ttab\nline"


@pytest.mark.parametrize(
    "path", sorted((Path(__file__).parents[2] / "fixtures" / "office").glob("*.docx")), ids=lambda p: p.stem
)
def test_documents_from_the_office_tools(path):
    """Files as the sandbox's Office tools and Word write them: every paragraph can be changed, then accepted or rejected."""
    data = path.read_bytes()
    blocks = reading.list_blocks(data)
    assert len(blocks) > 5
    edits = [_edit(b["ref"], b["text"], b["text"] + " (checked)") for b in blocks]
    new, out = _apply(data, *edits)
    assert {o["status"] for o in out} == {"applied"}
    check_word_rules(new)
    ours = {c["id"] for c in docx_review_changes.list_changes(new) if c["author"].startswith(reading.AGENT)}
    assert _texts(settling.settle_changes(new, accept=lambda i: False if i in ours else None)[0]) == [
        b["text"] for b in blocks
    ]
    assert _texts(_all(new, True)) == [b["text"] + " (checked)" for b in blocks]


def test_bad_edit_in_word_batch_is_refused_without_sinking_the_rest(memo, monkeypatch):
    """Malformed edits, unsupported actions, overlong text, and unexpected single-edit failures leave other edits intact."""
    real_insert = tracked_edits._insert

    def flaky_insert(p, at, text, mark, after):
        if "BOOM" in text:
            raise ValueError("simulated edit error")
        return real_insert(p, at, text, mark, after)

    monkeypatch.setattr(applying, "_insert", flaky_insert)
    new, out = _apply(
        memo,
        "not-a-dict",
        _edit("p1", "4.2x", "4.9x", action="unknown_action"),
        _edit("p2", "First risk", "First risk\x07"),
        _edit("p3", "Second risk", "x" * 100_001),
        _edit("p1", "below the covenant", "BOOM"),
        _edit("p1", "Net leverage", "Gross leverage"),
        _edit("p5", "Closing words.", "Final words."),
    )
    assert [o["status"] for o in out] == [
        "refused",
        "refused",
        "refused",
        "refused",
        "refused",
        "applied",
        "applied",
    ], out
    assert all(o["reason"] for o in out[:5])
    check_word_rules(new)
    assert _texts(_all(new, True))[1] == "Gross leverage was 4.2x at close, below the covenant."
    assert _texts(_all(new, True))[-1] == "Final words."
    assert _texts(_all(new, False)) == _texts(memo)
