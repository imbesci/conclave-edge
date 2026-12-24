"""PowerPoint slide edits: listing paragraphs, surgical replacements across runs, and refusals."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pptx
import pytest
from edge_api import pptx_review as pr
from edge_api.office_xml import CannotEdit
from lxml import etree

FIXTURE = Path(__file__).parent / "fixtures" / "office" / "tool-deck.pptx"


def _swap(data: bytes, replacements: dict[str, bytes | str | None]) -> bytes:
    """Copy a zip, replacing or removing (None) or adding entries."""
    src, buf = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    seen: set[str] = set()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in src.namelist():
            seen.add(name)
            if name in replacements:
                val = replacements[name]
                if val is None:
                    continue
                zf.writestr(name, val.encode("utf-8") if isinstance(val, str) else val)
            else:
                zf.writestr(name, src.read(name))
        for name, val in replacements.items():
            if name not in seen and val is not None:
                zf.writestr(name, val.encode("utf-8") if isinstance(val, str) else val)
    return buf.getvalue()


def _check_pptx_rules(data: bytes) -> None:
    """Check ZIP integrity, DrawingML paragraph child ordering, and that python-pptx opens the deck."""
    zf = zipfile.ZipFile(io.BytesIO(data))
    assert zf.testzip() is None
    for name in zf.namelist():
        if name.startswith("ppt/slides/slide") and name.endswith(".xml"):
            root = etree.fromstring(zf.read(name))
            for p in root.iter(f"{{{pr.A}}}p"):
                tags = [etree.QName(c).localname for c in p]
                assert tags.count("pPr") <= 1 and ("pPr" not in tags or tags[0] == "pPr"), tags
                assert tags.count("endParaRPr") <= 1 and ("endParaRPr" not in tags or tags[-1] == "endParaRPr"), tags
                for r in p.findall(f"{{{pr.A}}}r"):
                    t = r.find(f"{{{pr.A}}}t")
                    assert t is not None and (t.text or "") != "", "empty run left in paragraph"
    pptx.Presentation(io.BytesIO(data))


def _edit(ref: str, old: str, new: str, **kw) -> dict:
    return {"comment_id": "cmt_1", "ref": ref, "old": old, "new": new, **kw}


def test_lists_and_edits_tool_deck_fixture():
    data = FIXTURE.read_bytes()
    blocks = pr.list_blocks(data)
    assert blocks and any(b["place"].startswith("Slide 1") for b in blocks)
    first = blocks[0]
    word = first["text"].split()[0]
    new, out = pr.apply_edits(data, [_edit(first["ref"], word, "Updated")])
    assert [o["status"] for o in out] == ["applied"], out
    after = {b["ref"]: b["text"] for b in pr.list_blocks(new)}
    assert after[first["ref"]].startswith("Updated")
    # Untouched parts stay identical
    before_zip, after_zip = zipfile.ZipFile(io.BytesIO(data)), zipfile.ZipFile(io.BytesIO(new))
    assert before_zip.read("ppt/presentation.xml") == after_zip.read("ppt/presentation.xml")


def test_split_runs_insert_after_and_refusals():
    data = FIXTURE.read_bytes()
    # Split a paragraph's text across two runs in slide1.xml
    src, buf = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name in src.namelist():
            raw = src.read(name)
            if name == "ppt/slides/slide1.xml":
                root = etree.fromstring(raw)
                p = next(p for p in root.iter(f"{{{pr.A}}}p") if any(t.text for t in p.iter(f"{{{pr.A}}}t")))
                for child in list(p):
                    if child.tag != f"{{{pr.A}}}pPr":
                        p.remove(child)
                r1 = etree.SubElement(p, f"{{{pr.A}}}r")
                rpr = etree.SubElement(r1, f"{{{pr.A}}}rPr", b="1")
                _ = rpr
                etree.SubElement(r1, f"{{{pr.A}}}t").text = "Leverage is "
                r2 = etree.SubElement(p, f"{{{pr.A}}}r")
                etree.SubElement(r2, f"{{{pr.A}}}t").text = "4.2x at close."
                raw = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
            zf.writestr(name, raw)
    split_deck = buf.getvalue()
    blocks = pr.list_blocks(split_deck)
    target = next(b for b in blocks if "4.2x at close" in b["text"])
    new, out = pr.apply_edits(
        split_deck,
        [
            _edit(target["ref"], "is 4.2x", "was 4.8x"),
            _edit(target["ref"], "4.2x", "Second bullet point.", action="insert_after"),
            _edit(target["ref"], "not present", "x"),
        ],
    )
    assert [o["status"] for o in out] == ["applied", "applied", "refused"], out
    texts = [b["text"] for b in pr.list_blocks(new)]
    assert "Leverage was 4.8x at close." in texts
    assert "Second bullet point." in texts


def test_damaged_and_signed_decks_are_refused():
    for bad in (b"", b"PK\x03\x04"):
        with pytest.raises(CannotEdit):
            pr.list_blocks(bad)
    data = FIXTURE.read_bytes()
    src, buf = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name in src.namelist():
            zf.writestr(name, src.read(name))
        zf.writestr("_xmlsignatures/sig1.xml", b"<sig/>")
    with pytest.raises(CannotEdit, match="digitally signed"):
        pr.apply_edits(buf.getvalue(), [])


def test_bad_edit_in_powerpoint_batch_is_refused_without_sinking_the_rest(monkeypatch):
    """Malformed edits, unsupported actions, overlong text, and single-edit failures never sink valid slide edits."""
    data = FIXTURE.read_bytes()
    blocks = pr.list_blocks(data)
    assert len(blocks) >= 2
    first, second = blocks[0], blocks[1]

    real_replace = pr._replace_span

    def flaky_replace(p, start, end, new):
        if "BOOM" in new:
            raise ValueError("simulated slide error")
        return real_replace(p, start, end, new)

    monkeypatch.setattr(pr, "_replace_span", flaky_replace)
    new, out = pr.apply_edits(
        data,
        [
            "not-a-dict",  # type: ignore[list-item]
            _edit(first["ref"], first["text"], "changed", action="unknown_action"),
            _edit(first["ref"], first["text"], first["text"] + "\x07"),
            _edit(first["ref"], first["text"], "x" * 100_001),
            _edit(first["ref"], first["text"], "BOOM"),
            _edit(second["ref"], second["text"], "Updated slide text"),
        ],
    )
    assert [o["status"] for o in out] == ["refused", "refused", "refused", "refused", "refused", "applied"], out
    assert all(o["reason"] for o in out[:5])
    after = {b["ref"]: b["text"] for b in pr.list_blocks(new)}
    assert after[first["ref"]] == first["text"]
    assert after[second["ref"]] == "Updated slide text"
    _check_pptx_rules(new)


def test_damaged_hostile_and_corrupt_pptx_files_are_refused():
    """Truncated zips, XXE/DTDs, zip-slip, wrong roots, corrupt slide XML, and oversized parts raise CannotEdit."""
    data = FIXTURE.read_bytes()
    xxe_pres = f'<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><p:presentation xmlns:p="{pr.P}"/>'
    xxe_slide = f'<!DOCTYPE x [<!ENTITY a "aaaa">]><p:sld xmlns:p="{pr.P}"/>'
    bad_cases = [
        b"",
        b"plain text",
        b"PK\x03\x04",
        data[:300],
        _swap(data, {"ppt/presentation.xml": None}),
        _swap(data, {"ppt/presentation.xml": "<notPresentation/>"}),
        _swap(data, {"ppt/presentation.xml": xxe_pres}),
        _swap(data, {"ppt/presentation.xml": xxe_pres.encode("utf-16")}),
        _swap(data, {"ppt/presentation.xml": "<p:presentation broken"}),
        _swap(data, {"ppt/_rels/presentation.xml.rels": "<Relationships broken"}),
        _swap(data, {"ppt/slides/slide1.xml": xxe_slide}),
        _swap(data, {"ppt/slides/slide1.xml": "<p:sld broken"}),
        _swap(data, {"ppt/slides/slide1.xml": f'<p:notes xmlns:p="{pr.P}"/>'}),
        _swap(data, {"../evil.xml": "x"}),
    ]
    for bad in bad_cases:
        with pytest.raises(CannotEdit):
            pr.list_blocks(bad)
        with pytest.raises(CannotEdit):
            pr.apply_edits(bad, [_edit("s1p0", "a", "b")])

    # Oversized slide XML (> MAX_PART_BYTES) is refused without blowing up memory.
    huge_slide = f'<p:sld xmlns:p="{pr.P}" xmlns:a="{pr.A}">' + (" " * (17 * 1024 * 1024)) + "</p:sld>"
    with pytest.raises(CannotEdit):
        pr.list_blocks(_swap(data, {"ppt/slides/slide1.xml": huge_slide}))


def test_unusual_slide_structures_rels_fallbacks_and_edge_cases():
    """Zero-slide decks, external/non-slide/dangling/duplicate rels, and mc:Fallback blocks behave safely."""
    data = FIXTURE.read_bytes()

    # Deck with no sldIdLst / no rels returns no blocks cleanly.
    empty_pres = _swap(data, {"ppt/presentation.xml": f'<p:presentation xmlns:p="{pr.P}"/>'})
    assert pr.list_blocks(empty_pres) == []
    same, out = pr.apply_edits(empty_pres, [_edit("s1p0", "x", "y")])
    assert same is empty_pres and out[0]["status"] == "refused"
    no_rels = _swap(data, {"ppt/_rels/presentation.xml.rels": None})
    assert pr.list_blocks(no_rels) == []

    # External slide target, non-slide relationship target, dangling slide id, and duplicate slide id.
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml" TargetMode="External"/>'
        '<Relationship Id="rIdTheme" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>'
        '<Relationship Id="rIdReal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>'
        '<Relationship Id="rIdMissing" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide99.xml"/>'
        "</Relationships>"
    )
    pres = (
        f'<?xml version="1.0" encoding="UTF-8"?>'
        f'<p:presentation xmlns:p="{pr.P}" xmlns:r="{pr.R}"><p:sldIdLst>'
        '<p:sldId id="256" r:id="rIdExt"/>'
        '<p:sldId id="257" r:id="rIdTheme"/>'
        '<p:sldId id="258" r:id="rIdMissing"/>'
        '<p:sldId id="259" r:id="rIdReal"/>'
        '<p:sldId id="260" r:id="rIdReal"/>'
        "</p:sldIdLst></p:presentation>"
    )
    tricky = _swap(data, {"ppt/_rels/presentation.xml.rels": rels, "ppt/presentation.xml": pres})
    blocks = pr.list_blocks(tricky)
    assert blocks and all(b["ref"].startswith("s4p") for b in blocks)

    # mc:AlternateContent Choice vs Fallback: only Choice text is listed, never duplicate Fallback text.
    slide_root = etree.fromstring(zipfile.ZipFile(io.BytesIO(data)).read("ppt/slides/slide1.xml"))
    sp_tree = slide_root.find(f".//{{{pr.P}}}spTree")
    assert sp_tree is not None
    alt = etree.fromstring(
        f'<mc:AlternateContent xmlns:mc="{pr.MC}" xmlns:p="{pr.P}" xmlns:a="{pr.A}">'
        '<mc:Choice Requires="p14"><p:sp><p:nvSpPr><p:cNvPr id="900" name="ModernBox"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
        '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Choice only text</a:t></a:r></a:p></p:txBody></p:sp></mc:Choice>'
        '<mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="901" name="FallbackBox"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
        '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Fallback duplicate text</a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback>'
        "</mc:AlternateContent>"
    )
    sp_tree.append(alt)
    with_alt = _swap(data, {"ppt/slides/slide1.xml": etree.tostring(slide_root, xml_declaration=True, encoding="UTF-8", standalone=True)})
    alt_texts = [b["text"] for b in pr.list_blocks(with_alt)]
    assert "Choice only text" in alt_texts and "Fallback duplicate text" not in alt_texts


def test_tables_groups_fields_line_breaks_and_run_formatting_preserved():
    """Tables, grouped shapes, fields, line breaks, multi-edits in one paragraph, deletions, and formatting all stay valid."""
    prs = pptx.Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    # Formatted multi-run paragraph with line break and endParaRPr
    box = slide.shapes.add_textbox(pptx.util.Inches(1), pptx.util.Inches(1), pptx.util.Inches(6), pptx.util.Inches(2))
    p = box.text_frame.paragraphs[0]
    r1 = p.add_run()
    r1.text = "Leverage is "
    r1.font.bold = True
    r2 = p.add_run()
    r2.text = "4.2x at close, below target."
    r2.font.italic = True
    # Table cell
    tbl = slide.shapes.add_table(2, 2, pptx.util.Inches(1), pptx.util.Inches(3), pptx.util.Inches(4), pptx.util.Inches(1)).table
    tbl.cell(0, 0).text = "Metric"
    tbl.cell(0, 1).text = "FY25"
    tbl.cell(1, 0).text = "EBITDA"
    tbl.cell(1, 1).text = "120.4"
    # Second paragraph to delete completely, and third for control chars + XML escaping
    p_del = box.text_frame.add_paragraph()
    p_del.text = "Delete me completely."
    p_xml = box.text_frame.add_paragraph()
    p_xml.text = "Notes here."
    buf = io.BytesIO()
    prs.save(buf)
    base = buf.getvalue()

    # Inject a grouped shape with a dynamic <a:fld> and an <a:br/> line break into slide1.xml
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(base)).read("ppt/slides/slide1.xml"))
    sp_tree = root.find(f".//{{{pr.P}}}spTree")
    assert sp_tree is not None
    grp = etree.fromstring(
        f'<p:grpSp xmlns:p="{pr.P}" xmlns:a="{pr.A}">'
        '<p:nvGrpSpPr><p:cNvPr id="50" name="Group 1"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
        '<p:grpSpPr/>'
        '<p:sp><p:nvSpPr><p:cNvPr id="51" name="FieldBox"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
        '<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>'
        '<a:p><a:r><a:rPr b="1"/><a:t>As of </a:t></a:r>'
        '<a:fld id="{11111111-1111-1111-1111-111111111111}" type="datetime"><a:rPr i="1"/><a:t>2025-12-31</a:t></a:fld>'
        '<a:br/><a:r><a:t>Line two</a:t></a:r><a:endParaRPr lang="en-US"/></a:p>'
        "</p:txBody></p:sp></p:grpSp>"
    )
    sp_tree.append(grp)
    deck = _swap(base, {"ppt/slides/slide1.xml": etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)})

    blocks = {b["text"]: b["ref"] for b in pr.list_blocks(deck)}
    assert "As of 2025-12-31\nLine two" in blocks
    assert "120.4" in blocks

    new, out = pr.apply_edits(
        deck,
        [
            # Two edits in the same multi-run paragraph (crosses bold -> italic boundary)
            _edit(blocks["Leverage is 4.2x at close, below target."], "is 4.2x", "was 4.8x"),
            _edit(blocks["Leverage is 4.2x at close, below target."], "below target.", "above target."),
            # Table cell edit + insert_after inside table cell
            _edit(blocks["120.4"], "120.4", "125.0"),
            _edit(blocks["120.4"], "120.4", "Audited", action="insert_after"),
            # Delete an entire paragraph cleanly
            _edit(blocks["Delete me completely."], "Delete me completely.", ""),
            # Multiline replacement + XML special chars + control char stripping
            _edit(blocks["Notes here."], "Notes here.", "A \x07<tag/> & B\nSecond line"),
            # Edit spanning a dynamic <a:fld> and <a:br/> inside a grouped shape
            _edit(blocks["As of 2025-12-31\nLine two"], "2025-12-31\nLine two", "2026-06-30\nUpdated line"),
        ],
    )
    assert [o["status"] for o in out] == ["applied"] * 7, out
    _check_pptx_rules(new)

    after_texts = [b["text"] for b in pr.list_blocks(new)]
    assert "Leverage was 4.8x at close, above target." in after_texts
    assert "125.0" in after_texts and "Audited" in after_texts
    assert "Delete me completely." not in after_texts
    assert "A <tag/> & B\nSecond line" in after_texts
    assert "As of 2026-06-30\nUpdated line" in after_texts

    # Verify trailing run kept its italic formatting and the replaced field became a normal <a:r> (not <a:fld>)!
    after_root = etree.fromstring(zipfile.ZipFile(io.BytesIO(new)).read("ppt/slides/slide1.xml"))
    lev_p = next(p for p in after_root.iter(f"{{{pr.A}}}p") if "above target." in pr._text(p))
    runs = lev_p.findall(f"{{{pr.A}}}r")
    assert len(runs) == 2
    assert runs[0].find(f"{{{pr.A}}}rPr").get("b") == "1"
    assert runs[1].find(f"{{{pr.A}}}rPr").get("i") == "1"
    assert runs[1].find(f"{{{pr.A}}}t").text == " at close, above target."
    field_p = next(p for p in after_root.iter(f"{{{pr.A}}}p") if "2026-06-30" in pr._text(p))
    assert field_p.findall(f"{{{pr.A}}}fld") == []
    assert len(field_p.findall(f"{{{pr.A}}}br")) == 1
