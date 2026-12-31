"""Tracked changes in Word files: what is written, that it is well formed for Word, and accepting and rejecting it."""

from __future__ import annotations

import io
import re
import zipfile

import docx
from edge_api.office.docx_review import applying, reading, settling
from lxml import etree

from tests.documents.word.xml_checks import NS, W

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


def _raw(body: str) -> bytes:
    """A document with exactly this XML in its body."""
    data = _docx(lambda d: None)
    src, out = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    xml = f'<w:document xmlns:w="{W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with zipfile.ZipFile(out, "w") as zf:
        for n in src.namelist():
            zf.writestr(n, xml if n == "word/document.xml" else src.read(n))
    return out.getvalue()
