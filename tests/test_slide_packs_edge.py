"""Tests for corporate PowerPoint slide pack upload indexing, accessible icon harvesting, and Edge routes."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pytest
from edge_api.pptx_catalog import index_slide_pack_path, validate_font_head, validate_logo_head


def _make_icon_pack_potx(path: Path) -> Path:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/>'
            '<Default Extension="svg" ContentType="image/svg+xml"/>'
            '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.template.main+xml"/>'
            '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
            '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
            '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
            '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
            "</Types>",
        )
        zf.writestr(
            "ppt/presentation.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
            '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
            '<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>'
            '<p:sldSz cx="12192000" cy="6858000"/>'
            "</p:presentation>",
        )
        zf.writestr(
            "ppt/_rels/presentation.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "ppt/slideMasters/slideMaster1.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree/></p:cSld></p:sldMaster>',
        )
        zf.writestr(
            "ppt/slideMasters/_rels/slideMaster1.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "ppt/slideLayouts/slideLayout1.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj">'
            '<p:cSld name="Title and Content"><p:spTree>'
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr></p:sp>'
            '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr></p:sp>'
            "</p:spTree></p:cSld></p:sldLayout>",
        )
        zf.writestr(
            "ppt/theme/theme1.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Acme Brand">'
            "<a:themeElements>"
            '<a:clrScheme name="Acme">'
            '<a:dk1><a:srgbClr val="002B5C"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>'
            '<a:accent1><a:srgbClr val="C8102E"/></a:accent1>'
            "</a:clrScheme>"
            '<a:fontScheme name="Acme">'
            '<a:majorFont><a:latin typeface="Georgia"/></a:majorFont>'
            '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont>'
            "</a:fontScheme>"
            "</a:themeElements></a:theme>",
        )
        zf.writestr(
            "ppt/slides/slide1.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main">'
            "<p:cSld><p:spTree>"
            '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
            '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>'
            '<p:spPr><a:xfrm><a:off x="500000" y="300000"/><a:ext cx="9000000" cy="600000"/></a:xfrm></p:spPr>'
            "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Brand Icons</a:t></a:r></a:p></p:txBody></p:sp>"
            '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="10" name="Group 1" title="Supply Chain" descr="Logistics truck"/></p:nvGrpSpPr>'
            '<p:grpSpPr><a:xfrm><a:off x="700000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm></p:grpSpPr>'
            '<p:sp><p:spPr><a:prstGeom prst="rect"/></p:spPr></p:sp></p:grpSp>'
            '<p:pic><p:nvPicPr><p:cNvPr id="20" name="Picture 2"/></p:nvPicPr>'
            '<p:blipFill><a:blip r:embed="rId2"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip r:embed="rId3"/></a:ext></a:extLst></a:blip></p:blipFill>'
            '<p:spPr><a:xfrm><a:off x="2000000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm></p:spPr></p:pic>'
            '<p:sp><p:nvSpPr><p:cNvPr id="21" name="TextBox 3"/></p:nvSpPr>'
            '<p:spPr><a:xfrm><a:off x="1900000" y="1980000"/><a:ext cx="700000" cy="280000"/></a:xfrm></p:spPr>'
            "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Cyber Shield</a:t></a:r></a:p></p:txBody></p:sp>"
            "</p:spTree></p:cSld></p:sld>",
        )
    path.write_bytes(buf.getvalue())
    return path


def test_index_slide_pack_extracts_theme_layouts_and_accessible_icons(tmp_path: Path):
    p = _make_icon_pack_potx(tmp_path / "Acme_Brand.potx")
    cat = index_slide_pack_path(p, "Acme_Brand.potx")
    assert cat["is_template"] is True
    assert cat["theme"]["name"] == "Acme Brand"
    assert cat["theme"]["heading_font"] == "Georgia"
    assert cat["theme"]["colors"]["accent1"] == "C8102E"
    assert cat["layout_count"] == 1
    assert cat["icon_count"] == 2
    by_id = {ic["id"]: ic for ic in cat["icons"]}
    assert set(by_id) == {"supply_chain", "cyber_shield"}
    assert by_id["supply_chain"]["kind"] == "vector_group"
    assert by_id["cyber_shield"]["kind"] == "svg_picture"
    assert cat["sample_slides"][0]["is_icon_sheet"] is True


def test_asset_head_validators():
    validate_logo_head(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    validate_logo_head(b"\xff\xd8\xff\xe0" + b"\x00" * 16)
    with pytest.raises(ValueError, match="PNG or JPEG"):
        validate_logo_head(b"<svg></svg>")

    validate_font_head(b"\x00\x01\x00\x00" + b"\x00" * 16)
    validate_font_head(b"OTTO" + b"\x00" * 16)
    with pytest.raises(ValueError, match="TrueType"):
        validate_font_head(b"NOT_A_FONT_FILE")


def test_index_slide_pack_rejects_path_traversal(tmp_path: Path):
    bad = tmp_path / "bad.potx"
    with zipfile.ZipFile(bad, "w") as zf:
        zf.writestr("../escape.xml", "<x/>")
    with pytest.raises(ValueError, match="unsafe archive path"):
        index_slide_pack_path(bad, "bad.potx")



def test_edge_slide_pack_routes_upload_json_patch_and_orphan_cleanup(tmp_path: Path, monkeypatch):
    from edge_api.app import app
    from edge_api.auth import current_user
    from edge_api.clients import Upstream
    from edge_api.routes import slide_packs as sp_mod
    from fastapi.testclient import TestClient

    art_dir = tmp_path / "artifacts"
    art_dir.mkdir()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", f"file://{art_dir}")
    monkeypatch.setenv("CONCLAVE_AUTH_MODE", "dev")
    app.dependency_overrides[current_user] = lambda: {"principal_id": "plat_admin"}

    captured: list[tuple[str, str, dict | None]] = []

    async def fake_core(method: str, path: str, *, json=None, params=None, **_kw):
        captured.append((method, path, json))
        if method == "POST" and path == "/v1/slide-packs":
            if json and json.get("slug") == "fail-core":
                raise Upstream(409, "duplicate slug")
            return {"pack_id": "spk_abc12345", **json}
        if method == "PATCH" and path == "/v1/slide-packs/spk_abc12345":
            return {"pack_id": "spk_abc12345", **json}
        if method == "GET" and path == "/v1/slide-packs/spk_abc12345":
            return {
                "pack_id": "spk_abc12345",
                "slug": "acme-global",
                "template_filename": "Acme_Brand.potx",
                "template_uri": captured[0][2]["template_uri"],
            }
        return {"ok": True}

    monkeypatch.setattr(sp_mod.svc, "core", fake_core)
    potx_path = _make_icon_pack_potx(tmp_path / "Acme_Brand.potx")
    potx_bytes = potx_path.read_bytes()

    try:
        client = TestClient(app)
        # 1. Multipart upload indexes template via isolated doc_worker and posts to core
        r = client.post(
            "/api/slide-packs",
            data={"name": "Acme Global", "slug": "acme-global", "scope": "global", "is_default": "true"},
            files={"template": ("Acme_Brand.potx", potx_bytes, "application/octet-stream")},
        )
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["catalog"]["icon_count"] == 2
        assert body["is_default"] is True
        stored_files = list(art_dir.rglob("*.potx"))
        assert len(stored_files) == 1

        # 2. JSON PATCH strips any browser-supplied template_uri / label_ids
        r_patch = client.patch(
            "/api/slide-packs/spk_abc12345",
            json={"is_default": False, "template_uri": "file:///etc/passwd", "label_ids": [999]},
        )
        assert r_patch.status_code == 200, r_patch.text
        sent = captured[-1][2]
        assert sent is not None
        assert "template_uri" not in sent
        assert "label_ids" not in sent
        assert sent["is_default"] is False

        # 3. Download streams original template with nosniff & attachment disposition
        r_dl = client.get("/api/slide-packs/spk_abc12345/download")
        assert r_dl.status_code == 200
        assert r_dl.content == potx_bytes
        assert r_dl.headers["x-content-type-options"] == "nosniff"
        assert "attachment" in r_dl.headers["content-disposition"]

        # 4. Downstream core error cleans up the newly uploaded file (no orphan blobs!)
        r_fail = client.post(
            "/api/slide-packs",
            data={"name": "Dup", "slug": "fail-core", "scope": "global"},
            files={"template": ("Dup.potx", potx_bytes, "application/octet-stream")},
        )
        assert r_fail.status_code == 409
        assert len(list(art_dir.rglob("*.potx"))) == 1  # only the first valid pack remains!
    finally:
        app.dependency_overrides.pop(current_user, None)
