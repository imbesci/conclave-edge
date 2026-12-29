"""Tests for PowerPoint template (.potx) upload validation and streaming parsing."""

from __future__ import annotations

import hashlib
import io
import zipfile
from pathlib import Path

import pytest
from edge_api.routes.reviews import _infer_mode
from edge_api.uploads import ALLOWED_EXTENSIONS, check_upload_head, parse_upload_path


def _parse_bytes(tmp_path: Path, name: str, data: bytes):
    p = tmp_path / name
    p.write_bytes(data)
    parsed, overflowed = parse_upload_path(p, name, raw_sha256=hashlib.sha256(data).hexdigest())
    assert not overflowed
    return parsed


def _make_potx(*, with_slide: bool) -> bytes:
    parts: dict[str, bytes] = {
        "[Content_Types].xml": (
            b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            b'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            b'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            b'<Default Extension="xml" ContentType="application/xml"/>'
            b'<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.template.main+xml"/>'
            b"</Types>"
        ),
        "ppt/presentation.xml": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            + ('<p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>' if with_slide else "")
            + "</p:presentation>"
        ).encode(),
        "ppt/_rels/presentation.xml.rels": (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + (
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>'
                if with_slide
                else ""
            )
            + "</Relationships>"
        ).encode(),
        "ppt/theme/theme1.xml": (
            b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            b'<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AcmeCorp"><a:themeElements/></a:theme>'
        ),
        "ppt/slideLayouts/slideLayout1.xml": (
            b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            b'<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
            b'<p:cSld name="Title Slide"><p:spTree/></p:cSld></p:sldLayout>'
        ),
        "ppt/slideLayouts/slideLayout2.xml": (
            b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            b'<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
            b'<p:cSld name="Title and Content"><p:spTree/></p:cSld></p:sldLayout>'
        ),
    }
    if with_slide:
        parts["ppt/slides/slide1.xml"] = (
            b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            b'<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            b'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            b"<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Corporate Cover</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"
        )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for k, v in parts.items():
            zf.writestr(k, v)
    return buf.getvalue()


def test_potx_upload_allowed_and_zero_slide_template_parses(tmp_path: Path):
    assert ALLOWED_EXTENSIONS[".potx"] == "pptx"

    potx_empty = _make_potx(with_slide=False)
    clean_name, kind = check_upload_head("Acme_Corporate.potx", potx_empty[:16], len(potx_empty))
    assert clean_name == "Acme_Corporate.potx"
    assert kind == "pptx"

    parsed = _parse_bytes(tmp_path, "Acme_Corporate.potx", potx_empty)
    assert parsed.kind == "pptx"
    assert parsed.page_count == 0
    assert parsed.meta["is_template"] is True
    assert parsed.meta["theme"] == "AcmeCorp"
    assert parsed.meta["layouts"] == ["Title Slide", "Title and Content"]
    assert any("Title and Content" in ch["text"] for ch in parsed.chunks)

    potx_with_slide = _make_potx(with_slide=True)
    parsed2 = _parse_bytes(tmp_path, "Acme_With_Sample.potx", potx_with_slide)
    assert parsed2.page_count == 1
    assert parsed2.meta["is_template"] is True
    assert parsed2.meta["theme"] == "AcmeCorp"
    assert parsed2.meta["layouts"] == ["Title Slide", "Title and Content"]
    assert any("Corporate Cover" in ch["text"] for ch in parsed2.chunks)

    # Empty .pptx (presentation main CT, not template CT) with layouts is NOT marked is_template
    empty_pptx = potx_empty
    with zipfile.ZipFile(io.BytesIO(potx_empty), "r") as zin:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                raw = zin.read(item.filename)
                if item.filename == "[Content_Types].xml":
                    raw = raw.replace(b"presentationml.template.main+xml", b"presentationml.presentation.main+xml")
                zout.writestr(item.filename, raw)
        empty_pptx = buf.getvalue()
    parsed3 = _parse_bytes(tmp_path, "Empty_Deck.pptx", empty_pptx)
    assert parsed3.page_count == 0
    assert parsed3.meta["is_template"] is False

    # Review API mode inference treats .potx as PowerPoint
    assert _infer_mode({"name": "Corporate.potx", "kind": "file"}) == "pptx"


def test_non_template_empty_pptx_archive_still_rejected(tmp_path: Path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("random.txt", b"not a presentation")
    with pytest.raises(ValueError, match="no slides"):
        _parse_bytes(tmp_path, "empty.pptx", buf.getvalue())
