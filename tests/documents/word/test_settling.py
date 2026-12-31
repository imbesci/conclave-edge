from __future__ import annotations

import io
import zipfile

from edge_api.office.docx_review import changes as docx_review_changes
from edge_api.office.docx_review import settling

from tests.documents.word.helpers import _all, _apply, _edit, _raw, _texts, _xml, check_word_rules
from tests.documents.word.xml_checks import NS, W


def test_changes_are_listed_in_their_sentence_and_settled_one_by_one(memo):
    data, _ = _apply(
        memo,
        _edit("p1", "4.2x at close, below", "4.8x at close, above"),
        _edit("p5", "Closing words.", "Final words."),
    )
    a, b = docx_review_changes.list_changes(data)
    assert (a["kind"], a["before"], a["after"], a["place"]) == (
        "replace",
        "4.2xbelow",
        "4.8xabove",
        "Paragraph 2",
    )
    assert a["lead"].endswith("Net leverage was ") and b["lead"] == "" and "Ada Lovelace" in a["author"]
    one, counts = settling.settle_changes(data, accept=lambda i: {"c0": True}.get(i))
    assert counts == {"accepted": 1, "rejected": 0, "left": 1, "unsupported": 0}
    check_word_rules(one)
    assert (
        _texts(one)[1].startswith("Net leverage was 4.8x at close, above")
        and len(docx_review_changes.list_changes(one)) == 1
    )
    final = _all(one, False, remove_comments=True)
    check_word_rules(final)
    names = zipfile.ZipFile(io.BytesIO(final)).namelist()
    assert "word/comments.xml" not in names and b"comments" not in zipfile.ZipFile(io.BytesIO(final)).read(
        "[Content_Types].xml"
    )
    assert _texts(final)[-1] == "Closing words."


def test_awkward_runs(memo):
    """Tabs, breaks, footnote marks, fields, links and text somebody else is already tracking."""
    data = _raw(
        '<w:p><w:r><w:t>Debt</w:t><w:tab/><w:t>was 4</w:t><w:footnoteReference w:id="2"/><w:t>.2</w:t></w:r>'
        '<w:hyperlink r:id="rIdX"><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>x per</w:t></w:r></w:hyperlink><w:r><w:t xml:space="preserve"> lender</w:t></w:r></w:p>'
        '<w:p><w:r><w:t xml:space="preserve">Rate is </w:t></w:r><w:ins w:id="7" w:author="Cy" w:date="2026-01-01T00:00:00Z"><w:r><w:t>about five percent</w:t></w:r></w:ins>'
        '<w:del w:id="8" w:author="Cy" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>six</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> today</w:t></w:r></w:p>'
        '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>12</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> pages</w:t></w:r></w:p>'
        "<w:p><w:sdt><w:sdtContent><w:r><w:t>In a control</w:t></w:r></w:sdtContent></w:sdt></w:p>"
    )
    assert _texts(data)[:2] == ["Debt\twas 4.2x per lender", "Rate is about five percent today"]
    new, out = _apply(
        data,
        _edit("p0", "Debt was 4.2x per lender", "Debt was 4.8x per bank"),
        _edit("p1", "about five percent", "about six percent"),
        _edit("p2", "12 pages", "14 pages"),
        _edit("p3", "a control", "the control"),
    )
    assert {o["status"] for o in out} == {"applied"}, out
    check_word_rules(new)
    root = _xml(new)
    ref = root.find(".//w:footnoteReference", NS)
    assert not [a for a in ref.iterancestors() if a.tag == f"{{{W}}}del"]
    assert not [
        f for f in root.iter(f"{{{W}}}fldChar") if [a for a in f.iterancestors() if a.tag == f"{{{W}}}del"]
    ]
    assert {c["author"] for c in docx_review_changes.list_changes(new)} == {
        "Cy",
        "Conclave agent for Ada Lovelace",
    }
    assert _texts(_all(new, True)) == [
        "Debt was 4.8x per bank",
        "Rate is about six percent today",
        "14 pages",
        "In the control",
    ]
    ours = {c["id"] for c in docx_review_changes.list_changes(new) if c["author"] != "Cy"}
    back, _ = settling.settle_changes(new, accept=lambda i: False if i in ours else None)
    check_word_rules(back)
    assert _texts(back) == _texts(data)
    assert _texts(_all(new, False)) == [
        "Debt\twas 4.2x per lender",
        "Rate is six today",
        "12 pages",
        "In a control",
    ]
