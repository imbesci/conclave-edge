"""Edge-layer tests for MIP/Purview label extraction, network-folder ACL label propagation, deal-bound private rooms, and promote."""

from __future__ import annotations

import io
import zipfile

from pypdf import PdfWriter

from .test_file_sources import u


def _make_docx_with_msip(text: str, *, guid: str, label_name: str, enabled: str = "true") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/>'
            "</Types>",
        )
        zf.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>",
        )
        zf.writestr(
            "docProps/custom.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"'
            ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="2" name="MSIP_Label_{guid}_Enabled">'
            f"<vt:lpwstr>{enabled}</vt:lpwstr></property>"
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="3" name="MSIP_Label_{guid}_Name">'
            f"<vt:lpwstr>{label_name}</vt:lpwstr></property>"
            "</Properties>",
        )
    return buf.getvalue()


def _make_pdf_with_msip(*, guid: str, label_name: str) -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_metadata(
        {
            f"/MSIP_Label_{guid}_Enabled": "true",
            f"/MSIP_Label_{guid}_Name": label_name,
        }
    )
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_mip_purview_extraction_for_ooxml_and_pdf(tmp_path):
    from edge_api.uploads import extract_sensitivity_labels, parse_upload

    guid = "11111111-2222-3333-4444-555555555555"
    docx_bytes = _make_docx_with_msip("Deal summary", guid=guid, label_name="Confidential - Falcon")
    parsed = parse_upload("falcon.docx", docx_bytes)
    assert parsed.meta["sensitivity_labels"] == [f"{guid}|Confidential - Falcon"]

    docx_path = tmp_path / "falcon.docx"
    docx_path.write_bytes(docx_bytes)
    assert extract_sensitivity_labels(docx_path, "docx") == [f"{guid}|Confidential - Falcon"]

    pdf_bytes = _make_pdf_with_msip(guid=guid, label_name="Confidential - Falcon")
    pdf_path = tmp_path / "falcon.pdf"
    pdf_path.write_bytes(pdf_bytes)
    assert extract_sensitivity_labels(pdf_path, "pdf") == [f"{guid}|Confidential - Falcon"]


def test_edge_deal_room_mip_enforcement_folder_labels_and_promote(stack, client, tmp_path, monkeypatch):
    # Configure deal-falcon group with MIP sensitivity label mapping in core.
    core = stack["core"]
    session_url = stack["session"]
    core.post(
        f"{session_url}/v1/groups",
        json={
            "group_id": "deal-falcon",
            "display_name": "Deal Falcon",
            "allow_release": False,
            "sensitivity_labels": ["Confidential - Falcon"],
        },
    ).raise_for_status()
    try:
        # 1. Create a deal-bound private room requiring deal-falcon (ana holds deal-falcon; ben does NOT).
        r_create = client.post(
            "/api/spaces",
            json={"name": "Falcon Private", "members": [], "admission": [["deal-falcon"]]},
            headers=u("ana"),
        )
        assert r_create.status_code == 201, r_create.text
        falcon_room = r_create.json()["space_id"]
        # Ben cannot be invited because Ben lacks deal-falcon.
        assert client.post(f"/api/spaces/{falcon_room}/members", json={"principal_id": "ben"}, headers=u("ana")).status_code == 403

        # 2. Uploading a Purview/MIP-labeled DOCX into falcon_room SUCCEEDS (and carries deal-falcon label);
        #    uploading the same DOCX into a general room with Ben (who lacks deal-falcon) is BLOCKED 403!
        guid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        mip_docx = _make_docx_with_msip("Falcon valuation", guid=guid, label_name="Confidential - Falcon")
        up_ok = client.post(
            f"/api/spaces/{falcon_room}/files",
            files={"file": ("falcon.docx", mip_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            headers=u("ana"),
        )
        assert up_ok.status_code == 201, up_ok.text
        assert len(up_ok.json()["label_ids"]) >= 1

        shared_room = client.post("/api/spaces", json={"name": "Ana + Ben", "members": ["ben"]}, headers=u("ana")).json()["space_id"]
        up_blocked = client.post(
            f"/api/spaces/{shared_room}/files",
            files={"file": ("falcon.docx", mip_docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            headers=u("ana"),
        )
        assert up_blocked.status_code == 403

        # 3. Network folder restricted to allowed_groups=["deal-falcon"] propagates source_any_of_groups:
        #    allowed into falcon_room, blocked into shared_room (where Ben lacks deal-falcon)!
        deals_dir = tmp_path / "share_mp" / "falcon"
        deals_dir.mkdir(parents=True)
        (deals_dir / "Summary.md").write_text("# Summary\n\nClean text.")
        monkeypatch.setenv("CONCLAVE_FILE_SHARE_ROOTS", str(tmp_path / "share_mp"))
        src_id = client.post(
            "/api/admin/file-sources",
            json={"kind": "folder", "name": "Falcon Drive", "path": str(deals_dir), "allowed_groups": ["deal-falcon"]},
            headers=u("frank"),
        ).json()["source_id"]
        try:
            assert client.post(
                f"/api/spaces/{falcon_room}/files/from-source",
                json={"source_id": src_id, "at": "Summary.md"},
                headers=u("ana"),
            ).status_code == 201
            assert client.post(
                f"/api/spaces/{shared_room}/files/from-source",
                json={"source_id": src_id, "at": "Summary.md"},
                headers=u("ana"),
            ).status_code == 403
        finally:
            client.delete(f"/api/admin/file-sources/{src_id}", headers=u("frank"))

        # 4. Governed same-room promote via edge POST /api/spaces/{space_id}/promote!
        #    Upload clean file in shared_room -> invite chloe -> chloe can't see it -> ana promotes -> chloe sees it!
        clean_up = client.post(
            f"/api/spaces/{shared_room}/files",
            files={"file": ("overview.txt", b"Public industry overview", "text/plain")},
            headers=u("ana"),
        )
        assert clean_up.status_code == 201, clean_up.text
        art_id = clean_up.json()["artifact_id"]
        client.post(f"/api/spaces/{shared_room}/members", json={"principal_id": "chloe"}, headers=u("ana")).raise_for_status()
        assert client.get(f"/api/spaces/{shared_room}/files/{art_id}/preview", headers=u("chloe")).status_code == 404

        prom = client.post(
            f"/api/spaces/{shared_room}/promote",
            json={"kind": "artifact", "item_id": art_id},
            headers=u("ana"),
        )
        assert prom.status_code == 200, prom.text
        assert prom.json()["promoted"] is True
        assert client.get(f"/api/spaces/{shared_room}/files/{art_id}/preview", headers=u("chloe")).status_code == 200
    finally:
        core.post(
            f"{session_url}/v1/groups",
            json={"group_id": "deal-falcon", "display_name": "deal-falcon", "allow_release": False, "sensitivity_labels": []},
        )


def test_audit_regressions_ooxml_label_info_pdf_xmp_and_fail_closed_sentinels(tmp_path):
    """Covers P2-H8 (docMetadata/LabelInfo.xml + removed='1'), P2-M2 (linear XMP), and P2-M9 (fail-closed PDF/XMP)."""
    from pypdf.generic import DecodedStreamObject, NameObject

    from edge_api.uploads import UNREADABLE_MIP_SENTINEL, extract_sensitivity_labels, parse_upload

    guid_old = "11111111-2222-3333-4444-555555555555"
    guid_new = "66666666-7777-8888-9999-aaaaaaaaaaaa"

    # 1. P2-H8: LabelInfo.xml (resolved via _rels/.rels) takes precedence over docProps/custom.xml,
    #    and removed="1" suppresses stale custom.xml labels!
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rIdLabel" Type="http://schemas.microsoft.com/office/2020/02/relationships/classificationlabels" Target="docMetadata/LabelInfo.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>Co-authored memo</w:t></w:r></w:p></w:body></w:document>",
        )
        # Stale custom.xml still lists guid_old, while LabelInfo.xml marks guid_old removed="1" and enables guid_new!
        zf.writestr(
            "docProps/custom.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"'
            ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="2" name="MSIP_Label_{guid_old}_Enabled"><vt:lpwstr>true</vt:lpwstr></property>'
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="3" name="MSIP_Label_{guid_old}_Name"><vt:lpwstr>Old Label</vt:lpwstr></property>'
            "</Properties>",
        )
        zf.writestr(
            "docMetadata/LabelInfo.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<clbl:labelList xmlns:clbl="http://schemas.microsoft.com/office/2020/mipLabelMetadata">'
            f'<clbl:label id="{{{guid_old}}}" enabled="1" removed="1" name="Old Label" />'
            f'<clbl:label id="{{{guid_new}}}" enabled="1" name="Confidential - Titan" />'
            "</clbl:labelList>",
        )
    coauth_bytes = buf.getvalue()
    parsed = parse_upload("coauth.docx", coauth_bytes)
    assert parsed.meta["sensitivity_labels"] == [f"{guid_new}|Confidential - Titan"]

    # 2. P2-M2: Linear-time XMP parsing extracts MSIP labels cleanly without backtracking regexes.
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    xmp = (
        f'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>'
        f'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        f'<rdf:Description xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" '
        f'pdfx:MSIP_Label_{guid_new}_Enabled="true" pdfx:MSIP_Label_{guid_new}_Name="Confidential - Titan"/>'
        f"</rdf:RDF></x:xmpmeta><?xpacket end=\"w\"?>"
    ).encode("utf-8")
    stream = DecodedStreamObject()
    stream.set_data(xmp)
    stream[NameObject("/Type")] = NameObject("/Metadata")
    stream[NameObject("/Subtype")] = NameObject("/XML")
    writer._root_object[NameObject("/Metadata")] = writer._add_object(stream)
    p_xmp = tmp_path / "xmp.pdf"
    with p_xmp.open("wb") as fh:
        writer.write(fh)
    assert extract_sensitivity_labels(p_xmp, "pdf") == [f"{guid_new}|Confidential - Titan"]

    # 3. P2-M9: Oversized XMP (>1 MiB), password-encrypted PDF, and corrupt PDF ALL fail closed with UNREADABLE_MIP_SENTINEL!
    w_big = PdfWriter()
    w_big.add_blank_page(width=200, height=200)
    s_big = DecodedStreamObject()
    s_big.set_data(b" " * 1_100_000)
    w_big._root_object[NameObject("/Metadata")] = w_big._add_object(s_big)
    p_big = tmp_path / "big_xmp.pdf"
    with p_big.open("wb") as fh:
        w_big.write(fh)
    assert extract_sensitivity_labels(p_big, "pdf") == [UNREADABLE_MIP_SENTINEL]

    w_enc = PdfWriter()
    w_enc.add_blank_page(width=200, height=200)
    w_enc.encrypt("topsecret-pw")
    p_enc = tmp_path / "enc.pdf"
    with p_enc.open("wb") as fh:
        w_enc.write(fh)
    assert extract_sensitivity_labels(p_enc, "pdf") == [UNREADABLE_MIP_SENTINEL]

    p_corrupt = tmp_path / "corrupt.pdf"
    p_corrupt.write_bytes(b"%PDF-1.7\nnot-a-valid-pdf-trailer")
    assert extract_sensitivity_labels(p_corrupt, "pdf") == [UNREADABLE_MIP_SENTINEL]


def test_audit_regression_graph_extract_sensitivity_labels_fail_closed(monkeypatch):
    """Covers P2-H9: Microsoft Graph extractSensitivityLabels extracts labels AND fails closed on errors."""
    import asyncio
    import json
    import time
    from fastapi import FastAPI, HTTPException
    from fastapi.responses import JSONResponse, RedirectResponse
    from edge_api import file_sources
    from .conftest import Served

    mode = {"status": 200, "labels": [{"sensitivityLabelId": "guid-ms-1", "displayName": "Confidential - Titan"}]}
    app = FastAPI()

    @app.get("/v1.0/drives/b!one/items/f1")
    def get_item():
        return {"id": "f1", "name": "deck.pdf", "size": 10, "file": {"mimeType": "application/pdf"}}

    @app.post("/v1.0/drives/b!one/items/f1/extractSensitivityLabels")
    def extract_sl():
        if mode["status"] != 200:
            return JSONResponse({"error": {"code": "AccessDenied"}}, status_code=mode["status"])
        return {"labels": mode["labels"]}

    @app.get("/v1.0/drives/b!one/items/f1/content")
    def get_content():
        return RedirectResponse(f"{served.url}/v1.0/dl/f1", 302)

    @app.get("/v1.0/dl/f1")
    def dl():
        return b"%PDF-1.4\n"

    served = Served(app, "ms-sl")
    monkeypatch.setattr(file_sources, "GRAPH", f"{served.url}/v1.0")
    try:
        async def _run_ok():
            src = {
                "source_id": "src_test",
                "token": json.dumps({"access_token": "tok", "expires_at": time.time() + 3600}),
            }
            ms = file_sources.Microsoft(src, "ana")
            name, _blocks, meta = await ms.download_with_meta("drive:b!one:f1")
            return name, meta

        name, meta = asyncio.run(_run_ok())
        assert name == "deck.pdf"
        assert meta["sensitivity_labels"] == ["guid-ms-1|Confidential - Titan"]

        # Fail closed on 403 and 500 — NEVER silently return empty labels!
        for code in (403, 500):
            mode["status"] = code
            try:
                asyncio.run(_run_ok())
                raise AssertionError(f"expected HTTPException when extractSensitivityLabels returns {code}")
            except HTTPException as exc:
                assert exc.status_code in (403, 404, 502)
    finally:
        served.stop()


def test_round2_edge_regressions_graph_value_shape_utf16_xmp_labelinfo_and_empty_docx(tmp_path, monkeypatch):
    """Covers P2-N5 (Graph {'value': [...]} & skip plain text), P2-N6 (image-only DOCX no_text), P2-N14 (UTF-16 XMP & LabelInfo+custom.xml)."""
    import asyncio
    import json
    import time
    from fastapi import FastAPI
    from fastapi.responses import RedirectResponse
    from pypdf.generic import DecodedStreamObject, NameObject
    from edge_api import file_sources
    from edge_api.uploads import extract_sensitivity_labels, parse_upload
    from .conftest import Served

    # 1. P2-N6: Image-only / empty DOCX sets meta['no_text'] = True!
    buf_empty = io.BytesIO()
    with zipfile.ZipFile(buf_empty, "w") as zf:
        zf.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>',
        )
    parsed_empty = parse_upload("image_only.docx", buf_empty.getvalue())
    assert parsed_empty.chunks == []
    assert parsed_empty.meta.get("no_text") is True

    # 2. P2-N14: UTF-16LE XMP MSIP label is extracted properly!
    guid_u16 = "77777777-8888-9999-aaaa-bbbbbbbbbbbb"
    w_u16 = PdfWriter()
    w_u16.add_blank_page(width=200, height=200)
    xmp_u16 = (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        f'<rdf:Description xmlns:pdfx="http://ns.adobe.com/pdfx/1.3/" '
        f'pdfx:MSIP_Label_{guid_u16}_Enabled="true" pdfx:MSIP_Label_{guid_u16}_Name="Confidential - UTF16"/>'
        "</rdf:RDF></x:xmpmeta>"
    ).encode("utf-16")
    s_u16 = DecodedStreamObject()
    s_u16.set_data(xmp_u16)
    w_u16._root_object[NameObject("/Metadata")] = w_u16._add_object(s_u16)
    p_u16 = tmp_path / "utf16_xmp.pdf"
    with p_u16.open("wb") as fh:
        w_u16.write(fh)
    assert extract_sensitivity_labels(p_u16, "pdf") == [f"{guid_u16}|Confidential - UTF16"]

    # 3. P2-N14: LabelInfo.xml preserves active non-removed custom.xml label alongside its own!
    guid_li = "22222222-3333-4444-5555-666666666666"
    guid_cu = "33333333-4444-5555-6666-777777777777"
    buf_both = io.BytesIO()
    with zipfile.ZipFile(buf_both, "w") as zf:
        zf.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>',
        )
        zf.writestr(
            "docMetadata/LabelInfo.xml",
            '<clbl:labelList xmlns:clbl="http://schemas.microsoft.com/office/2020/mipLabelMetadata">'
            f'<clbl:label id="{{{guid_li}}}" enabled="1" name="Label A" />'
            "</clbl:labelList>",
        )
        zf.writestr(
            "docProps/custom.xml",
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"'
            ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="2" name="MSIP_Label_{guid_cu}_Enabled"><vt:lpwstr>true</vt:lpwstr></property>'
            f'<property fmtid="{{D5CDD505-2E9C-101B-9397-08002B2CF9AE}}" pid="3" name="MSIP_Label_{guid_cu}_Name"><vt:lpwstr>Label B</vt:lpwstr></property>'
            "</Properties>",
        )
    parsed_both = parse_upload("both.docx", buf_both.getvalue())
    assert set(parsed_both.meta["sensitivity_labels"]) == {f"{guid_li}|Label A", f"{guid_cu}|Label B"}

    # 4. P2-N5: Graph {'value': [...]} response works AND plain .txt files skip extractSensitivityLabels!
    sl_calls = {"count": 0}
    app = FastAPI()

    @app.get("/v1.0/drives/b!one/items/f_val")
    def get_val():
        return {"id": "f_val", "name": "memo.docx", "size": 10, "file": {"mimeType": "application/octet-stream"}}

    @app.get("/v1.0/drives/b!one/items/f_txt")
    def get_txt():
        return {"id": "f_txt", "name": "notes.txt", "size": 10, "file": {"mimeType": "text/plain"}}

    @app.post("/v1.0/drives/b!one/items/f_val/extractSensitivityLabels")
    def extract_val():
        sl_calls["count"] += 1
        return {"value": [{"sensitivityLabelId": "guid-ms-val", "displayName": "Confidential - Value"}]}

    @app.post("/v1.0/drives/b!one/items/f_txt/extractSensitivityLabels")
    def extract_txt():
        sl_calls["count"] += 1
        raise AssertionError("should not call extractSensitivityLabels on .txt")

    @app.get("/v1.0/drives/b!one/items/{item_id}/content")
    def get_cnt(item_id: str):
        return RedirectResponse(f"{served.url}/v1.0/dl/{item_id}", 302)

    @app.get("/v1.0/dl/{item_id}")
    def dl_item(item_id: str):
        return b"hello"

    served = Served(app, "ms-val-n5")
    monkeypatch.setattr(file_sources, "GRAPH", f"{served.url}/v1.0")
    try:
        async def _dl(at: str):
            src = {"source_id": "s1", "token": json.dumps({"access_token": "tok", "expires_at": time.time() + 3600})}
            ms = file_sources.Microsoft(src, "ana")
            return await ms.download_with_meta(at)

        n1, _b1, m1 = asyncio.run(_dl("drive:b!one:f_val"))
        assert n1 == "memo.docx" and m1["sensitivity_labels"] == ["guid-ms-val|Confidential - Value"]
        assert sl_calls["count"] == 1
        n2, _b2, m2 = asyncio.run(_dl("drive:b!one:f_txt"))
        assert n2 == "notes.txt" and m2["sensitivity_labels"] == []
        assert sl_calls["count"] == 1
    finally:
        served.stop()
