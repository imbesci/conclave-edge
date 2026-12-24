"""Tracked changes in Word files: what is written, that it is well formed for Word, and accepting and rejecting it."""

from __future__ import annotations

import io
import re
import zipfile
from pathlib import Path

import docx
import pytest
from edge_api import docx_review as dr
from edge_api.office_xml import CannotEdit
from lxml import etree

W = dr.W
NS = {"w": W}
COMMENT = {"comment_id": "cmt_1", "author_name": "Bo Park", "body": "Should be 4.8x", "created_at": "2026-05-01T10:00:00+00:00", "replies": [{"author_name": "Ada", "body": "Agreed"}]}


def _edit(ref, old, new, cid="cmt_1", **kw):
    return {"comment_id": cid, "ref": ref, "old": old, "new": new, **kw}


def _apply(data, *edits, comments=(COMMENT,)):
    return dr.apply_edits(data, list(edits), list(comments), asked_by="Ada Lovelace")


def _xml(data, name="word/document.xml"):
    return etree.fromstring(zipfile.ZipFile(io.BytesIO(data)).read(name))


def _texts(data):
    return [b["text"] for b in dr.list_blocks(data)]


def _all(data, accept, **kw):
    return dr.settle_changes(data, accept=lambda _i: accept, **kw)[0]


# ---------------------------------------------------------------- is it a file Word opens without repairing it?
_PPR = re.findall(r"\w+", """
    pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs
    suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid
    spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl
    divId cnfStyle rPr sectPr pPrChange
""")
_RPR = re.findall(r"\w+", """
    ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof
    snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em
    lang eastAsianLayout specVanish oMath rPrChange
""")


def check_word_rules(data: bytes) -> None:
    """The ordering, nesting and linking rules Word checks when it opens a file."""
    zf = zipfile.ZipFile(io.BytesIO(data))
    assert zf.testzip() is None and len(set(zf.namelist())) == len(zf.namelist())
    root = etree.fromstring(zf.read("word/document.xml"))

    def name(el):
        return etree.QName(el).localname

    for tag, order in (("pPr", _PPR), ("rPr", _RPR)):
        for el in root.iter(f"{{{W}}}{tag}"):
            at = [order.index(name(c)) for c in el if etree.QName(c).namespace == W and name(c) in order]
            assert at == sorted(at) and len(at) == len(set(at)), f"{tag}: {[name(c) for c in el]}"
    for el in root.iter(f"{{{W}}}p"):
        assert [name(c) for c in el].count("pPr") <= 1 and (el.find("w:pPr", NS) is None or el[0].tag.endswith("}pPr"))
    for el in root.iter(f"{{{W}}}r"):
        kids = [name(c) for c in el]
        assert kids.count("rPr") <= 1 and ("rPr" not in kids or kids[0] == "rPr")
        assert name(el.getparent()) in {"p", "ins", "del", "hyperlink", "sdtContent", "smartTag", "fldSimple", "moveTo", "moveFrom"}
    for el in root.iter(f"{{{W}}}t"):
        assert not [a for a in el.iterancestors() if name(a) == "del"], "live text inside a deletion"
    for el in root.iter(f"{{{W}}}delText"):
        assert [a for a in el.iterancestors() if name(a) == "del"], "deleted text outside a deletion"
    changes = [e for t in ("ins", "del") for e in root.iter(f"{{{W}}}{t}")]
    ids = [e.get(f"{{{W}}}id") for e in changes]
    assert len(ids) == len(set(ids)) and all(ids)
    for e in changes:
        assert e.get(f"{{{W}}}author") and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", e.get(f"{{{W}}}date"))
        assert name(e.getparent()) in {"rPr", "trPr"} or len(e), "an empty change"
    for tc in root.iter(f"{{{W}}}tc"):
        assert name([c for c in tc if name(c) in ("p", "tbl")][-1]) == "p"
    starts, ends, refs = ([e.get(f"{{{W}}}id") for e in root.iter(f"{{{W}}}{t}")] for t in ("commentRangeStart", "commentRangeEnd", "commentReference"))
    assert sorted(starts) == sorted(ends) == sorted(refs)
    if "word/comments.xml" in zf.namelist():
        known = [c.get(f"{{{W}}}id") for c in etree.fromstring(zf.read("word/comments.xml"))]
        assert set(refs) <= set(known) and len(known) == len(set(known))
        assert b"/word/comments.xml" in zf.read("[Content_Types].xml") and b"comments.xml" in zf.read("word/_rels/document.xml.rels")
    docx.Document(io.BytesIO(data))


# ---------------------------------------------------------------- documents
def _docx(build) -> bytes:
    d = docx.Document()
    build(d)
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()


def _memo(d):
    d.add_heading("Credit memo", 1)
    p = d.add_paragraph("Net leverage was ")
    p.add_run("4.").bold = True
    p.add_run("2x").italic = True
    p.add_run(" at close, below the covenant.")
    d.add_paragraph("First risk", style="List Bullet")
    d.add_paragraph("Second risk", style="List Bullet")
    t = d.add_table(rows=2, cols=2)
    t.style = "Table Grid"
    t.cell(0, 0).text, t.cell(0, 1).text = "Year", "EBITDA"
    t.cell(1, 0).text, t.cell(1, 1).text = "FY25", "120.4"
    d.add_paragraph("Closing words.")
    d.sections[0].header.paragraphs[0].text = "Confidential"


@pytest.fixture(scope="module")
def memo() -> bytes:
    return _docx(_memo)


def _raw(body: str) -> bytes:
    """A document with exactly this XML in its body."""
    data = _docx(lambda d: None)
    src, out = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    xml = f'<w:document xmlns:w="{W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with zipfile.ZipFile(out, "w") as zf:
        for n in src.namelist():
            zf.writestr(n, xml if n == "word/document.xml" else src.read(n))
    return out.getvalue()


def test_blocks_name_paragraphs_and_cells(memo):
    blocks = {b["ref"]: (b["text"], b["place"]) for b in dr.list_blocks(memo)}
    assert blocks["p1"] == ("Net leverage was 4.2x at close, below the covenant.", "Paragraph 2")
    assert blocks["t4r1c1p0"] == ("120.4", "Table 1, row 2, column 2")
    assert blocks["p5"][0] == "Closing words."


def test_a_change_across_split_runs_keeps_formatting_and_the_rest_of_the_file(memo):
    data, (o,) = _apply(memo, _edit("p1", "leverage was 4.2x at", "leverage was 4.8x at"))
    assert o["status"] == "applied" and o["place"] == "Paragraph 2"
    check_word_rules(data)
    p = _xml(data).findall(".//w:p", NS)[1]
    assert "".join(p.xpath(".//w:delText/text()", namespaces=NS)) == "4.2x"  # only the word that changed
    assert p.xpath(".//w:ins//w:t/text()", namespaces=NS) == ["4.8x"]
    # The deleted pieces keep bold and italic, and the new word looks like the one it stands next to.
    deleted = p.findall(".//w:del/w:r", NS)
    assert deleted[0].find("w:rPr/w:b", NS) is not None and deleted[1].find("w:rPr/w:i", NS) is not None
    assert p.find(".//w:ins/w:r/w:rPr", NS) is not None
    before, after = zipfile.ZipFile(io.BytesIO(memo)), zipfile.ZipFile(io.BytesIO(data))
    changed = {n for n in before.namelist() if before.read(n) != after.read(n)}
    assert changed == {"word/document.xml", "[Content_Types].xml", "word/_rels/document.xml.rels"}
    comment = _xml(data, "word/comments.xml")[0]
    assert comment.get(f"{{{W}}}author") == "Bo Park" and "".join(comment.itertext()) == "Should be 4.8xAda: Agreed"
    assert _all(data, True) != data and _texts(_all(data, True))[1] == "Net leverage was 4.8x at close, below the covenant."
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
        _edit("p0", "Credit memo", "The borrower sells parts.\nIt is rated B.", "cmt_2", action="insert_after"),
        comments=(COMMENT, second),
    )
    assert {o["status"] for o in out} == {"applied"}
    check_word_rules(data)
    assert len(_xml(data, "word/comments.xml")) == 2
    done = _texts(_all(data, True))
    assert done == [
        "Credit memo", "The borrower sells parts.", "It is rated B.", "Senior leverage was 4.2x at close, above the covenant.",
        "First risk", "Year", "EBITDA", "FY25", "121.0", "Closing words.",
    ]
    assert _texts(_all(data, False)) == _texts(memo)
    # A paragraph added under a heading is body text, not another heading.
    added = _xml(data).findall(".//w:p", NS)[1]
    assert added.find("w:pPr/w:pStyle", NS) is None
    for clean in (_all(data, True), _all(data, False)):
        check_word_rules(clean)
        assert dr.list_changes(clean) == [] and b"w:ins" not in zipfile.ZipFile(io.BytesIO(clean)).read("word/document.xml")


def test_changes_are_listed_in_their_sentence_and_settled_one_by_one(memo):
    data, _ = _apply(memo, _edit("p1", "4.2x at close, below", "4.8x at close, above"), _edit("p5", "Closing words.", "Final words."))
    a, b = dr.list_changes(data)
    assert (a["kind"], a["before"], a["after"], a["place"]) == ("replace", "4.2xbelow", "4.8xabove", "Paragraph 2")
    assert a["lead"].endswith("Net leverage was ") and b["lead"] == "" and "Ada Lovelace" in a["author"]
    one, counts = dr.settle_changes(data, accept=lambda i: {"c0": True}.get(i))
    assert counts == {"accepted": 1, "rejected": 0, "left": 1}
    check_word_rules(one)
    assert _texts(one)[1].startswith("Net leverage was 4.8x at close, above") and len(dr.list_changes(one)) == 1
    final = _all(one, False, remove_comments=True)
    check_word_rules(final)
    names = zipfile.ZipFile(io.BytesIO(final)).namelist()
    assert "word/comments.xml" not in names and b"comments" not in zipfile.ZipFile(io.BytesIO(final)).read("[Content_Types].xml")
    assert _texts(final)[-1] == "Closing words."


def test_awkward_runs(memo):
    """Tabs, breaks, footnote marks, fields, links and text somebody else is already tracking."""
    data = _raw(
        '<w:p><w:r><w:t>Debt</w:t><w:tab/><w:t>was 4</w:t><w:footnoteReference w:id="2"/><w:t>.2</w:t></w:r>'
        '<w:hyperlink r:id="rIdX"><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>x per</w:t></w:r></w:hyperlink><w:r><w:t xml:space="preserve"> lender</w:t></w:r></w:p>'
        '<w:p><w:r><w:t xml:space="preserve">Rate is </w:t></w:r><w:ins w:id="7" w:author="Cy" w:date="2026-01-01T00:00:00Z"><w:r><w:t>about five percent</w:t></w:r></w:ins>'
        '<w:del w:id="8" w:author="Cy" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>six</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> today</w:t></w:r></w:p>'
        '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>12</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> pages</w:t></w:r></w:p>'
        '<w:p><w:sdt><w:sdtContent><w:r><w:t>In a control</w:t></w:r></w:sdtContent></w:sdt></w:p>'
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
    assert not [a for a in ref.iterancestors() if a.tag == f"{{{W}}}del"]  # the footnote survives
    assert not [f for f in root.iter(f"{{{W}}}fldChar") if [a for a in f.iterancestors() if a.tag == f"{{{W}}}del"]]
    # The other person's changes are still theirs, and separate from ours.
    assert {c["author"] for c in dr.list_changes(new)} == {"Cy", "Conclave agent for Ada Lovelace"}
    assert _texts(_all(new, True)) == ["Debt was 4.8x per bank", "Rate is about six percent today", "14 pages", "In the control"]
    ours = {c["id"] for c in dr.list_changes(new) if c["author"] != "Cy"}
    back, _ = dr.settle_changes(new, accept=lambda i: False if i in ours else None)
    check_word_rules(back)
    assert _texts(back) == _texts(data)
    assert _texts(_all(new, False)) == ["Debt\twas 4.2x per lender", "Rate is six today", "12 pages", "In a control"]


def test_changes_other_people_tracked_in_word():
    by = 'w:author="Cy" w:date="2026-01-01T00:00:00Z"'
    data = _raw(
        f'<w:p><w:pPr><w:rPr><w:del w:id="1" {by}/></w:rPr></w:pPr><w:r><w:t>One</w:t></w:r></w:p><w:p><w:r><w:t>Two</w:t></w:r></w:p>'
        f'<w:p><w:moveFromRangeStart w:id="2" w:name="m1" {by}/><w:moveFrom w:id="3" {by}><w:r><w:t>Moved</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="2"/><w:r><w:t>here</w:t></w:r></w:p>'
        f'<w:p><w:moveToRangeStart w:id="4" w:name="m1" {by}/><w:moveTo w:id="5" {by}><w:r><w:t>Moved</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="4"/></w:p>'
        f'<w:p><w:r><w:rPr><w:b/><w:rPrChange w:id="6" {by}><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr><w:t>Styled</w:t></w:r></w:p>'
        f'<w:tbl><w:tblPr/><w:tblGrid><w:gridCol/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Row 1</w:t></w:r></w:p></w:tc></w:tr>'
        f'<w:tr><w:trPr><w:ins w:id="9" {by}/></w:trPr><w:tc><w:p><w:r><w:t>Row 2</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>'
    )
    assert [c["kind"] for c in dr.list_changes(data)] == ["delete", "replace", "format", "insert"]
    yes, no = _all(data, True), _all(data, False)
    assert _texts(yes) == ["OneTwo", "here", "Moved", "Styled", "Row 1", "Row 2"]
    assert _texts(no) == ["One", "Two", "Movedhere", "Styled", "Row 1"]
    assert _xml(yes).find(".//w:rPr/w:b", NS) is not None and _xml(no).find(".//w:rPr/w:i", NS) is not None
    for x in (yes, no):
        check_word_rules(x)
        assert dr.list_changes(x) == [] and b"moveFromRange" not in zipfile.ZipFile(io.BytesIO(x)).read("word/document.xml")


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
    for bad in (b"", b"PK\x03\x04 nonsense", b"plain text", swap("word/document.xml", bomb), swap("word/document.xml", bomb.encode("utf-16")), swap("word/document.xml", "<w:oops"), swap("../evil.xml", "x")):
        with pytest.raises(CannotEdit):
            dr.list_blocks(bad)
    with pytest.raises(CannotEdit, match="signed"):
        _apply(swap("_xmlsignatures/sig1.xml", "<x/>"), _edit("p1", "4.2x", "4.8x"))
    # Characters XML can't hold never reach the file, and markup in the new text is only text.
    data, _ = _apply(memo, _edit("p5", "Closing words.", "A \x07<w:b/> & B\ttab\nline"))
    check_word_rules(data)
    assert _texts(_all(data, True))[-1] == "A <w:b/> & B\ttab\nline"


@pytest.mark.parametrize("path", sorted((Path(__file__).parent / "fixtures" / "office").glob("*.docx")), ids=lambda p: p.stem)
def test_documents_from_the_office_tools(path):
    """Files as the sandbox's Office tools and Word write them: every paragraph can be changed, then accepted or rejected."""
    data = path.read_bytes()
    blocks = dr.list_blocks(data)
    assert len(blocks) > 5
    edits = [_edit(b["ref"], b["text"], b["text"] + " (checked)") for b in blocks]
    new, out = _apply(data, *edits)
    assert {o["status"] for o in out} == {"applied"}
    check_word_rules(new)
    ours = {c["id"] for c in dr.list_changes(new) if c["author"].startswith(dr.AGENT)}
    assert _texts(dr.settle_changes(new, accept=lambda i: False if i in ours else None)[0]) == [b["text"] for b in blocks]
    assert _texts(_all(new, True)) == [b["text"] + " (checked)" for b in blocks]


def test_bad_edit_in_word_batch_is_refused_without_sinking_the_rest(memo, monkeypatch):
    """Malformed edits, unsupported actions, overlong text, and unexpected single-edit failures leave other edits intact."""
    real_insert = dr._insert

    def flaky_insert(p, at, text, mark, after):
        if "BOOM" in text:
            raise ValueError("simulated edit error")
        return real_insert(p, at, text, mark, after)

    monkeypatch.setattr(dr, "_insert", flaky_insert)
    new, out = _apply(
        memo,
        "not-a-dict",  # type: ignore[arg-type]
        _edit("p1", "4.2x", "4.9x", action="unknown_action"),
        _edit("p2", "First risk", "First risk\x07"),
        _edit("p3", "Second risk", "x" * 100_001),
        _edit("p1", "below the covenant", "BOOM"),
        _edit("p1", "Net leverage", "Gross leverage"),
        _edit("p5", "Closing words.", "Final words."),
    )
    assert [o["status"] for o in out] == ["refused", "refused", "refused", "refused", "refused", "applied", "applied"], out
    assert all(o["reason"] for o in out[:5])
    check_word_rules(new)
    assert _texts(_all(new, True))[1] == "Gross leverage was 4.2x at close, below the covenant."
    assert _texts(_all(new, True))[-1] == "Final words."
    assert _texts(_all(new, False)) == _texts(memo)
