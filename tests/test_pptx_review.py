"""PowerPoint slide edits: listing paragraphs, surgical replacements across runs, and refusals."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pytest
from edge_api import pptx_review as pr
from edge_api.office_xml import CannotEdit
from lxml import etree

FIXTURE = Path(__file__).parent / "fixtures" / "office" / "tool-deck.pptx"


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
