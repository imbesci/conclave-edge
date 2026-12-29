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
