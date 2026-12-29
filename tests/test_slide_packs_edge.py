"""Tests for corporate PowerPoint slide pack upload indexing, accessible icon harvesting, Edge routes, and parity."""

from __future__ import annotations

import io
import os
import sys
import zipfile
from pathlib import Path

import pytest
from edge_api.pptx_catalog import (
    index_slide_pack_path,
    validate_font_head,
    validate_logo_head,
    validate_logo_path,
)
from PIL import Image


def _make_png_bytes(w: int = 16, h: int = 16, color: tuple[int, int, int] = (10, 40, 90)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color=color).save(buf, format="PNG")
    return buf.getvalue()


def _make_icon_pack_potx(path: Path, *, include_tricky_edge_cases: bool = False) -> Path:
    png_bytes = _make_png_bytes(24, 24, (20, 60, 120))
    svg_bytes = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>'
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
            + (
                '<Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
                if include_tricky_edge_cases
                else ""
            )
            + "</Types>",
        )
        zf.writestr(
            "ppt/presentation.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
            '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
            '<p:sldIdLst><p:sldId id="256" r:id="rId2"/>'
            + ('<p:sldId id="257" r:id="rId3"/>' if include_tricky_edge_cases else "")
            + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>'
            "</p:presentation>",
        )
        zf.writestr(
            "ppt/_rels/presentation.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>'
            + (
                '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>'
                if include_tricky_edge_cases
                else ""
            )
            + "</Relationships>",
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
        zf.writestr("ppt/media/shield.png", png_bytes)
        zf.writestr("ppt/media/shield.svg", svg_bytes)
        zf.writestr(
            "ppt/slides/_rels/slide1.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/shield.png"/>'
            '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/shield.svg"/>'
            + (
                '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/legacy.emf"/>'
                '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://evil.example/track.png" TargetMode="External"/>'
                if include_tricky_edge_cases
                else ""
            )
            + "</Relationships>",
        )
        tricky_shapes = ""
        if include_tricky_edge_cases:
            zf.writestr("ppt/media/legacy.emf", b"\x01\x00\x00\x00" + b"\x00" * 64)
            tricky_shapes = (
                # EMF picture MUST be skipped by BOTH edge & sandbox (M6)
                '<p:pic><p:nvPicPr><p:cNvPr id="30" name="Legacy EMF" descr="Unsupported EMF"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
                '<p:blipFill><a:blip r:embed="rId4"/></p:blipFill>'
                '<p:spPr><a:xfrm><a:off x="3500000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm></p:spPr></p:pic>'
                # mc:AlternateContent MUST be skipped by BOTH edge & sandbox (M5)
                '<p:sp><p:nvSpPr><p:cNvPr id="31" name="Bad Alternate" descr="Alt"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="4500000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm>'
                '<a:prstGeom prst="star5"/><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
                '<mc:Choice Requires="a14"><a:noFill/></mc:Choice></mc:AlternateContent></p:spPr></p:sp>'
                # External-linked picture inside a group MUST be skipped by BOTH edge & sandbox (Low 6)
                '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="32" name="Nested Combo" descr="Has external blip link"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
                '<p:grpSpPr><a:xfrm><a:off x="5500000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm></p:grpSpPr>'
                '<p:pic><p:nvPicPr><p:cNvPr id="33" name="Linked Pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
                '<p:blipFill><a:blip r:embed="rId2" r:link="rId5"/></p:blipFill>'
                '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="500000" cy="500000"/></a:xfrm></p:spPr></p:pic></p:grpSp>'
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
            + tricky_shapes
            + "</p:spTree></p:cSld></p:sld>",
        )
        if include_tricky_edge_cases:
            # Slide 2: NO title placeholder; lower text appears FIRST in XML, higher "Finance Icons" appears SECOND in XML!
            # Both edge & sandbox MUST pick top-most text by y ("Finance Icons") as heading & build identical title:caption alt_text (M4)!
            zf.writestr(
                "ppt/slides/_rels/slide2.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
                "</Relationships>",
            )
            zf.writestr(
                "ppt/slides/slide2.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
                "<p:cSld><p:spTree>"
                '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
                # Appears first in XML, but at y=5500000 (bottom footnote!)
                '<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="500000" y="5500000"/><a:ext cx="6000000" cy="300000"/></a:xfrm></p:spPr>'
                "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Footer Disclaimer</a:t></a:r></a:p></p:txBody></p:sp>"
                # Appears second in XML, but at y=250000 (top heading!)
                '<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="500000" y="250000"/><a:ext cx="6000000" cy="400000"/></a:xfrm></p:spPr>'
                "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Finance Icons</a:t></a:r></a:p></p:txBody></p:sp>"
                # Two shapes with title + caption below
                '<p:sp><p:nvSpPr><p:cNvPr id="40" name="Shape 1" title="Vault"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="700000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm>'
                '<a:prstGeom prst="hexagon"/></p:spPr></p:sp>'
                '<p:sp><p:nvSpPr><p:cNvPr id="41" name="TextBox 4"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="600000" y="1980000"/><a:ext cx="700000" cy="280000"/></a:xfrm></p:spPr>'
                "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Capital Reserves</a:t></a:r></a:p></p:txBody></p:sp>"
                '<p:sp><p:nvSpPr><p:cNvPr id="42" name="Shape 2"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="2000000" y="1400000"/><a:ext cx="500000" cy="500000"/></a:xfrm>'
                '<a:prstGeom prst="diamond"/></p:spPr></p:sp>'
                '<p:sp><p:nvSpPr><p:cNvPr id="43" name="TextBox 5"/></p:nvSpPr>'
                '<p:spPr><a:xfrm><a:off x="1900000" y="1980000"/><a:ext cx="700000" cy="280000"/></a:xfrm></p:spPr>'
                "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Ledger Balance</a:t></a:r></a:p></p:txBody></p:sp>"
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


def test_edge_and_sandbox_harvester_golden_parity(tmp_path: Path):
    """M4/M5/M6/Low 6: Edge `pptx_catalog` and Sandbox `pptx_templates` MUST agree identically on harvested icons,
    top-most heading fallback, alt-text construction, tag caps, and EMF/AlternateContent/external-link rejection."""
    env_sbx = os.environ.get("CONCLAVE_SANDBOX_DIR")
    candidates = [
        *([] if not env_sbx else [Path(env_sbx) / "services/sandbox-mcp/src"]),
        Path(__file__).resolve().parents[2] / "conclave-sandbox/services/sandbox-mcp/src",
        Path("/Users/thapa/dev/conclave/conclave-sandbox/services/sandbox-mcp/src"),
    ]
    sbx_src = next((c for c in candidates if c.is_dir()), None)
    if sbx_src is None:
        pytest.skip("sibling conclave-sandbox checkout not present")
    if str(sbx_src) not in sys.path:
        sys.path.append(str(sbx_src))
    from sandbox_mcp.pptx_templates import inspect_pptx_template

    p = _make_icon_pack_potx(tmp_path / "Golden_Parity.potx", include_tricky_edge_cases=True)
    edge_cat = index_slide_pack_path(p, "Golden_Parity.potx")
    with zipfile.ZipFile(p, "r") as zf:
        parts = {name: zf.read(name) for name in zf.namelist()}
    sbx_cat = inspect_pptx_template(parts).to_inspect_dict(detailed=True)

    assert edge_cat["icon_count"] == sbx_cat["icon_count"] == 4
    assert edge_cat["icons"] == sbx_cat["icons"]
    assert edge_cat["icon_categories"] == sbx_cat["icon_categories"] == ["Brand Icons", "Finance Icons"]
    assert edge_cat["theme"]["heading_font"] == sbx_cat["theme"]["heading_font"] == "Georgia"
    assert edge_cat["theme"]["body_font"] == sbx_cat["theme"]["body_font"] == "Calibri"
    assert edge_cat["theme"]["major_font"] == sbx_cat["theme"]["major_font"] == "Georgia"
    assert edge_cat["theme"]["minor_font"] == sbx_cat["theme"]["minor_font"] == "Calibri"
    # Verify alt_text parity for title + caption ("Vault: Capital Reserves")
    vault = next(ic for ic in edge_cat["icons"] if ic["id"] == "vault")
    assert vault["alt_text"] == "Vault: Capital Reserves"


def test_asset_validators_and_corrupt_archive_errors(tmp_path: Path):
    validate_logo_head(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    validate_logo_head(b"\xff\xd8\xff\xe0" + b"\x00" * 16)
    with pytest.raises(ValueError, match="PNG or JPEG"):
        validate_logo_head(b"<svg></svg>")

    # H4: Pillow logo validator accepts valid PNG, rejects fake PNG header with corrupt body
    good_logo = tmp_path / "good.png"
    good_logo.write_bytes(_make_png_bytes(32, 32))
    validate_logo_path(good_logo)

    bad_logo = tmp_path / "fake.png"
    bad_logo.write_bytes(b"\x89PNG\r\n\x1a\n" + b"NOT_REAL_PNG_BODY")
    with pytest.raises(ValueError, match="PNG or JPEG"):
        validate_logo_path(bad_logo)

    validate_font_head(b"\x00\x01\x00\x00" + b"\x00" * 16)
    validate_font_head(b"OTTO" + b"\x00" * 16)
    with pytest.raises(ValueError, match="TrueType"):
        validate_font_head(b"NOT_A_FONT_FILE")

    # Corrupt ZIP raises ValueError (maps to 400 in edge, NOT 503!)
    corrupt_zip = tmp_path / "corrupt.potx"
    corrupt_zip.write_bytes(b"PK\x03\x04corrupt_zip_payload_not_valid")
    with pytest.raises(ValueError, match="valid PowerPoint archive"):
        index_slide_pack_path(corrupt_zip, "corrupt.potx")


def test_index_slide_pack_rejects_path_traversal(tmp_path: Path):
    bad = tmp_path / "bad.potx"
    with zipfile.ZipFile(bad, "w") as zf:
        zf.writestr("../escape.xml", "<x/>")
    with pytest.raises(ValueError, match="unsafe archive path"):
        index_slide_pack_path(bad, "bad.potx")


def test_edge_slide_pack_routes_real_dev_auth_c1_c2_h4_m9_m10(tmp_path: Path, monkeypatch):
    """Verifies C1 (real str current_user via real dev auth), C2 (64-hex sha256 without sha256: prefix),
    H4 (corrupt ZIP -> 400, corrupt logo -> 400), M9 (replaced/archived blob cleanup + no URI leak + no delete on 504),
    and M10 (pre-upload /v1/slide-packs/authorize rejects before writing blobs)."""
    from edge_api.app import app
    from edge_api.clients import Upstream
    from edge_api.routes import slide_packs as sp_mod
    from fastapi.testclient import TestClient

    art_dir = tmp_path / "artifacts"
    art_dir.mkdir()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", f"file://{art_dir}")
    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "dev")
    monkeypatch.setenv("CONCLAVE_EDGE_DEV_AUTH_OK", "1")

    captured: list[tuple[str, str, dict | None, dict | None]] = []
    stored_pack_uri: list[str] = []

    async def fake_core(method: str, path: str, *, json=None, params=None, **_kw):
        captured.append((method, path, json, params))
        if method == "GET" and path == "/v1/slide-packs/authorize":
            if params and params.get("actor") == "unpriv_user" and params.get("scope") == "global":
                raise Upstream(403, "forbidden")
            return {"allowed": True}
        if method == "GET" and path == "/v1/slide-packs":
            return {"slide_packs": [], "can_manage_global": True, "manageable_divisions": [], "manageable_groups": []}
        if method == "POST" and path == "/v1/slide-packs":
            assert json is not None
            # C2: core strictly requires 64 hex chars (no "sha256:" prefix!)
            assert len(json["template_sha256"]) == 64
            assert not json["template_sha256"].startswith("sha256:")
            if json.get("logo_light_sha256"):
                assert len(json["logo_light_sha256"]) == 64
            if json.get("slug") == "fail-core":
                raise Upstream(409, "duplicate slug")
            if json.get("slug") == "timeout-core":
                raise Upstream(504, "core timed out after commit")
            stored_pack_uri.append(json["template_uri"])
            return {"pack_id": "spk_abc12345", **json}
        if method == "PATCH" and path == "/v1/slide-packs/spk_abc12345":
            assert json is not None
            old_uri = stored_pack_uri[-1] if stored_pack_uri else None
            replaced = []
            if json.get("template_uri") and old_uri and json["template_uri"] != old_uri:
                replaced = [old_uri]
                stored_pack_uri.append(json["template_uri"])
            return {"pack_id": "spk_abc12345", **json, **({"replaced_uris": replaced} if replaced else {})}
        if method == "DELETE" and path == "/v1/slide-packs/spk_abc12345":
            return {"archived": True, "pack_id": "spk_abc12345", "archived_uris": list(stored_pack_uri[-1:])}
        if method == "GET" and path == "/v1/slide-packs/spk_abc12345":
            return {
                "pack_id": "spk_abc12345",
                "slug": "acme-global",
                "template_filename": "Acme_Brand.potx",
                "template_size_bytes": 1200,
                "template_uri": stored_pack_uri[-1],
                "fonts": existing_fonts,
            }
        return {"ok": True}

    existing_fonts: list[dict] = []

    monkeypatch.setattr(sp_mod.svc, "core", fake_core)
    potx_bytes = _make_icon_pack_potx(tmp_path / "Acme_Brand.potx").read_bytes()
    logo_bytes = _make_png_bytes(64, 24)
    admin_hdr = {"x-conclave-user": "plat_admin"}
    unpriv_hdr = {"x-conclave-user": "unpriv_user"}

    client = TestClient(app)

    # C1: Real dev auth (returns str principal_id, NOT dict!) works across GET/POST/PATCH/DELETE/download
    r_list = client.get("/api/slide-packs", headers=admin_hdr)
    assert r_list.status_code == 200, r_list.text

    # M10: Unauthorized user is rejected BEFORE storing a single byte in art_dir!
    r_unauth = client.post(
        "/api/slide-packs",
        headers=unpriv_hdr,
        data={"name": "Nope", "slug": "nope", "scope": "global"},
        files={"template": ("Acme_Brand.potx", potx_bytes, "application/octet-stream")},
    )
    assert r_unauth.status_code == 403
    assert list(art_dir.rglob("*")) == []

    # H4: Corrupt ZIP -> HTTP 400 (NOT 503!) and cleans up blob
    r_bad_zip = client.post(
        "/api/slide-packs",
        headers=admin_hdr,
        data={"name": "Bad Zip", "slug": "bad-zip", "scope": "global"},
        files={"template": ("Bad.potx", b"PK\x03\x04not_a_real_zip", "application/octet-stream")},
    )
    assert r_bad_zip.status_code == 400, r_bad_zip.text
    assert list(art_dir.rglob("*.potx")) == []

    # H4: Corrupt logo body with valid PNG magic -> HTTP 400 via Pillow in doc_worker!
    r_bad_logo = client.post(
        "/api/slide-packs",
        headers=admin_hdr,
        data={"name": "Bad Logo", "slug": "bad-logo", "scope": "global"},
        files={
            "template": ("Acme_Brand.potx", potx_bytes, "application/octet-stream"),
            "logo_light": ("fake.png", b"\x89PNG\r\n\x1a\n" + b"corrupt_data", "image/png"),
        },
    )
    assert r_bad_logo.status_code == 400, r_bad_logo.text
    assert list(art_dir.rglob("*.potx")) == [] and list(art_dir.rglob("*.png")) == []

    # 1. Valid upload with logo succeeds with 64-hex sha256 (C1 + C2)
    r = client.post(
        "/api/slide-packs",
        headers=admin_hdr,
        data={"name": "Acme Global", "slug": "acme-global", "scope": "global", "is_default": "true"},
        files={
            "template": ("Acme_Brand.potx", potx_bytes, "application/octet-stream"),
            "logo_light": ("logo.png", logo_bytes, "image/png"),
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["catalog"]["icon_count"] == 2
    assert len(list(art_dir.rglob("*.potx"))) == 1

    # 2. JSON PATCH strips raw storage URIs
    r_patch = client.patch(
        "/api/slide-packs/spk_abc12345",
        headers=admin_hdr,
        json={"is_default": False, "template_uri": "file:///etc/passwd", "label_ids": [999]},
    )
    assert r_patch.status_code == 200, r_patch.text
    sent = captured[-1][2]
    assert sent is not None and "template_uri" not in sent and "label_ids" not in sent

    # 3. Multipart PATCH template replacement deletes old template blob and does NOT leak replaced_uris (M9)
    r_repl = client.patch(
        "/api/slide-packs/spk_abc12345",
        headers=admin_hdr,
        files={"template": ("Acme_v2.potx", potx_bytes, "application/octet-stream")},
    )
    assert r_repl.status_code == 200, r_repl.text
    assert "replaced_uris" not in r_repl.json()
    assert len(list(art_dir.rglob("*.potx"))) == 1  # old v1 deleted, only v2 remains!

    # 3b. v2 M2: PATCH adding a logo when kept fonts + template + new logo > 9.5 MB returns 413 & cleans up logo!
    existing_fonts.extend([{"uri": "file:///x/f1.ttf", "size_bytes": 3_900_000}, {"uri": "file:///x/f2.ttf", "size_bytes": 3_900_000}])
    big_img = Image.frombytes("RGB", (900, 900), os.urandom(900 * 900 * 3))
    big_buf = io.BytesIO()
    big_img.save(big_buf, format="PNG")
    big_logo_real = big_buf.getvalue()
    assert len(big_logo_real) > 1_800_000
    r_over_patch = client.patch(
        "/api/slide-packs/spk_abc12345",
        headers=admin_hdr,
        files={"logo_light": ("huge_logo.png", big_logo_real, "image/png")},
    )
    assert r_over_patch.status_code == 413, r_over_patch.text
    existing_fonts.clear()

    # 4. Download streams original template with nosniff & attachment disposition
    r_dl = client.get("/api/slide-packs/spk_abc12345/download", headers=admin_hdr)
    assert r_dl.status_code == 200
    assert r_dl.content == potx_bytes
    assert r_dl.headers["x-content-type-options"] == "nosniff"
    assert "attachment" in r_dl.headers["content-disposition"]

    # 5. Core 409 rejects & cleans up newly uploaded blob (M9)
    r_fail = client.post(
        "/api/slide-packs",
        headers=admin_hdr,
        data={"name": "Dup", "slug": "fail-core", "scope": "global"},
        files={"template": ("Dup.potx", potx_bytes, "application/octet-stream")},
    )
    assert r_fail.status_code == 409
    assert len(list(art_dir.rglob("*.potx"))) == 1

    # 6. Core 504 timeout (mapped to 502 Bad Gateway by edge) does NOT delete newly uploaded blob in case core committed (M9)
    r_504 = client.post(
        "/api/slide-packs",
        headers=admin_hdr,
        data={"name": "Slow", "slug": "timeout-core", "scope": "global"},
        files={"template": ("Slow.potx", potx_bytes, "application/octet-stream")},
    )
    assert r_504.status_code in (502, 504)
    assert len(list(art_dir.rglob("*.potx"))) == 2

    # 7. DELETE archive cleans up pack blob and does NOT leak archived_uris (M9)
    r_del = client.delete("/api/slide-packs/spk_abc12345", headers=admin_hdr)
    assert r_del.status_code == 200, r_del.text
    assert "archived_uris" not in r_del.json()
    assert len(list(art_dir.rglob("*.potx"))) == 1  # only the 504 blob remains, archived pack's blob deleted!
