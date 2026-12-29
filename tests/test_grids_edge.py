"""Data rooms, background file extraction, zip expansion, review grids, and Excel export through conclave-edge."""

from __future__ import annotations

import asyncio
import datetime as dt
import io
import os
import re
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path

import psycopg
from openpyxl import load_workbook

from .browser_driver import ChromeSession
from .conftest import Served
from .helpers import as_user, create_room, minimal_pdf, minimal_xlsx


def _zip_bytes(entries: dict[str, bytes | str], *, compression: int = zipfile.ZIP_STORED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=compression) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _upload_file(
    client,
    room: str,
    name: str,
    data: bytes,
    who: str = "ana",
    *,
    mime: str = "application/pdf",
    endpoint: str = "files",
    **form: str,
):
    return client.post(
        f"/api/spaces/{room}/{endpoint}",
        files={"file": (name, data, mime)},
        data=form or None,
        headers=as_user(who),
    )


def _calc_summary(raw: bytes):
    import duke_sheets

    with tempfile.NamedTemporaryFile(suffix=".xlsx") as tmp:
        tmp.write(raw)
        tmp.flush()
        wb = duke_sheets.Workbook.open(tmp.name)
        wb.calculate()
        return wb.get_sheet("Summary")


def test_background_file_reading_big_pdf_scans_and_corrupt_discard(client, stack):
    from edge_api.file_reader import drain_pending_files

    room = create_room(client, "ana", "Big Files Room", ["ben"])

    # 1. 220-page PDF (above the old 150-page limit) uploaded in background mode
    pages = [
        f"Page {i} terms." + (" Maximum leverage ratio is 4.25x." if i == 215 else "")
        for i in range(1, 221)
    ]
    big_pdf = minimal_pdf(pages)
    up = _upload_file(client, room, "Indenture220.pdf", big_pdf, post_message="false", background="true", skip_known="true")
    assert up.status_code == 201, up.text
    art = up.json()
    assert art["text_state"] == "waiting" and art["already_here"] is False

    # Uploading the exact same file with skip_known=true by the uploader skips it while pending (P2-H5 quarantines
    # pending files from other members until classification finishes; ben's dedup is verified once ready below).
    dup_own = _upload_file(
        client, room, "Indenture220-copy.pdf", big_pdf, "ana", post_message="false", background="true", skip_known="true"
    )
    assert dup_own.status_code == 201 and dup_own.json()["already_here"] is True
    assert dup_own.json()["artifact_id"] == art["artifact_id"]

    # 2. Scanned PDF (no text) uploaded in background mode
    up_scan = _upload_file(client, room, "Scanned.pdf", minimal_pdf(["", ""]), post_message="false", background="true")
    assert up_scan.status_code == 201

    # 3. Malicious XXE XLSX uploaded in background mode: header passes, background reader rejects and discards bytes!
    xxe = _zip_bytes({"xl/worksheets/sheet1.xml": '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w/>'})
    up_xxe = _upload_file(
        client, room, "evil_bg.xlsx", xxe, mime="application/octet-stream", post_message="false", background="true"
    )
    assert up_xxe.status_code == 201 and up_xxe.json()["text_state"] == "waiting"

    # Drain background file reader (the live lifespan worker may also claim one of the 3 concurrently)
    ids = [art["artifact_id"], up_scan.json()["artifact_id"], up_xxe.json()["artifact_id"]]
    deadline = time.monotonic() + 45.0
    while True:
        asyncio.run(drain_pending_files(20))
        states = [client.get(f"/api/spaces/{room}/files/{aid}/text", headers=as_user("ana")).json()["state"] for aid in ids]
        if all(st not in ("waiting", "reading") for st in states):
            break
        assert time.monotonic() < deadline, f"Files did not finish reading: {states}"
        time.sleep(0.05)

    # Jump straight to page 215 and search inside the 220-page PDF
    w = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text", params={"page": 215, "limit": 5}, headers=as_user("ben")
    )
    assert w.status_code == 200, w.text
    w_data = w.json()
    assert w_data["state"] == "ready" and w_data["page_count"] == 220
    assert w_data["chunks"][0]["page"] == 215 and "4.25x" in w_data["chunks"][0]["text"]
    assert w_data["has_before"] is True and w_data["has_after"] is True

    # Once classified 'ready', another member uploading the same file with skip_known=true hits dedup cleanly.
    dup_ben = _upload_file(
        client, room, "Indenture220-ben-copy.pdf", big_pdf, "ben", post_message="false", background="true", skip_known="true"
    )
    assert dup_ben.status_code == 201 and dup_ben.json()["already_here"] is True
    assert dup_ben.json()["artifact_id"] == art["artifact_id"]

    found = client.get(
        f"/api/spaces/{room}/files/{art['artifact_id']}/text", params={"find": "4.25x"}, headers=as_user("ben")
    ).json()
    assert [m["page"] for m in found["matches"]] == [215]

    # Scanned PDF reports no_text clearly
    scan_txt = client.get(
        f"/api/spaces/{room}/files/{up_scan.json()['artifact_id']}/text", headers=as_user("ana")
    ).json()
    assert scan_txt["state"] == "no_text" and "scan" in scan_txt["notice"].lower()

    # Corrupt/XXE file is marked failed and cannot be read-again because its bytes were discarded
    xxe_txt = client.get(
        f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/text", headers=as_user("ana")
    ).json()
    assert xxe_txt["state"] == "failed" and xxe_txt["error"]
    assert client.post(
        f"/api/spaces/{room}/files/{up_xxe.json()['artifact_id']}/read-again", headers=as_user("ana")
    ).status_code == 409

    # Outsider gets 404 everywhere
    assert client.get(f"/api/spaces/{room}/files", headers=as_user("chloe")).status_code == 404
    assert client.get(f"/api/spaces/{room}/files/{art['artifact_id']}/text", headers=as_user("chloe")).status_code == 404


def test_zip_expansion_with_limits_and_safety(client):
    from edge_api.file_reader import drain_pending_files

    room = create_room(client, "ana", "Zip Room", ["ben"])

    # Reject zip slip (including unsafe path further back before anything is added)
    slip = _zip_bytes({"../escape.txt": "nope"})
    assert _upload_file(client, room, "slip.zip", slip, mime="application/zip", endpoint="files/zip").status_code == 400

    late = _zip_bytes({"good.txt": "fine", "../escape.txt": "nope"})
    assert _upload_file(client, room, "late.zip", late, mime="application/zip", endpoint="files/zip").status_code == 400
    assert client.get(f"/api/spaces/{room}/files", headers=as_user("ana")).json()["files"] == []

    # One damaged file inside doesn't stop the others.
    hurt = bytearray(_zip_bytes({"bad.txt": "words " * 400, "fine.txt": "fine"}, compression=zipfile.ZIP_DEFLATED))
    hurt[45:60] = b"\xff" * 15
    res = _upload_file(client, room, "hurt.zip", bytes(hurt), mime="application/zip", endpoint="files/zip")
    assert res.status_code == 201, res.text
    assert [u["name"] for u in res.json()["uploaded"]] == ["fine.txt"]
    assert res.json()["skipped"] == [{"name": "bad.txt", "reason": "Damaged in the zip."}]

    # Valid zip with good files + macOS junk + unsupported ext + nested zip
    bundle = _zip_bytes({
        "Folder/LoanA.pdf": minimal_pdf(["Borrower is Meridian Holdings."]),
        "Folder/Model.xlsx": minimal_xlsx(
            {"Debt": [["Tranche", "Amount", "Leverage"], ["TLB", "250", "4.5"], [None, "1,204"]]}
        ),
        "__MACOSX/._LoanA.pdf": b"junk",
        "notes.exe": b"MZ",
        "inner.zip": b"PK\x03\x04",
    })
    res = _upload_file(
        client, room, "deal-room.zip", bundle, mime="application/zip", endpoint="files/zip", skip_known="true", post_message="false"
    )
    assert res.status_code == 201, res.text
    out = res.json()
    assert len(out["uploaded"]) == 2
    assert {u["name"] for u in out["uploaded"]} == {"LoanA.pdf", "Model.xlsx"}
    assert len(out["skipped"]) == 2  # notes.exe + inner.zip (macOS junk silently ignored)

    asyncio.run(drain_pending_files(10))

    # Re-uploading same zip skips both already-present files
    res2 = _upload_file(
        client, room, "deal-room.zip", bundle, "ben", mime="application/zip", endpoint="files/zip", skip_known="true", post_message="false"
    )
    assert res2.status_code == 201
    assert len(res2.json()["uploaded"]) == 0 and len(res2.json()["already_here"]) == 2

    # Verify XLSX cell positions preserved (empty col A on row 3 keeps B3!)
    xlsx_id = next(u["artifact_id"] for u in out["uploaded"] if u["name"] == "Model.xlsx")
    txt = client.get(f"/api/spaces/{room}/files/{xlsx_id}/text", headers=as_user("ana")).json()
    assert txt["chunks"][0]["heading"] == "Sheet: Debt · rows 1-3"
    assert txt["chunks"][0]["text"].splitlines()[2] == " | 1,204"


def test_review_grid_end_to_end_excel_export_formulas_and_citations(client, stack):
    core, s = stack["core"], stack["session"]
    for role, tools in (
        ("extractor", ["room_files.search", "room_files.read"]),
        ("grid_reader", ["grids.list", "grids.read"]),
    ):
        core.post(f"{s}/v1/agent-definitions", json={"role": role, "version": 1, "tools": tools}).raise_for_status()

    room = create_room(client, "ana", "Falcon Credit Room", ["ben"])

    # Upload 2 PDFs (one with formula-injection text in borrower name!)
    pdf1 = minimal_pdf([
        'CREDIT AGREEMENT. Borrower: =HYPERLINK("http://evil.invalid","Meridian"). Governed by New York law.',
        "Maximum Leverage Ratio is 4.50x. Maturity Date is June 30, 2029. Mutual: Yes.",
    ])
    pdf2 = minimal_pdf([
        "CREDIT AGREEMENT. Borrower: +Northwind Corp. Governed by Delaware law.",
        "Maximum Leverage Ratio is 6.25x. Maturity Date is December 31, 2027. Mutual: No.",
    ])
    a1 = _upload_file(client, room, "Meridian.pdf", pdf1, post_message="false").json()["artifact_id"]
    a2 = _upload_file(client, room, "Northwind.pdf", pdf2, post_message="false").json()["artifact_id"]

    # Starter sets are returned + user can create/update/delete a saved question set
    sets = client.get("/api/question-sets", headers=as_user("ana")).json()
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
        headers=as_user("ana"),
    )
    assert saved_set.status_code == 201, saved_set.text
    set_id = saved_set.json()["set_id"]

    # Create grid via edge
    created = client.post(
        f"/api/spaces/{room}/grids",
        json={"title": "Falcon Loan Review", "questions": questions, "from_set_ids": [set_id], "artifact_ids": [a1, a2]},
        headers=as_user("ana"),
    )
    assert created.status_code == 201, created.text
    grid_id = created.json()["grid_id"]

    # Outsider gets 404
    assert client.get(f"/api/grids/{grid_id}", headers=as_user("chloe")).status_code == 404
    assert client.post(f"/api/grids/{grid_id}/export", headers=as_user("chloe")).status_code == 404

    # Answer both rows via core launches API (simulating extractor worker)
    def _ans(rows: list[tuple[str, str, str, int]]) -> list[dict]:
        return [
            {"question": q, "stated": True, "value": v, "confidence": "high", "sources": [{"quote": qt, "page": pg}]}
            for q, v, qt, pg in rows
        ]

    claimed = core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json()
    assert len(claimed) == 2
    for launch in claimed:
        answers = _ans(
            [
                ("q1", '=HYPERLINK("http://evil.invalid","Meridian")', 'Borrower: =HYPERLINK("http://evil.invalid","Meridian")', 1),
                ("q2", "4.50x", "Maximum Leverage Ratio is 4.50x", 2),
                ("q3", "2029-06-30", "Maturity Date is June 30, 2029", 2),
                ("q4", "Yes", "Mutual: Yes", 2),
            ]
            if "Meridian.pdf" in launch["prompt"]
            else [
                ("q1", "+Northwind Corp", "Borrower: +Northwind Corp", 1),
                ("q2", "6.25x", "Maximum Leverage Ratio is 6.25x", 2),
                ("q3", "2027-12-31", "Maturity Date is December 31, 2027", 2),
                ("q4", "No", "Mutual: No", 2),
            ]
        )
        core.post(f"{s}/v1/tasks/{launch['task_id']}/result", json={"result": {"answers": answers}}).raise_for_status()

    # Check grid detail, rows, cell detail, and person correction through edge
    g = client.get(f"/api/grids/{grid_id}", headers=as_user("ben")).json()
    assert g["progress"]["files_done"] == 2 and g["progress"]["flagged"] == 1
    rows_res = client.get(f"/api/grids/{grid_id}/rows", headers=as_user("ben")).json()
    assert len(rows_res["rows"]) == 2
    lev_col = next(c["column_id"] for c in g["columns"] if c["title"] == "Leverage")
    nw_row = next(r["row_id"] for r in rows_res["rows"] if r["name"] == "Northwind.pdf")
    cell_det = client.get(f"/api/grids/{grid_id}/cells/{nw_row}/{lev_col}", headers=as_user("ben")).json()
    assert cell_det["flag"] == "rule" and "Above 5x" in cell_det["flag_reason"]

    # Export to Excel via edge: downloads .xlsx AND saves artifact into room!
    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ben"))
    assert exp.status_code == 200, exp.text
    assert "spreadsheetml" in exp.headers["content-type"]
    saved_art_id = exp.headers.get("x-conclave-artifact-id")
    assert saved_art_id and saved_art_id.startswith("art_")

    # Saved artifact is downloadable by room member Ben and invisible to outsider Chloe
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_user("ben")).status_code == 200
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_user("chloe")).status_code == 404

    # Inspect the exported Excel workbook thoroughly
    wb = load_workbook(io.BytesIO(exp.content), data_only=False)
    assert wb.sheetnames == ["Summary", "Answers", "Sources", "Flags"]

    ws_sum = wb["Summary"]
    for ref, want in (
        ("B4", "=COUNTA(Answers!A2:A3)"),
        ("E4", "=SUM(E7:E10)"),
        ("C8", '=COUNTA(Answers!C2:C3)-COUNTIF(Answers!C2:C3,"Not stated")-COUNTIF(Answers!C2:C3,"Error:*")'),
        ("E8", '=COUNTIF(Flags!C2:C3,"<>")'),
        ("F8", '=IF(COUNT(Answers!C2:C3)>0,AVERAGE(Answers!C2:C3),"")'),
        ("G8", '=IF(COUNT(Answers!C2:C3)>0,MIN(Answers!C2:C3),"")'),
        ("H8", '=IF(COUNT(Answers!C2:C3)>0,MAX(Answers!C2:C3),"")'),
        ("I8", '=IF(COUNT(Answers!C2:C3)>0,SUM(Answers!C2:C3),"")'),
        ("F10", '=COUNTIF(Answers!E2:E3,"Yes")'),
        ("G10", '=COUNTIF(Answers!E2:E3,"No")'),
    ):
        assert ws_sum[ref].value == want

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
    assert wb["Sources"].max_row >= 9  # header + 8 cited cells

    # Grid citations created by an agent reading this grid open cleanly through /api/citations
    t_id = core.post(
        f"{s}/v1/tasks", json={"space_id": room, "requested_by": "ana", "agent_role": "grid_reader"}
    ).json()["task_id"]
    read_res = core.post(f"{s}/v1/tasks/{t_id}/grids/read", json={"grid_id": grid_id}).json()
    cite_params = {"server": "grids", "object_ref": read_res["id"], "task_id": t_id}
    cite = client.get("/api/citations", params=cite_params, headers=as_user("ben"))
    assert cite.status_code == 200, cite.text
    assert "4.5x" in cite.json()["evidence"]["text"]
    assert client.get("/api/citations", params=cite_params, headers=as_user("chloe")).status_code == 404

    # Late joiner cannot see pre-join grid, and export after someone joins still downloads without saving to the room
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")).raise_for_status()
    assert client.get(f"/api/grids/{grid_id}", headers=as_user("chloe")).status_code == 404
    grid_after_join = client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).json()
    expected_late = "Someone joined this room after this grid was created, so the Excel file can't be saved in the room."
    assert grid_after_join["can_save_export"] is False and grid_after_join["export_save_reason"] == expected_late
    exp_after_join = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ana"))
    assert exp_after_join.status_code == 200
    assert exp_after_join.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in exp_after_join.headers
    assert exp_after_join.headers.get("x-conclave-save-reason") == expected_late
    assert exp_after_join.content[:2] == b"PK"

    # Archived personal room: grid opens cleanly, surfaces archived export reason before click, and downloads with audit
    client.post("/api/personal/sessions", json={"name": "Keep Active Grid"}, headers=as_user("ana")).raise_for_status()
    arch_room = client.post(
        "/api/personal/sessions", json={"name": "Archived Grid Space"}, headers=as_user("ana")
    ).json()["space_id"]
    arch_art = _upload_file(client, arch_room, "Archived.pdf", pdf1, post_message="false").json()["artifact_id"]
    arch_grid = client.post(
        f"/api/spaces/{arch_room}/grids",
        json={"title": "Archived Loan Review", "questions": questions[:1], "artifact_ids": [arch_art]},
        headers=as_user("ana"),
    ).json()["grid_id"]
    client.patch(f"/api/spaces/{arch_room}", json={"archived": True}, headers=as_user("ana")).raise_for_status()
    arch_det = client.get(f"/api/grids/{arch_grid}", headers=as_user("ana")).json()
    expected_arch = "This room is archived, so the Excel file can't be saved in the room."
    assert arch_det["archived"] is True and arch_det["can_edit"] is False
    assert arch_det["can_save_export"] is False and arch_det["export_save_reason"] == expected_arch
    arch_exp = client.post(f"/api/grids/{arch_grid}/export", headers=as_user("ana"))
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
    assert client.delete(f"/api/question-sets/{set_id}", headers=as_user("ana")).status_code == 200
    assert client.delete(f"/api/grids/{grid_id}", headers=as_user("ben")).status_code == 403
    assert client.delete(f"/api/grids/{grid_id}", headers=as_user("ana")).status_code == 200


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
    assert build_grid_workbook(payload).startswith(b"PK\x03\x04")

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
    src = Path(__file__).resolve().parents[1] / "web" / "src" / "components" / "viewers" / "InlineChart.tsx"
    text = src.read_text(encoding="utf-8")
    fn_body = text[text.index("const exportCsv = () => {") : text.index("const downloadSvg = () => {")]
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


def test_chrome_data_rooms_review_grid_and_page_900_source(client, stack):
    """Real headless Chrome verification: Data rooms list, virtualized review grid, cell inspector,
    live correction, opening a page-900 source in ArtifactDrawer, dark mode, and 390px phone layout."""
    from edge_api.app import app as edge_app

    core, s = stack["core"], stack["session"]
    core.post(
        f"{s}/v1/agent-definitions",
        json={"role": "extractor", "version": 1, "tools": ["room_files.search", "room_files.read"]},
    ).raise_for_status()

    room = create_room(client, "ana", "Project Atlas Data Room", ["ben"])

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
        headers=as_user("ana"),
    ).raise_for_status()

    for c in core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json():
        ans = (
            [
                {"question": "q1", "stated": True, "value": "Atlas Borrower Corp", "confidence": "medium", "sources": [{"quote": "Section 1 boilerplate.", "page": 1}]},
                {"question": "q2", "stated": True, "value": "4.75x", "confidence": "high", "sources": [{"quote": "Leverage Ratio to exceed 4.75 to 1.00", "page": 900}]},
                {"question": "q3", "stated": False, "confidence": "high"},
            ]
            if "Atlas Senior" in c["prompt"]
            else [
                {"question": "q1", "stated": True, "value": "Harbor Holdings LLC", "confidence": "high", "sources": [{"quote": "Borrower: Harbor Holdings LLC", "page": 1}]},
                {"question": "q2", "stated": True, "value": "6.50x", "confidence": "high", "sources": [{"quote": "Maximum Leverage Ratio shall not exceed 6.50 to 1.00", "page": 14}]},
                {"question": "q3", "stated": True, "value": "Delaware", "confidence": "high", "sources": [{"quote": "Governed by Delaware law", "page": 1}]},
            ]
        )
        core.post(f"{s}/v1/tasks/{c['task_id']}/result", json={"result": {"answers": ans}}).raise_for_status()

    shots_dir = Path(os.environ["CONCLAVE_GRIDS_SHOTS_DIR"]) if os.environ.get("CONCLAVE_GRIDS_SHOTS_DIR") else None

    with (
        Served(edge_app, "edge-grids-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/", width=1280, height=860) as browser,
    ):
        def shot(name: str) -> None:
            browser.screenshot(shots_dir / f"{name}.png" if shots_dir else None)

        browser.set_viewport(1280, 860)
        browser.sign_in_dev("ana")

        # Click "Data rooms" in sidebar (Whisper Rail icon button on desktop or drawer row)
        data_rooms_js = (
            "Array.from(document.querySelectorAll('nav.nav button'))"
            ".find(b => (b.getAttribute('aria-label') || b.textContent || '').includes('Data rooms'))"
        )
        browser.wait_for(f"Boolean({data_rooms_js})", timeout=8.0)
        browser.eval(f"{data_rooms_js}?.click()")

        browser.wait_for("document.body.textContent.includes('Atlas Credit Diligence')", timeout=8.0)
        shot("01-data-rooms-light")

        # Open the grid
        browser.click_text(".grid-card", "Atlas Credit Diligence")
        browser.wait_for(
            'document.querySelector(\'[data-testid="grid-progress-summary"]\')?.textContent.includes("2 of 2 files done")',
            timeout=8.0,
        )
        assert browser.eval("document.body.textContent.includes('4.75x') && document.body.textContent.includes('6.5x')")

        # Click the 4.75x cell (Page 900) to open CellInspector
        browser.click_text(".grid-data-cell", "4.75x")
        browser.wait_for(
            'document.querySelector(\'[data-testid="grid-cell-inspector"]\')?.textContent.includes("Page 900")',
            timeout=8.0,
        )
        assert browser.eval(
            'document.querySelector(\'[data-testid="grid-cell-inspector"]\')?.textContent.includes("Leverage Ratio to exceed 4.75")'
        )
        shot("02-grid-inspector-light")

        # Click "Open source" in CellInspector -> opens ArtifactDrawer at Page 900 with quote highlighted!
        browser.click_text('[data-testid="grid-cell-inspector"] button.evidence-link', "Open source")
        browser.wait_for(
            'document.querySelector(\'[data-testid="evidence-panel"]\')?.textContent.includes("Page 900") '
            '&& document.querySelector(\'[data-testid="evidence-panel"] mark.quote-hit\') !== null',
            timeout=10.0,
        )
        assert browser.eval(
            'document.querySelector(\'[data-testid="evidence-panel"] mark.quote-hit\')?.textContent.includes("4.75")'
        )
        shot("03-source-page-900-light")

        # Close evidence panel with Escape
        browser.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
        time.sleep(0.2)

        # Toggle dark mode and capture screenshot
        browser.click('button[aria-label="Toggle theme"]')
        time.sleep(0.25)
        assert browser.eval("document.documentElement.classList.contains('dark')")
        shot("04-grid-inspector-dark")

        # Switch back to light mode and test 390px phone layout (one file at a time, zero horizontal overflow)
        browser.click('button[aria-label="Toggle theme"]')
        browser.click('[data-testid="grid-cell-inspector"] button[aria-label="Close details"]')
        browser.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.3)
        assert browser.eval("getComputedStyle(document.querySelector('[data-testid=\"grid-phone-view\"]')).display !== 'none'") is True
        assert browser.overflow_px() <= 2, "Horizontal overflow detected at 390px phone width"
        shot("05-grid-phone-390")


def test_grid_excel_summary_excludes_error_cells_from_answered():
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
                "cells": {"col1": {"stated": False}, "col2": {"error": "couldn't parse"}},
            },
            {
                "artifact_id": "art3",
                "name": "doc3.pdf",
                "page_count": 1,
                "cells": {"col1": {"error": "timed out"}, "col2": {"stated": False}},
            },
        ],
    }
    summary = _calc_summary(build_grid_workbook(payload))
    for ref, want in (("C7", "1"), ("D7", "1"), ("C8", "1"), ("D8", "1"), ("C9", "2")):
        assert str(summary.get_calculated_value(ref)) == want


def test_legacy_stored_question_with_control_chars_loads_and_exports_valid_xlsx(client, stack):
    room = create_room(client, "ana", "Control Char Export Room")

    # New question with Excel-illegal control char is refused through Edge too.
    bad = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Bad Unit Grid",
            "questions": [{"title": "Size", "question": "Size?", "answer_type": "number", "unit": "$m\x07"}],
        },
        headers=as_user("ana"),
    )
    assert bad.status_code == 422 and "control characters" in str(bad.json()).lower()

    # Upload a file, build a valid grid, then simulate a legacy DB column containing control chars.
    up = _upload_file(client, room, "legacy.txt", b"Facility size is $125m.", mime="text/plain")
    up.raise_for_status()
    made = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Legacy Control Grid",
            "questions": [{"title": "Size", "question": "Facility size?", "answer_type": "number", "unit": "$m"}],
            "artifact_ids": [up.json()["artifact_id"]],
        },
        headers=as_user("ana"),
    )
    made.raise_for_status()
    grid_id = made.json()["grid_id"]
    col_id = client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).json()["columns"][0]["column_id"]
    row_id = client.get(f"/api/grids/{grid_id}/rows", headers=as_user("ana")).json()["rows"][0]["row_id"]
    client.post(
        f"/api/grids/{grid_id}/cells/{row_id}/{col_id}",
        json={"action": "correct", "stated": True, "value": "125"},
        headers=as_user("ana"),
    ).raise_for_status()

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(
            "update grid_column set title = %s, question = %s, unit = %s where column_id = %s",
            ("Size\x01", "Facility\x0b size?", "$m\x07", col_id),
        )

    assert client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).status_code == 200
    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ana"))
    assert exp.status_code == 200, exp.text
    wb_ox = load_workbook(io.BytesIO(exp.content), data_only=False)
    assert wb_ox["Answers"]["B2"].value == 125
    assert wb_ox["Answers"]["B2"].number_format == '"$"#,##0.0"m"'
    assert str(_calc_summary(exp.content).get_calculated_value("C7")) == "1"
