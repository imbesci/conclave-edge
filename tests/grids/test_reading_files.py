from __future__ import annotations

import asyncio
import io
import time
import zipfile

from tests.grids.helpers import _upload_file
from tests.helpers import as_user, create_room, minimal_pdf, minimal_xlsx


def _zip_bytes(entries: dict[str, bytes | str], *, compression: int = zipfile.ZIP_STORED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=compression) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


def test_background_file_reading_big_pdf_scans_and_corrupt_discard(client, stack):
    from edge_api.background.file_reader import drain_pending_files

    room = create_room(client, "ana", "Big Files Room", ["ben"])

    pages = [
        f"Page {i} terms." + (" Maximum leverage ratio is 4.25x." if i == 215 else "") for i in range(1, 221)
    ]
    big_pdf = minimal_pdf(pages)
    up = _upload_file(
        client, room, "Indenture220.pdf", big_pdf, post_message="false", background="true", skip_known="true"
    )
    assert up.status_code == 201, up.text
    art = up.json()
    assert art["text_state"] == "waiting" and art["already_here"] is False

    dup_own = _upload_file(
        client,
        room,
        "Indenture220-copy.pdf",
        big_pdf,
        "ana",
        post_message="false",
        background="true",
        skip_known="true",
    )
    assert dup_own.status_code == 201 and dup_own.json()["already_here"] is True
    assert dup_own.json()["artifact_id"] == art["artifact_id"]

    up_scan = _upload_file(
        client, room, "Scanned.pdf", minimal_pdf(["", ""]), post_message="false", background="true"
    )
    assert up_scan.status_code == 201

    xxe = _zip_bytes(
        {"xl/worksheets/sheet1.xml": '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w/>'}
    )
    up_xxe = _upload_file(
        client,
        room,
        "evil_bg.xlsx",
        xxe,
        mime="application/octet-stream",
        post_message="false",
        background="true",
    )
    assert up_xxe.status_code == 201 and up_xxe.json()["text_state"] == "waiting"

    ids = [art["artifact_id"], up_scan.json()["artifact_id"], up_xxe.json()["artifact_id"]]
    deadline = time.monotonic() + 45.0
    while True:
        asyncio.run(drain_pending_files(20))
        states = [
            client.get(f"/api/spaces/{room}/files/{aid}/text", headers=as_user("ana")).json()["state"]
            for aid in ids
        ]
        if all(st not in ("waiting", "reading") for st in states):
            break
        assert time.monotonic() < deadline, f"Files did not finish reading: {states}"
        time.sleep(0.05)

    w = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text",
        params={"page": 215, "limit": 5},
        headers=as_user("ben"),
    )
    assert w.status_code == 200, w.text
    w_data = w.json()
    assert w_data["state"] == "ready" and w_data["page_count"] == 220
    assert w_data["chunks"][0]["page"] == 215 and "4.25x" in w_data["chunks"][0]["text"]
    assert w_data["has_before"] is True and w_data["has_after"] is True

    dup_ben = _upload_file(
        client,
        room,
        "Indenture220-ben-copy.pdf",
        big_pdf,
        "ben",
        post_message="false",
        background="true",
        skip_known="true",
    )
    assert dup_ben.status_code == 201 and dup_ben.json()["already_here"] is True
    assert dup_ben.json()["artifact_id"] == art["artifact_id"]

    found = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text",
        params={"find": "4.25x"},
        headers=as_user("ben"),
    ).json()
    assert [m["page"] for m in found["matches"]] == [215]

    scan_txt = client.get(
        f"/api/spaces/{room}/files/{up_scan.json()['artifact_id']}/text", headers=as_user("ana")
    ).json()
    assert scan_txt["state"] == "no_text" and "scan" in scan_txt["notice"].lower()

    xxe_txt = client.get(
        f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/text", headers=as_user("ana")
    ).json()
    assert xxe_txt["state"] == "failed" and xxe_txt["error"]
    assert (
        client.post(
            f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/read-again", headers=as_user("ana")
        ).status_code
        == 409
    )

    assert client.get(f"/api/spaces/{room}/files", headers=as_user("chloe")).status_code == 404
    assert (
        client.get(
            f"/api/spaces/{room}/files/{art['artifact_id']}/text", headers=as_user("chloe")
        ).status_code
        == 404
    )


def test_zip_expansion_with_limits_and_safety(client):
    from edge_api.background.file_reader import drain_pending_files

    room = create_room(client, "ana", "Zip Room", ["ben"])

    slip = _zip_bytes({"../escape.txt": "nope"})
    assert (
        _upload_file(client, room, "slip.zip", slip, mime="application/zip", endpoint="files/zip").status_code
        == 400
    )

    late = _zip_bytes({"good.txt": "fine", "../escape.txt": "nope"})
    assert (
        _upload_file(client, room, "late.zip", late, mime="application/zip", endpoint="files/zip").status_code
        == 400
    )
    assert client.get(f"/api/spaces/{room}/files", headers=as_user("ana")).json()["files"] == []

    hurt = bytearray(
        _zip_bytes({"bad.txt": "words " * 400, "fine.txt": "fine"}, compression=zipfile.ZIP_DEFLATED)
    )
    hurt[45:60] = b"\xff" * 15
    res = _upload_file(client, room, "hurt.zip", bytes(hurt), mime="application/zip", endpoint="files/zip")
    assert res.status_code == 201, res.text
    assert [u["name"] for u in res.json()["uploaded"]] == ["fine.txt"]
    assert res.json()["skipped"] == [{"name": "bad.txt", "reason": "Damaged in the zip."}]

    bundle = _zip_bytes(
        {
            "Folder/LoanA.pdf": minimal_pdf(["Borrower is Meridian Holdings."]),
            "Folder/Model.xlsx": minimal_xlsx(
                {"Debt": [["Tranche", "Amount", "Leverage"], ["TLB", "250", "4.5"], [None, "1,204"]]}
            ),
            "__MACOSX/._LoanA.pdf": b"junk",
            "notes.exe": b"MZ",
            "inner.zip": b"PK\x03\x04",
        }
    )
    res = _upload_file(
        client,
        room,
        "deal-room.zip",
        bundle,
        mime="application/zip",
        endpoint="files/zip",
        skip_known="true",
        post_message="false",
    )
    assert res.status_code == 201, res.text
    out = res.json()
    assert len(out["uploaded"]) == 2
    assert {u["name"] for u in out["uploaded"]} == {"LoanA.pdf", "Model.xlsx"}
    assert len(out["skipped"]) == 2

    asyncio.run(drain_pending_files(10))

    res2 = _upload_file(
        client,
        room,
        "deal-room.zip",
        bundle,
        "ben",
        mime="application/zip",
        endpoint="files/zip",
        skip_known="true",
        post_message="false",
    )
    assert res2.status_code == 201
    assert len(res2.json()["uploaded"]) == 0 and len(res2.json()["already_here"]) == 2

    xlsx_id = next(u["artifact_id"] for u in out["uploaded"] if u["name"] == "Model.xlsx")
    txt = client.get(f"/api/spaces/{room}/files/{xlsx_id}/text", headers=as_user("ana")).json()
    assert txt["chunks"][0]["heading"] == "Sheet: Debt · rows 1-3"
    assert txt["chunks"][0]["text"].splitlines()[2] == " | 1,204"
