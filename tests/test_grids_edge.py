"""Data rooms, background file extraction, zip expansion, review grids, and Excel export through conclave-edge."""

from __future__ import annotations

import asyncio
import base64
import datetime as dt
import io
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path

import httpx
import psycopg
import pytest
from openpyxl import load_workbook


def as_(user: str) -> dict[str, str]:
    return {"X-Conclave-User": user}


def _make_pdf(pages: list[str]) -> bytes:
    """Build a valid multi-page PDF without external writers (supports empty/scanned pages)."""
    objs: list[bytes] = []
    kids = []
    # Obj 1 = Catalog, Obj 2 = Pages, Obj 3 = Font
    objs.append(b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n")
    objs.append(b"")  # placeholder for Pages
    objs.append(b"3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n")
    oid = 4
    for text in pages:
        p_id, c_id = oid, oid + 1
        oid += 2
        kids.append(f"{p_id} 0 R")
        esc = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 11 Tf 72 720 Td ({esc}) Tj ET".encode("latin-1") if esc else b""
        objs.append(
            f"{p_id} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {c_id} 0 R >> endobj\n".encode()
        )
        objs.append(
            f"{c_id} 0 obj << /Length {len(stream)} >> stream\n".encode() + stream + b"\nendstream endobj\n"
        )
    objs[1] = f"2 0 obj << /Type /Pages /Kids [{' '.join(kids)}] /Count {len(pages)} >> endobj\n".encode()
    buf = bytearray(b"%PDF-1.4\n")
    offs = [0]
    for o in objs:
        offs.append(len(buf))
        buf.extend(o)
    xref = len(buf)
    buf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offs[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode())
    buf.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(buf)


def _make_xlsx(sheets: dict[str, list[tuple[int, dict[str, str]]]]) -> bytes:
    """Build a minimal valid XLSX with explicit row numbers and cell references (e.g. B3)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        s_tags = []
        r_tags = []
        for idx, (sname, rows) in enumerate(sheets.items(), start=1):
            s_tags.append(f'<sheet name="{sname}" sheetId="{idx}" r:id="rId{idx}"/>')
            r_tags.append(
                f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>'
            )
            row_xml = []
            for rnum, cells in rows:
                c_xml = []
                for ref, val in cells.items():
                    c_xml.append(f'<c r="{ref}" t="inlineStr"><is><t>{val}</t></is></c>')
                row_xml.append(f'<row r="{rnum}">{"".join(c_xml)}</row>')
            zf.writestr(
                f"xl/worksheets/sheet{idx}.xml",
                (
                    '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                    f"<sheetData>{''.join(row_xml)}</sheetData></worksheet>"
                ).encode(),
            )
        zf.writestr(
            "xl/workbook.xml",
            (
                '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                f"<sheets>{''.join(s_tags)}</sheets></workbook>"
            ).encode(),
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            (
                '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                f"{''.join(r_tags)}</Relationships>"
            ).encode(),
        )
    return buf.getvalue()


def test_background_file_reading_big_pdf_scans_and_corrupt_discard(client, stack):
    from edge_api.file_reader import drain_pending_files

    room = client.post(
        "/api/spaces", json={"name": "Big Files Room", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # 1. 220-page PDF (above the old 150-page limit) uploaded in background mode
    pages = [
        f"Page {i} terms." + (" Maximum leverage ratio is 4.25x." if i == 215 else "")
        for i in range(1, 221)
    ]
    big_pdf = _make_pdf(pages)
    up = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("Indenture220.pdf", big_pdf, "application/pdf")},
        data={"post_message": "false", "background": "true", "skip_known": "true"},
        headers=as_("ana"),
    )
    assert up.status_code == 201, up.text
    art = up.json()
    assert art["text_state"] == "waiting" and art["already_here"] is False

    # Uploading the exact same file with skip_known=true skips it instead of adding a duplicate
    dup = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("Indenture220-copy.pdf", big_pdf, "application/pdf")},
        data={"post_message": "false", "background": "true", "skip_known": "true"},
        headers=as_("ben"),
    )
    assert dup.status_code == 201 and dup.json()["already_here"] is True
    assert dup.json()["artifact_id"] == art["artifact_id"]

    # 2. Scanned PDF (no text) uploaded in background mode
    scan_pdf = _make_pdf(["", ""])
    up_scan = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("Scanned.pdf", scan_pdf, "application/pdf")},
        data={"post_message": "false", "background": "true"},
        headers=as_("ana"),
    )
    assert up_scan.status_code == 201

    # 3. Malicious XXE XLSX uploaded in background mode: header passes, background reader rejects and discards bytes!
    xxe = io.BytesIO()
    with zipfile.ZipFile(xxe, "w") as zf:
        zf.writestr("xl/worksheets/sheet1.xml", '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w/>')
    up_xxe = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("evil_bg.xlsx", xxe.getvalue(), "application/octet-stream")},
        data={"post_message": "false", "background": "true"},
        headers=as_("ana"),
    )
    assert up_xxe.status_code == 201 and up_xxe.json()["text_state"] == "waiting"

    # Drain background file reader (the live lifespan worker may also claim one of the 3 concurrently)
    ids = [art["artifact_id"], up_scan.json()["artifact_id"], up_xxe.json()["artifact_id"]]
    deadline = time.monotonic() + 45.0
    while True:
        asyncio.run(drain_pending_files(20))
        states = [
            client.get(f"/api/spaces/{room}/files/{aid}/text", headers=as_("ana")).json()["state"]
            for aid in ids
        ]
        if all(st not in ("waiting", "reading") for st in states):
            break
        assert time.monotonic() < deadline, f"Files did not finish reading: {states}"
        time.sleep(0.05)

    # Jump straight to page 215 and search inside the 220-page PDF
    w = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text",
        params={"page": 215, "limit": 5},
        headers=as_("ben"),
    )
    assert w.status_code == 200, w.text
    w_data = w.json()
    assert w_data["state"] == "ready" and w_data["page_count"] == 220
    assert w_data["chunks"][0]["page"] == 215 and "4.25x" in w_data["chunks"][0]["text"]
    assert w_data["has_before"] is True and w_data["has_after"] is True

    found = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text",
        params={"find": "4.25x"},
        headers=as_("ben"),
    ).json()
    assert [m["page"] for m in found["matches"]] == [215]

    # Scanned PDF reports no_text clearly
    scan_txt = client.get(
        f"/api/spaces/{room}/files/{up_scan.json()['artifact_id']}/text",
        headers=as_("ana"),
    ).json()
    assert scan_txt["state"] == "no_text" and "scan" in scan_txt["notice"].lower()

    # Corrupt/XXE file is marked failed and cannot be read-again because its bytes were discarded
    xxe_txt = client.get(
        f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/text",
        headers=as_("ana"),
    ).json()
    assert xxe_txt["state"] == "failed" and xxe_txt["error"]
    again = client.post(
        f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/read-again",
        headers=as_("ana"),
    )
    assert again.status_code == 409

    # Outsider gets 404 everywhere
    assert client.get(f"/api/spaces/{room}/files", headers=as_("chloe")).status_code == 404
    assert (
        client.get(f"/api/spaces/{room}/files/{art['artifact_id']}/text", headers=as_("chloe")).status_code == 404
    )


def test_zip_expansion_with_limits_and_safety(client):
    from edge_api.file_reader import drain_pending_files

    room = client.post(
        "/api/spaces", json={"name": "Zip Room", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Reject zip slip
    slip = io.BytesIO()
    with zipfile.ZipFile(slip, "w") as zf:
        zf.writestr("../escape.txt", "nope")
    assert (
        client.post(
            f"/api/spaces/{room}/files/zip",
            files={"file": ("slip.zip", slip.getvalue(), "application/zip")},
            headers=as_("ana"),
        ).status_code
        == 400
    )

    # An unsafe path further back refuses the archive before anything is added.
    late = io.BytesIO()
    with zipfile.ZipFile(late, "w") as zf:
        zf.writestr("good.txt", "fine")
        zf.writestr("../escape.txt", "nope")
    post = {"files": {"file": ("late.zip", late.getvalue(), "application/zip")}, "headers": as_("ana")}
    assert client.post(f"/api/spaces/{room}/files/zip", **post).status_code == 400
    assert client.get(f"/api/spaces/{room}/files", headers=as_("ana")).json()["files"] == []

    # One damaged file inside doesn't stop the others.
    hurt = io.BytesIO()
    with zipfile.ZipFile(hurt, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("bad.txt", "words " * 400)
        zf.writestr("fine.txt", "fine")
    raw = bytearray(hurt.getvalue())
    raw[45:60] = b"\xff" * 15
    res = client.post(
        f"/api/spaces/{room}/files/zip",
        files={"file": ("hurt.zip", bytes(raw), "application/zip")},
        headers=as_("ana"),
    )
    assert res.status_code == 201, res.text
    assert [u["name"] for u in res.json()["uploaded"]] == ["fine.txt"]
    assert res.json()["skipped"] == [{"name": "bad.txt", "reason": "Damaged in the zip."}]

    # Valid zip with good files + macOS junk + unsupported ext + nested zip
    bundle = io.BytesIO()
    with zipfile.ZipFile(bundle, "w") as zf:
        zf.writestr("Folder/LoanA.pdf", _make_pdf(["Borrower is Meridian Holdings."]))
        zf.writestr("Folder/Model.xlsx", _make_xlsx({"Debt": [(1, {"A1": "Tranche", "B1": "Amount", "C1": "Leverage"}), (2, {"A2": "TLB", "B2": "250", "C2": "4.5"}), (3, {"B3": "1,204"})]}))
        zf.writestr("__MACOSX/._LoanA.pdf", b"junk")
        zf.writestr("notes.exe", b"MZ")
        zf.writestr("inner.zip", b"PK\x03\x04")

    res = client.post(
        f"/api/spaces/{room}/files/zip",
        files={"file": ("deal-room.zip", bundle.getvalue(), "application/zip")},
        data={"skip_known": "true", "post_message": "false"},
        headers=as_("ana"),
    )
    assert res.status_code == 201, res.text
    out = res.json()
    assert len(out["uploaded"]) == 2
    assert {u["name"] for u in out["uploaded"]} == {"LoanA.pdf", "Model.xlsx"}
    assert len(out["skipped"]) == 2  # notes.exe + inner.zip (macOS junk silently ignored)

    asyncio.run(drain_pending_files(10))

    # Re-uploading same zip skips both already-present files
    res2 = client.post(
        f"/api/spaces/{room}/files/zip",
        files={"file": ("deal-room.zip", bundle.getvalue(), "application/zip")},
        data={"skip_known": "true", "post_message": "false"},
        headers=as_("ben"),
    )
    assert res2.status_code == 201
    assert len(res2.json()["uploaded"]) == 0 and len(res2.json()["already_here"]) == 2

    # Verify XLSX cell positions preserved (empty col A on row 3 keeps B3!)
    xlsx_id = next(u["artifact_id"] for u in out["uploaded"] if u["name"] == "Model.xlsx")
    txt = client.get(f"/api/spaces/{room}/files/{xlsx_id}/text", headers=as_("ana")).json()
    assert txt["chunks"][0]["heading"] == "Sheet: Debt · rows 1-3"
    assert txt["chunks"][0]["text"].splitlines()[2] == " | 1,204"


def test_review_grid_end_to_end_excel_export_formulas_and_citations(client, stack):
    core, s = stack["core"], stack["session"]
    # Register extractor + grid-reader roles in core if not yet present
    core.post(
        f"{s}/v1/agent-definitions",
        json={"role": "extractor", "version": 1, "tools": ["room_files.search", "room_files.read"]},
    ).raise_for_status()
    core.post(
        f"{s}/v1/agent-definitions",
        json={"role": "grid_reader", "version": 1, "tools": ["grids.list", "grids.read"]},
    ).raise_for_status()

    room = client.post(
        "/api/spaces", json={"name": "Falcon Credit Room", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Upload 2 PDFs (one with formula-injection text in borrower name!)
    pdf1 = _make_pdf([
        "CREDIT AGREEMENT. Borrower: =HYPERLINK(\"http://evil.invalid\",\"Meridian\"). Governed by New York law.",
        "Maximum Leverage Ratio is 4.50x. Maturity Date is June 30, 2029. Mutual: Yes.",
    ])
    pdf2 = _make_pdf([
        "CREDIT AGREEMENT. Borrower: +Northwind Corp. Governed by Delaware law.",
        "Maximum Leverage Ratio is 6.25x. Maturity Date is December 31, 2027. Mutual: No.",
    ])
    a1 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("Meridian.pdf", pdf1, "application/pdf")},
        data={"post_message": "false"},
        headers=as_("ana"),
    ).json()["artifact_id"]
    a2 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("Northwind.pdf", pdf2, "application/pdf")},
        data={"post_message": "false"},
        headers=as_("ana"),
    ).json()["artifact_id"]

    # Starter sets are returned + user can create/update/delete a saved question set
    sets = client.get("/api/question-sets", headers=as_("ana")).json()
    assert sum(1 for x in sets if x["starter"]) == 4

    questions = [
        {"title": "Borrower", "question": "Who is the borrower?", "answer_type": "text"},
        {
            "title": "Leverage",
            "question": "What is the maximum leverage ratio?",
            "answer_type": "number",
            "unit": "x",
            "flag_rule": {"when": "above", "value": "5", "note": "Above 5x threshold"},
        },
        {"title": "Maturity", "question": "When does it mature?", "answer_type": "date"},
        {"title": "Mutual", "question": "Is it mutual?", "answer_type": "yes_no"},
    ]
    saved_set = client.post(
        "/api/question-sets",
        json={"name": "Quick Credit Check", "description": "Core terms", "questions": questions, "space_id": room},
        headers=as_("ana"),
    )
    assert saved_set.status_code == 201, saved_set.text
    set_id = saved_set.json()["set_id"]

    # Create grid via edge
    created = client.post(
        f"/api/spaces/{room}/grids",
        json={"title": "Falcon Loan Review", "questions": questions, "from_set_ids": [set_id], "artifact_ids": [a1, a2]},
        headers=as_("ana"),
    )
    assert created.status_code == 201, created.text
    grid_id = created.json()["grid_id"]

    # Outsider gets 404
    assert client.get(f"/api/grids/{grid_id}", headers=as_("chloe")).status_code == 404
    assert client.post(f"/api/grids/{grid_id}/export", headers=as_("chloe")).status_code == 404

    # Answer both rows via core launches API (simulating extractor worker)
    claimed = core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json()
    assert len(claimed) == 2
    for launch in claimed:
        is_meridian = "Meridian.pdf" in launch["prompt"]
        answers = (
            [
                {"question": "q1", "stated": True, "value": '=HYPERLINK("http://evil.invalid","Meridian")', "confidence": "high",
                 "sources": [{"quote": 'Borrower: =HYPERLINK("http://evil.invalid","Meridian")', "page": 1}]},
                {"question": "q2", "stated": True, "value": "4.50x", "confidence": "high",
                 "sources": [{"quote": "Maximum Leverage Ratio is 4.50x", "page": 2}]},
                {"question": "q3", "stated": True, "value": "2029-06-30", "confidence": "high",
                 "sources": [{"quote": "Maturity Date is June 30, 2029", "page": 2}]},
                {"question": "q4", "stated": True, "value": "Yes", "confidence": "high",
                 "sources": [{"quote": "Mutual: Yes", "page": 2}]},
            ]
            if is_meridian
            else [
                {"question": "q1", "stated": True, "value": "+Northwind Corp", "confidence": "high",
                 "sources": [{"quote": "Borrower: +Northwind Corp", "page": 1}]},
                {"question": "q2", "stated": True, "value": "6.25x", "confidence": "high",
                 "sources": [{"quote": "Maximum Leverage Ratio is 6.25x", "page": 2}]},
                {"question": "q3", "stated": True, "value": "2027-12-31", "confidence": "high",
                 "sources": [{"quote": "Maturity Date is December 31, 2027", "page": 2}]},
                {"question": "q4", "stated": True, "value": "No", "confidence": "high",
                 "sources": [{"quote": "Mutual: No", "page": 2}]},
            ]
        )
        core.post(f"{s}/v1/tasks/{launch['task_id']}/result", json={"result": {"answers": answers}}).raise_for_status()

    # Check grid detail, rows, cell detail, and person correction through edge
    g = client.get(f"/api/grids/{grid_id}", headers=as_("ben")).json()
    assert g["progress"]["files_done"] == 2 and g["progress"]["flagged"] == 1
    rows_res = client.get(f"/api/grids/{grid_id}/rows", headers=as_("ben")).json()
    assert len(rows_res["rows"]) == 2
    lev_col = next(c["column_id"] for c in g["columns"] if c["title"] == "Leverage")
    nw_row = next(r["row_id"] for r in rows_res["rows"] if r["name"] == "Northwind.pdf")
    cell_det = client.get(f"/api/grids/{grid_id}/cells/{nw_row}/{lev_col}", headers=as_("ben")).json()
    assert cell_det["flag"] == "rule" and "Above 5x" in cell_det["flag_reason"]

    # Export to Excel via edge: downloads .xlsx AND saves artifact into room!
    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_("ben"))
    assert exp.status_code == 200, exp.text
    assert "spreadsheetml" in exp.headers["content-type"]
    saved_art_id = exp.headers.get("x-conclave-artifact-id")
    assert saved_art_id and saved_art_id.startswith("art_")

    # Saved artifact is downloadable by room member Ben and invisible to outsider Chloe
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_("ben")).status_code == 200
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_("chloe")).status_code == 404

    # Inspect the exported Excel workbook thoroughly
    wb = load_workbook(io.BytesIO(exp.content), data_only=False)
    assert wb.sheetnames == ["Summary", "Answers", "Sources", "Flags"]

    ws_sum = wb["Summary"]
    assert ws_sum["B4"].value == "=COUNTA(Answers!A2:A3)"
    assert ws_sum["E4"].value == "=SUM(E7:E10)"
    # Row 8 is Leverage (number): live AVERAGE, MIN, MAX, SUM, COUNTIF flags
    assert ws_sum["C8"].value == '=COUNTA(Answers!C2:C3)-COUNTIF(Answers!C2:C3,"Not stated")-COUNTIF(Answers!C2:C3,"Error:*")'
    assert ws_sum["E8"].value == '=COUNTIF(Flags!C2:C3,"<>")'
    assert ws_sum["F8"].value == '=IF(COUNT(Answers!C2:C3)>0,AVERAGE(Answers!C2:C3),"")'
    assert ws_sum["G8"].value == '=IF(COUNT(Answers!C2:C3)>0,MIN(Answers!C2:C3),"")'
    assert ws_sum["H8"].value == '=IF(COUNT(Answers!C2:C3)>0,MAX(Answers!C2:C3),"")'
    assert ws_sum["I8"].value == '=IF(COUNT(Answers!C2:C3)>0,SUM(Answers!C2:C3),"")'
    # Row 10 is Mutual (yes_no): live COUNTIF Yes / No
    assert ws_sum["F10"].value == '=COUNTIF(Answers!E2:E3,"Yes")'
    assert ws_sum["G10"].value == '=COUNTIF(Answers!E2:E3,"No")'

    ws_ans = wb["Answers"]
    # Formula injection neutralized: neither =HYPERLINK nor +Northwind is a formula!
    assert ws_ans["B2"].data_type == "s" and str(ws_ans["B2"].value).startswith("'")
    assert ws_ans["B3"].data_type == "s" and str(ws_ans["B3"].value).startswith("'")
    # Typed numeric and date values + hyperlinks to Sources
    assert ws_ans["C2"].value == 4.5 and ws_ans["C2"].number_format == '0.00"x"'
    assert ws_ans["C3"].value == 6.25
    assert ws_ans["D2"].value.date() == dt.date(2029, 6, 30)
    assert ws_ans["C2"].hyperlink is not None and re.match(r"^#Sources!A\d+$", ws_ans["C2"].hyperlink.target)
    assert ws_ans["F2"].value == '=COUNTIF(Flags!B2:E2,"<>")'

    ws_flags = wb["Flags"]
    assert ws_flags["C2"].value is None
    assert ws_flags["C3"].value and "Above 5x" in str(ws_flags["C3"].value)

    ws_src = wb["Sources"]
    assert ws_src.max_row >= 9  # header + 8 cited cells

    # Grid citations created by an agent reading this grid open cleanly through /api/citations
    t_id = core.post(
        f"{s}/v1/tasks",
        json={"space_id": room, "requested_by": "ana", "agent_role": "grid_reader"},
    ).json()["task_id"]
    read_res = core.post(f"{s}/v1/tasks/{t_id}/grids/read", json={"grid_id": grid_id}).json()
    cite = client.get(
        "/api/citations",
        params={"server": "grids", "object_ref": read_res["id"], "task_id": t_id},
        headers=as_("ben"),
    )
    assert cite.status_code == 200, cite.text
    assert "4.5x" in cite.json()["evidence"]["text"]
    assert (
        client.get(
            "/api/citations",
            params={"server": "grids", "object_ref": read_res["id"], "task_id": t_id},
            headers=as_("chloe"),
        ).status_code
        == 404
    )

    # Late joiner cannot see pre-join grid, and export after someone joins still downloads without saving to the room
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("ana")).raise_for_status()
    assert client.get(f"/api/grids/{grid_id}", headers=as_("chloe")).status_code == 404
    grid_after_join = client.get(f"/api/grids/{grid_id}", headers=as_("ana")).json()
    expected_late = "Someone joined this room after this grid was created, so the Excel file can't be saved in the room."
    assert grid_after_join["can_save_export"] is False and grid_after_join["export_save_reason"] == expected_late
    exp_after_join = client.post(f"/api/grids/{grid_id}/export", headers=as_("ana"))
    assert exp_after_join.status_code == 200
    assert exp_after_join.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in exp_after_join.headers
    assert exp_after_join.headers.get("x-conclave-save-reason") == expected_late
    assert exp_after_join.content[:2] == b"PK"

    # Archived personal room: grid opens cleanly, surfaces archived export reason before click, and downloads with audit
    client.post("/api/personal/sessions", json={"name": "Keep Active Grid"}, headers=as_("ana")).raise_for_status()
    arch_room = client.post("/api/personal/sessions", json={"name": "Archived Grid Space"}, headers=as_("ana")).json()["space_id"]
    arch_art = client.post(
        f"/api/spaces/{arch_room}/files",
        files={"file": ("Archived.pdf", pdf1, "application/pdf")},
        data={"post_message": "false"},
        headers=as_("ana"),
    ).json()["artifact_id"]
    arch_grid = client.post(
        f"/api/spaces/{arch_room}/grids",
        json={"title": "Archived Loan Review", "questions": questions[:1], "artifact_ids": [arch_art]},
        headers=as_("ana"),
    ).json()["grid_id"]
    client.patch(f"/api/spaces/{arch_room}", json={"archived": True}, headers=as_("ana")).raise_for_status()
    arch_det = client.get(f"/api/grids/{arch_grid}", headers=as_("ana")).json()
    expected_arch = "This room is archived, so the Excel file can't be saved in the room."
    assert arch_det["archived"] is True and arch_det["can_edit"] is False
    assert arch_det["can_save_export"] is False and arch_det["export_save_reason"] == expected_arch
    arch_exp = client.post(f"/api/grids/{arch_grid}/export", headers=as_("ana"))
    assert arch_exp.status_code == 200
    assert arch_exp.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in arch_exp.headers
    assert arch_exp.headers.get("x-conclave-save-reason") == expected_arch
    assert arch_exp.content[:2] == b"PK"
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"]) as conn:
        cnt = conn.execute(
            "select count(*) from audit_event where stream = 'grid_export' and record->>'grid_id' = %s",
            (arch_grid,),
        ).fetchone()[0]
    assert cnt >= 1

    # Clean up question set and grid
    assert client.delete(f"/api/question-sets/{set_id}", headers=as_("ana")).status_code == 200
    assert client.delete(f"/api/grids/{grid_id}", headers=as_("ben")).status_code == 403
    assert client.delete(f"/api/grids/{grid_id}", headers=as_("ana")).status_code == 200


def test_grid_excel_and_scenario_workbook_strip_illegal_xml_control_chars():
    """Grid Excel export and scenario workbook renderer must strip XML control chars from unit / number_format."""
    from edge_api.grid_excel import build_grid_workbook
    from edge_api.scenario_workbook import render

    payload = {
        "title": "Credit Grid",
        "space_name": "Desk",
        "columns": [
            {"column_id": "c1", "title": "Debt", "question": "Total debt?", "answer_type": "number", "unit": "$M\x07"}
        ],
        "rows": [{"name": "deal.pdf", "cells": {"c1": {"stated": True, "value": 120, "text": "$120M"}}}],
    }
    data = build_grid_workbook(payload)
    assert data.startswith(b"PK\x03\x04")

    plan = {
        "title": "Calc",
        "sheets": [
            {
                "name": "Summary",
                "widths": [16],
                "freeze": None,
                "cells": [[1, 1, "n", 120, 120, "value", '#,##0" M\x07"']],
                "lists": [],
            }
        ],
    }
    assert render(plan).startswith(b"PK\x03\x04")


def test_inline_chart_csv_export_neutralizes_formulas_and_keeps_negative_numbers():
    """InlineChart.tsx CSV export neutralizes leading =/+/-/@/tab/CR formula triggers while keeping plain negative numbers numeric."""
    import re
    import subprocess

    src = Path(__file__).resolve().parents[1] / "web" / "src" / "components" / "viewers" / "InlineChart.tsx"
    text = src.read_text(encoding="utf-8")
    start = text.index("const exportCsv = () => {")
    end = text.index("const downloadSvg = () => {")
    fn_body = text[start:end]
    assert any(marker in fn_body for marker in ("^[=+\\-@]", "^[=+@", 'startsWith("=")', "quote", "formula"))

    # Execute the actual esc(v) function extracted from InlineChart.tsx in Node.
    m = re.search(r"const esc = \(v: unknown\) => \{(.*?)\n    \};", fn_body, re.DOTALL)
    assert m, f"could not locate esc() in InlineChart.tsx:\n{fn_body}"
    js = (
        "const esc = (v) => {"
        + m.group(1)
        + """
        };
        const cases = [
          [-42, "-42"],
          [-3.14, "-3.14"],
          ["-42", "-42"],
          ["-0.5", "-0.5"],
          ["=1+1", "'=1+1"],
          ['=HYPERLINK("https://evil.test","Open")', `"'=HYPERLINK(""https://evil.test"",""Open"")"`],
          ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
          ["-(1+1)", "'-(1+1)"],
          ["-A1", "'-A1"],
          ["@SUM(1+1)", "'@SUM(1+1)"],
          ["  =1+1", "'  =1+1"],
          ["\\t=1+1", "'\\t=1+1"],
          ["\\r=1+1", `"'\\r=1+1"`],
        ];
        for (const [inp, want] of cases) {
          const got = esc(inp);
          if (got !== want) {
            console.error(JSON.stringify({ inp, got, want }));
            process.exit(1);
          }
        }
        """
    )
    proc = subprocess.run(["node", "-e", js], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, f"InlineChart CSV esc() mismatch: {proc.stderr or proc.stdout}"


def _find_chrome() -> str | None:
    for cand in (
        os.environ.get("CHROME_BIN"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
    ):
        if cand and Path(cand).exists():
            return cand
    return None


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


from .conftest import Served as _Served


def test_chrome_data_rooms_review_grid_and_page_900_source(client, stack):
    """Real headless Chrome verification: Data rooms list, virtualized review grid, cell inspector,
    live correction, opening a page-900 source in ArtifactDrawer, dark mode, and 390px phone layout."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, s = stack["core"], stack["session"]
    core.post(
        f"{s}/v1/agent-definitions",
        json={"role": "extractor", "version": 1, "tools": ["room_files.search", "room_files.read"]},
    ).raise_for_status()

    room = client.post(
        "/api/spaces", json={"name": "Project Atlas Data Room", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Register a 950-page file directly in core with text on page 1 and page 900 to test jumping past section 250!
    big_chunks = [{"page": p, "heading": f"Page {p}", "text": f"Section {p} boilerplate."} for p in range(1, 901)]
    big_chunks[899] = {
        "page": 900,
        "heading": "Page 900",
        "text": "Section 9.12 Maximum Leverage. The Borrower shall not permit the Leverage Ratio to exceed 4.75 to 1.00.",
    }
    art1 = core.post(
        f"{s}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/atlas-indenture.pdf",
            "name": "Atlas Senior Credit Agreement (950p).pdf",
            "kind": "pdf",
            "size_bytes": 12_400_000,
            "page_count": 950,
            "post_message": False,
            "meta": {"raw_sha256": "sha256:atlas950"},
            "chunks": big_chunks,
        },
    ).json()["artifact_id"]
    art2 = core.post(
        f"{s}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": "file:///tmp/harbor-loan.pdf",
            "name": "Harbor Holdings Amendment No. 3.pdf",
            "kind": "pdf",
            "size_bytes": 4_200_000,
            "page_count": 88,
            "post_message": False,
            "meta": {"raw_sha256": "sha256:harbor88"},
            "chunks": [
                {"page": 1, "heading": "Page 1", "text": "Borrower: Harbor Holdings LLC. Governed by Delaware law."},
                {"page": 14, "heading": "Page 14", "text": "Maximum Leverage Ratio shall not exceed 6.50 to 1.00."},
            ],
        },
    ).json()["artifact_id"]

    questions = [
        {"title": "Borrower", "question": "Who is the borrower?", "answer_type": "text"},
        {
            "title": "Leverage",
            "question": "What is the maximum leverage ratio?",
            "answer_type": "number",
            "unit": "x",
            "flag_rule": {"when": "above", "value": "5.5", "note": "Above 5.5x investment threshold."},
        },
        {"title": "Governing law", "question": "Which law governs?", "answer_type": "text"},
    ]
    client.post(
        f"/api/spaces/{room}/grids",
        json={"title": "Atlas Credit Diligence", "questions": questions, "artifact_ids": [art1, art2]},
        headers=as_("ana"),
    ).raise_for_status()

    claimed = core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json()
    for c in claimed:
        if "Atlas Senior" in c["prompt"]:
            ans = [
                {"question": "q1", "stated": True, "value": "Atlas Borrower Corp", "confidence": "medium",
                 "sources": [{"quote": "Section 1 boilerplate.", "page": 1}]},
                {"question": "q2", "stated": True, "value": "4.75x", "confidence": "high",
                 "sources": [{"quote": "Leverage Ratio to exceed 4.75 to 1.00", "page": 900}]},
                {"question": "q3", "stated": False, "confidence": "high"},
            ]
        else:
            ans = [
                {"question": "q1", "stated": True, "value": "Harbor Holdings LLC", "confidence": "high",
                 "sources": [{"quote": "Borrower: Harbor Holdings LLC", "page": 1}]},
                {"question": "q2", "stated": True, "value": "6.50x", "confidence": "high",
                 "sources": [{"quote": "Maximum Leverage Ratio shall not exceed 6.50 to 1.00", "page": 14}]},
                {"question": "q3", "stated": True, "value": "Delaware", "confidence": "high",
                 "sources": [{"quote": "Governed by Delaware law", "page": 1}]},
            ]
        core.post(f"{s}/v1/tasks/{c['task_id']}/result", json={"result": {"answers": ans}}).raise_for_status()

    edge_srv = _Served(edge_app, "edge-grids-chrome")
    cdp_port = _free_port()
    user_dir = tempfile.mkdtemp(prefix="conclave-grids-chrome-")
    shots_dir = Path(os.environ["CONCLAVE_GRIDS_SHOTS_DIR"]) if os.environ.get("CONCLAVE_GRIDS_SHOTS_DIR") else None
    if shots_dir:
        shots_dir.mkdir(parents=True, exist_ok=True)

    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1280,860",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(40):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
                continue
            time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"

        import websockets.sync.client as ws_sync

        msg_id = 0
        with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=20 * 1024 * 1024) as conn:
            def cdp(method: str, params: dict | None = None):
                nonlocal msg_id
                msg_id += 1
                want = msg_id
                conn.send(json.dumps({"id": want, "method": method, "params": params or {}}))
                while True:
                    msg = json.loads(conn.recv(timeout=15))
                    if msg.get("id") == want:
                        return msg.get("result")

            def js(expr: str):
                res = cdp("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
                return (res or {}).get("result", {}).get("value")

            def shot(name: str):
                if not shots_dir:
                    return
                res = cdp("Page.captureScreenshot", {"format": "png"})
                if res and res.get("data"):
                    (shots_dir / f"{name}.png").write_bytes(base64.b64decode(res["data"]))

            cdp("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 860, "deviceScaleFactor": 1, "mobile": False})
            cdp("Page.navigate", {"url": f"{edge_srv.url}/"})

            # Sign in as ana
            for _ in range(40):
                if js("Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'ana')"):
                    break
                time.sleep(0.15)
            js("Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'ana')?.click()")

            # Click "Data rooms" in sidebar (Whisper Rail icon button on desktop or drawer row)
            for _ in range(40):
                if js("Array.from(document.querySelectorAll('nav.nav button')).some(b => (b.getAttribute('aria-label') || b.textContent || '').includes('Data rooms'))"):
                    break
                time.sleep(0.15)
            js("Array.from(document.querySelectorAll('nav.nav button')).find(b => (b.getAttribute('aria-label') || b.textContent || '').includes('Data rooms'))?.click()")

            for _ in range(40):
                if js("document.body.textContent.includes('Atlas Credit Diligence')"):
                    break
                time.sleep(0.15)
            assert js("document.body.textContent.includes('Atlas Credit Diligence')")
            shot("01-data-rooms-light")

            # Open the grid
            js("Array.from(document.querySelectorAll('.grid-card')).find(el => el.textContent.includes('Atlas Credit Diligence'))?.click()")
            for _ in range(40):
                if js("document.querySelector('[data-testid=\"grid-progress-summary\"]')?.textContent.includes('2 of 2 files done')"):
                    break
                time.sleep(0.15)
            assert js("document.body.textContent.includes('4.75x')") and js("document.body.textContent.includes('6.5x')")

            # Click the 4.75x cell (Page 900) to open CellInspector
            js("Array.from(document.querySelectorAll('.grid-data-cell')).find(el => el.textContent.includes('4.75x'))?.click()")
            for _ in range(40):
                if js("document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.textContent.includes('Page 900')"):
                    break
                time.sleep(0.15)
            assert js("document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.textContent.includes('Leverage Ratio to exceed 4.75')")
            shot("02-grid-inspector-light")

            # Click "Open source" in CellInspector -> opens ArtifactDrawer at Page 900 with quote highlighted!
            js("Array.from(document.querySelectorAll('[data-testid=\"grid-cell-inspector\"] button.evidence-link')).find(b => b.textContent.includes('Open source'))?.click()")
            for _ in range(50):
                if js("document.querySelector('[data-testid=\"evidence-panel\"]')?.textContent.includes('Page 900') && document.querySelector('[data-testid=\"evidence-panel\"] mark.quote-hit') !== null"):
                    break
                time.sleep(0.15)
            assert js("document.querySelector('[data-testid=\"evidence-panel\"] mark.quote-hit')?.textContent.includes('4.75')")
            shot("03-source-page-900-light")

            # Close evidence panel with Escape
            js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
            time.sleep(0.2)

            # Toggle dark mode and capture screenshot
            js("document.querySelector('button[aria-label=\"Toggle theme\"]')?.click()")
            time.sleep(0.25)
            assert js("document.documentElement.classList.contains('dark')")
            shot("04-grid-inspector-dark")

            # Switch back to light mode and test 390px phone layout (one file at a time, zero horizontal overflow)
            js("document.querySelector('button[aria-label=\"Toggle theme\"]')?.click()")
            js("document.querySelector('[data-testid=\"grid-cell-inspector\"] button[aria-label=\"Close details\"]')?.click()")
            cdp("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True})
            time.sleep(0.3)
            phone_visible = js("getComputedStyle(document.querySelector('[data-testid=\"grid-phone-view\"]')).display !== 'none'")
            overflow = js("document.documentElement.scrollWidth > window.innerWidth + 2")
            assert phone_visible is True
            assert overflow is False, "Horizontal overflow detected at 390px phone width"
            shot("05-grid-phone-390")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)
        edge_srv.server.should_exit = True


def test_grid_excel_summary_excludes_error_cells_from_answered():
    import tempfile

    import duke_sheets
    from edge_api.grid_excel import build_grid_workbook

    payload = {
        "title": "Error Count Grid",
        "space_name": "Deal Room",
        "columns": [
            {"column_id": "col1", "title": "Revenue", "answer_type": "text", "unit": ""},
            {"column_id": "col2", "title": "Leverage", "answer_type": "number", "unit": "x"},
        ],
        "rows": [
            {
                "artifact_id": "art1",
                "name": "doc1.pdf",
                "page_count": 1,
                "cells": {
                    "col1": {"stated": True, "text": "$100M", "value": "$100M"},
                    "col2": {"stated": True, "text": "4.5x", "value": 4.5},
                },
            },
            {
                "artifact_id": "art2",
                "name": "doc2.pdf",
                "page_count": 1,
                "cells": {
                    "col1": {"stated": False},
                    "col2": {"error": "couldn't parse"},
                },
            },
            {
                "artifact_id": "art3",
                "name": "doc3.pdf",
                "page_count": 1,
                "cells": {
                    "col1": {"error": "timed out"},
                    "col2": {"stated": False},
                },
            },
        ],
    }
    raw = build_grid_workbook(payload)
    with tempfile.NamedTemporaryFile(suffix=".xlsx") as tmp:
        tmp.write(raw)
        tmp.flush()
        wb = duke_sheets.Workbook.open(tmp.name)
        wb.calculate()
        summary = wb.get_sheet("Summary")
        assert str(summary.get_calculated_value("C7")) == "1"
        assert str(summary.get_calculated_value("D7")) == "1"
        assert str(summary.get_calculated_value("C8")) == "1"
        assert str(summary.get_calculated_value("D8")) == "1"
        assert str(summary.get_calculated_value("C9")) == "2"


def test_legacy_stored_question_with_control_chars_loads_and_exports_valid_xlsx(client, stack):
    import duke_sheets
    import psycopg

    room = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Control Char Export Room"},
        headers=as_("ana"),
    ).json()["space_id"]

    # New question with Excel-illegal control char is refused through Edge too.
    bad = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Bad Unit Grid",
            "questions": [{"title": "Size", "question": "Size?", "answer_type": "number", "unit": "$m\x07"}],
        },
        headers=as_("ana"),
    )
    assert bad.status_code == 422 and "control characters" in str(bad.json()).lower()

    # Upload a file, build a valid grid, then simulate a legacy DB column containing control chars.
    up = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("legacy.txt", b"Facility size is $125m.", "text/plain")},
        headers=as_("ana"),
    )
    up.raise_for_status()
    art_id = up.json()["artifact_id"]
    made = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Legacy Control Grid",
            "questions": [{"title": "Size", "question": "Facility size?", "answer_type": "number", "unit": "$m"}],
            "artifact_ids": [art_id],
        },
        headers=as_("ana"),
    )
    made.raise_for_status()
    grid_id = made.json()["grid_id"]
    detail = client.get(f"/api/grids/{grid_id}", headers=as_("ana")).json()
    col_id = detail["columns"][0]["column_id"]
    row_id = client.get(f"/api/grids/{grid_id}/rows", headers=as_("ana")).json()["rows"][0]["row_id"]
    client.post(
        f"/api/grids/{grid_id}/cells/{row_id}/{col_id}",
        json={"action": "correct", "stated": True, "value": "125"},
        headers=as_("ana"),
    ).raise_for_status()

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(
            "update grid_column set title = %s, question = %s, unit = %s where column_id = %s",
            ("Size\x01", "Facility\x0b size?", "$m\x07", col_id),
        )

    assert client.get(f"/api/grids/{grid_id}", headers=as_("ana")).status_code == 200
    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_("ana"))
    assert exp.status_code == 200, exp.text
    wb_ox = load_workbook(io.BytesIO(exp.content), data_only=False)
    assert wb_ox["Answers"]["B2"].value == 125
    assert wb_ox["Answers"]["B2"].number_format == '"$"#,##0.0"m"'
    with tempfile.NamedTemporaryFile(suffix=".xlsx") as tmp:
        tmp.write(exp.content)
        tmp.flush()
        wb_ds = duke_sheets.Workbook.open(tmp.name)
        wb_ds.calculate()
        assert str(wb_ds.get_sheet("Summary").get_calculated_value("C7")) == "1"

