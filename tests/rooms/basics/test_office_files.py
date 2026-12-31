from __future__ import annotations

import json

from tests.helpers import as_user, create_room, minimal_docx, minimal_pptx
from tests.rooms.basics.helpers import _DOCX_NS, _upload, _xml_docx

_DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


_PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def test_office_uploads_artifact_detail_inline_content_saveback_comments_and_diff(client, stack):
    core, s = stack["core"], stack["session"]
    room = create_room(client, "ana", "Artifact Drawer Room", ["ben"])

    docx_v1 = minimal_docx(["Northwind IC Memo", "Opening Net Leverage: 3.5x", "Target Leverage: 4.1x"])
    up_doc = _upload(client, room, "IC_Memo.docx", docx_v1, mime=_DOCX_MIME)
    assert up_doc.status_code == 201, up_doc.text
    doc_id = up_doc.json()["artifact_id"]
    assert up_doc.json()["render_mode"] == "docx"

    up_ppt = _upload(
        client,
        room,
        "Board_Deck.pptx",
        minimal_pptx(["Q4 Credit Summary", "Covenant Headroom 1.2x"]),
        mime=_PPTX_MIME,
    )
    assert up_ppt.status_code == 201, up_ppt.text
    assert up_ppt.json()["page_count"] == 2 and up_ppt.json()["render_mode"] == "pptx"

    xxe_docx = _xml_docx(
        f'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
        f'<w:document xmlns:w="{_DOCX_NS}"><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>'
    )
    assert _upload(client, room, "evil.docx", xxe_docx).status_code == 400

    raw_resp = client.get(f"/api/artifacts/{doc_id}/content", headers=as_user("ben"))
    assert raw_resp.status_code == 200 and raw_resp.content == docx_v1
    assert raw_resp.headers["content-disposition"].startswith("inline;")
    assert raw_resp.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in raw_resp.headers["cache-control"]
    assert client.get(f"/api/artifacts/{doc_id}/content", headers=as_user("chloe")).status_code == 404

    docx_v2 = minimal_docx(["Northwind IC Memo", "Opening Net Leverage: 3.5x", "Target Leverage: 4.5x"])
    v2_resp = client.post(
        f"/api/spaces/{room}/artifacts/{doc_id}/versions",
        files={"file": ("IC_Memo.docx", docx_v2, _DOCX_MIME)},
        data={"note": "Updated target leverage in Extend-HQ editor"},
        headers=as_user("ben"),
    )
    assert v2_resp.status_code == 201, v2_resp.text
    v2_id = v2_resp.json()["artifact_id"]
    assert v2_resp.json()["version"] == 2 and v2_resp.json()["series_id"] == doc_id

    det = client.get(f"/api/spaces/{room}/artifacts/{v2_id}", headers=as_user("ana"))
    assert det.status_code == 200, det.text
    assert [v["version"] for v in det.json()["versions"]] == [2, 1]

    diff = client.get(
        f"/api/spaces/{room}/diff/artifacts",
        params={"left_id": doc_id, "right_id": v2_id},
        headers=as_user("ana"),
    )
    assert diff.status_code == 200 and diff.json()["identical"] is False

    cmt = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/comments",
        json={
            "body": "Confirm 4.5x covenant ceiling",
            "anchor": {"kind": "docx", "section": "Target Leverage"},
        },
        headers=as_user("ana"),
    )
    assert cmt.status_code == 201, cmt.text
    cmt_id = cmt.json()["comment_id"]

    rev_run = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/revise",
        json={"instruction": "Tighten executive summary and verify leverage figure"},
        headers=as_user("ben"),
    )
    assert rev_run.status_code == 201 and rev_run.json()["task_id"], rev_run.text

    res_cmt = client.patch(
        f"/api/spaces/{room}/artifacts/{v2_id}/comments/{cmt_id}",
        json={"status": "resolved"},
        headers=as_user("ben"),
    )
    assert res_cmt.status_code == 200 and res_cmt.json()["status"] == "resolved"

    html_art = core.post(
        f"{s}/v1/tasks/{rev_run.json()['task_id']}/artifacts",
        json={
            "render_mode": "html",
            "title": "Credit Brief HTML",
            "content": "<html><body><h1>Northwind</h1></body></html>",
        },
    )
    assert html_art.status_code == 201, html_art.text
    html_id = html_art.json()["artifact_id"]
    html_inline = client.get(f"/api/artifacts/{html_id}/content", headers=as_user("ana"))
    assert (
        html_inline.status_code == 200
        and html_inline.headers.get("content-security-policy") == "default-src 'none'; sandbox"
    )
    html_dl = client.get(f"/api/artifacts/{html_id}", headers=as_user("ana"))
    assert html_dl.status_code == 200 and b"<h1>Northwind</h1>" in html_dl.content

    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")
    ).raise_for_status()
    assert client.get(f"/api/spaces/{room}/artifacts/{v2_id}", headers=as_user("chloe")).status_code == 404
    assert client.get(f"/api/artifacts/{v2_id}/content", headers=as_user("chloe")).status_code == 404
    assert (
        client.get(
            f"/api/spaces/{room}/diff/artifacts",
            params={"left_id": doc_id, "right_id": v2_id},
            headers=as_user("chloe"),
        ).status_code
        == 404
    )
    assert json.loads(json.dumps({"ok": True}))["ok"] is True
