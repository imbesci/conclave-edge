from __future__ import annotations

import io
import zipfile

from edge_api.office.docx_review import changes as docx_review_changes
from edge_api.office.docx_review import reading

from tests.documents.word.helpers import COMMENT, _all, _apply, _edit, _texts, _xml, check_word_rules
from tests.documents.word.xml_checks import NS, W


def test_blocks_name_paragraphs_and_cells(memo):
    blocks = {b["ref"]: (b["text"], b["place"]) for b in reading.list_blocks(memo)}
    assert blocks["p1"] == ("Net leverage was 4.2x at close, below the covenant.", "Paragraph 2")
    assert blocks["t4r1c1p0"] == ("120.4", "Table 1, row 2, column 2")
    assert blocks["p5"][0] == "Closing words."


def test_a_change_across_split_runs_keeps_formatting_and_the_rest_of_the_file(memo):
    data, (o,) = _apply(memo, _edit("p1", "leverage was 4.2x at", "leverage was 4.8x at"))
    assert o["status"] == "applied" and o["place"] == "Paragraph 2"
    check_word_rules(data)
    p = _xml(data).findall(".//w:p", NS)[1]
    assert "".join(p.xpath(".//w:delText/text()", namespaces=NS)) == "4.2x"
    assert p.xpath(".//w:ins//w:t/text()", namespaces=NS) == ["4.8x"]
    deleted = p.findall(".//w:del/w:r", NS)
    assert deleted[0].find("w:rPr/w:b", NS) is not None and deleted[1].find("w:rPr/w:i", NS) is not None
    assert p.find(".//w:ins/w:r/w:rPr", NS) is not None
    before, after = zipfile.ZipFile(io.BytesIO(memo)), zipfile.ZipFile(io.BytesIO(data))
    changed = {n for n in before.namelist() if before.read(n) != after.read(n)}
    assert changed == {"word/document.xml", "[Content_Types].xml", "word/_rels/document.xml.rels"}
    comment = _xml(data, "word/comments.xml")[0]
    assert (
        comment.get(f"{{{W}}}author") == "Bo Park"
        and "".join(comment.itertext()) == "Should be 4.8xAda: Agreed"
    )
    assert (
        _all(data, True) != data
        and _texts(_all(data, True))[1] == "Net leverage was 4.8x at close, below the covenant."
    )
    assert _texts(_all(data, False)) == _texts(memo)


def test_edits_that_no_longer_fit_are_refused(memo):
    data, out = _apply(
        memo,
        _edit("p1", "3.1x", "4.8x"),
        _edit("p99", "x", "y"),
        _edit("p2", "First risk", "First risk"),
        _edit("p5", "s", "z"),
        _edit("p1", "below the covenant", "above the covenant"),
        _edit("p1", "the covenant.", "it."),
    )
    assert [o["status"] for o in out] == ["refused"] * 4 + ["applied", "refused"]
    assert "more than once" in out[3]["reason"] and "overlaps" in out[5]["reason"]
    check_word_rules(data)
    unchanged, out = _apply(memo, _edit("p1", "3.1x", "4.8x"))
    assert unchanged is memo and out[0]["status"] == "refused"


def test_several_edits_in_one_paragraph_tables_lists_and_new_paragraphs(memo):
    second = {**COMMENT, "comment_id": "cmt_2", "body": "Say why"}
    data, out = _apply(
        memo,
        _edit("p1", "Net leverage", "Senior leverage"),
        _edit("p1", "below the covenant", "above the covenant"),
        _edit("t4r1c1p0", "120.4", "121.0"),
        _edit("p3", "Second risk", "", "cmt_2"),
        _edit(
            "p0", "Credit memo", "The borrower sells parts.\nIt is rated B.", "cmt_2", action="insert_after"
        ),
        comments=(COMMENT, second),
    )
    assert {o["status"] for o in out} == {"applied"}
    check_word_rules(data)
    assert len(_xml(data, "word/comments.xml")) == 2
    done = _texts(_all(data, True))
    assert done == [
        "Credit memo",
        "The borrower sells parts.",
        "It is rated B.",
        "Senior leverage was 4.2x at close, above the covenant.",
        "First risk",
        "Year",
        "EBITDA",
        "FY25",
        "121.0",
        "Closing words.",
    ]
    assert _texts(_all(data, False)) == _texts(memo)
    added = _xml(data).findall(".//w:p", NS)[1]
    assert added.find("w:pPr/w:pStyle", NS) is None
    for clean in (_all(data, True), _all(data, False)):
        check_word_rules(clean)
        assert docx_review_changes.list_changes(clean) == [] and b"w:ins" not in zipfile.ZipFile(
            io.BytesIO(clean)
        ).read("word/document.xml")
