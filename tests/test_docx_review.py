"""Tracked changes in Word files: what is written, that it is well formed for Word, and accepting and rejecting it."""

from __future__ import annotations

import io
import re
import zipfile
from pathlib import Path

import docx
import pytest
from edge_api.office.docx_review import applying, reading, settling, tracked_edits
from edge_api.office.docx_review import changes as docx_review_changes
from edge_api.office.office_xml import CannotEdit
from lxml import etree

W = reading.W
NS = {"w": W}
COMMENT = {
    "comment_id": "cmt_1",
    "author_name": "Bo Park",
    "body": "Should be 4.8x",
    "created_at": "2026-05-01T10:00:00+00:00",
    "replies": [{"author_name": "Ada", "body": "Agreed"}],
}


def _edit(ref, old, new, cid="cmt_1", **kw):
    return {"comment_id": cid, "ref": ref, "old": old, "new": new, **kw}


def _apply(data, *edits, comments=(COMMENT,)):
    return applying.apply_edits(data, list(edits), list(comments), asked_by="Ada Lovelace")


def _xml(data, name="word/document.xml"):
    return etree.fromstring(zipfile.ZipFile(io.BytesIO(data)).read(name))


def _texts(data):
    return [b["text"] for b in reading.list_blocks(data)]


def _all(data, accept, **kw):
    return settling.settle_changes(data, accept=lambda _i: accept, **kw)[0]


_PPR = re.findall(
    r"\w+",
    """
    pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs
    suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid
    spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl
    divId cnfStyle rPr sectPr pPrChange
""",
)
_RPR = re.findall(
    r"\w+",
    """
    ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof
    snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em
    lang eastAsianLayout specVanish oMath rPrChange
""",
)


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
        assert [name(c) for c in el].count("pPr") <= 1 and (
            el.find("w:pPr", NS) is None or el[0].tag.endswith("}pPr")
        )
    for el in root.iter(f"{{{W}}}r"):
        kids = [name(c) for c in el]
        assert kids.count("rPr") <= 1 and ("rPr" not in kids or kids[0] == "rPr")
        assert name(el.getparent()) in {
            "p",
            "ins",
            "del",
            "hyperlink",
            "sdtContent",
            "smartTag",
            "fldSimple",
            "moveTo",
            "moveFrom",
        }
    for el in root.iter(f"{{{W}}}t"):
        assert not [a for a in el.iterancestors() if name(a) == "del"], "live text inside a deletion"
    for el in root.iter(f"{{{W}}}delText"):
        assert [a for a in el.iterancestors() if name(a) == "del"], "deleted text outside a deletion"
    changes = [e for t in ("ins", "del") for e in root.iter(f"{{{W}}}{t}")]
    ids = [e.get(f"{{{W}}}id") for e in changes]
    assert len(ids) == len(set(ids)) and all(ids)
    for e in changes:
        assert e.get(f"{{{W}}}author") and re.fullmatch(
            r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", e.get(f"{{{W}}}date")
        )
        assert name(e.getparent()) in {"rPr", "trPr"} or len(e), "an empty change"
    for tc in root.iter(f"{{{W}}}tc"):
        assert name([c for c in tc if name(c) in ("p", "tbl")][-1]) == "p"
    starts, ends, refs = (
        [e.get(f"{{{W}}}id") for e in root.iter(f"{{{W}}}{t}")]
        for t in ("commentRangeStart", "commentRangeEnd", "commentReference")
    )
    assert sorted(starts) == sorted(ends) == sorted(refs)
    if "word/comments.xml" in zf.namelist():
        known = [c.get(f"{{{W}}}id") for c in etree.fromstring(zf.read("word/comments.xml"))]
        assert set(refs) <= set(known) and len(known) == len(set(known))
        assert b"/word/comments.xml" in zf.read("[Content_Types].xml") and b"comments.xml" in zf.read(
            "word/_rels/document.xml.rels"
        )
    docx.Document(io.BytesIO(data))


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
    "path", sorted((Path(__file__).parent / "fixtures" / "office").glob("*.docx")), ids=lambda p: p.stem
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
