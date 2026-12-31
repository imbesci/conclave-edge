from __future__ import annotations

import datetime as dt
import io
import os
import re
import subprocess
from pathlib import Path

import psycopg
from openpyxl import load_workbook

from tests.grids.helpers import _upload_file
from tests.helpers import as_user, create_room, minimal_pdf


def test_review_grid_end_to_end_excel_export_formulas_and_citations(client, stack):
    core, s = stack["core"], stack["session"]
    for role, tools in (
        ("extractor", ["room_files.search", "room_files.read"]),
        ("grid_reader", ["grids.list", "grids.read"]),
    ):
        core.post(
            f"{s}/v1/agent-definitions", json={"role": role, "version": 1, "tools": tools}
        ).raise_for_status()

    room = create_room(client, "ana", "Falcon Credit Room", ["ben"])

    pdf1 = minimal_pdf(
        [
            'CREDIT AGREEMENT. Borrower: =HYPERLINK("http://evil.invalid","Meridian"). Governed by New York law.',
            "Maximum Leverage Ratio is 4.50x. Maturity Date is June 30, 2029. Mutual: Yes.",
        ]
    )
    pdf2 = minimal_pdf(
        [
            "CREDIT AGREEMENT. Borrower: +Northwind Corp. Governed by Delaware law.",
            "Maximum Leverage Ratio is 6.25x. Maturity Date is December 31, 2027. Mutual: No.",
        ]
    )
    a1 = _upload_file(client, room, "Meridian.pdf", pdf1, post_message="false").json()["artifact_id"]
    a2 = _upload_file(client, room, "Northwind.pdf", pdf2, post_message="false").json()["artifact_id"]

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
        json={
            "name": "Quick Credit Check",
            "description": "Core terms",
            "questions": questions,
            "space_id": room,
        },
        headers=as_user("ana"),
    )
    assert saved_set.status_code == 201, saved_set.text
    set_id = saved_set.json()["set_id"]

    created = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Falcon Loan Review",
            "questions": questions,
            "from_set_ids": [set_id],
            "artifact_ids": [a1, a2],
        },
        headers=as_user("ana"),
    )
    assert created.status_code == 201, created.text
    grid_id = created.json()["grid_id"]

    assert client.get(f"/api/grids/{grid_id}", headers=as_user("chloe")).status_code == 404
    assert client.post(f"/api/grids/{grid_id}/export", headers=as_user("chloe")).status_code == 404

    def _ans(rows: list[tuple[str, str, str, int]]) -> list[dict]:
        return [
            {
                "question": q,
                "stated": True,
                "value": v,
                "confidence": "high",
                "sources": [{"quote": qt, "page": pg}],
            }
            for q, v, qt, pg in rows
        ]

    claimed = core.post(f"{s}/v1/launches/claim", json={"limit": 10}).json()
    assert len(claimed) == 2
    for launch in claimed:
        answers = _ans(
            [
                (
                    "q1",
                    '=HYPERLINK("http://evil.invalid","Meridian")',
                    'Borrower: =HYPERLINK("http://evil.invalid","Meridian")',
                    1,
                ),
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
        core.post(
            f"{s}/v1/tasks/{launch['task_id']}/result", json={"result": {"answers": answers}}
        ).raise_for_status()

    g = client.get(f"/api/grids/{grid_id}", headers=as_user("ben")).json()
    assert g["progress"]["files_done"] == 2 and g["progress"]["flagged"] == 1
    rows_res = client.get(f"/api/grids/{grid_id}/rows", headers=as_user("ben")).json()
    assert len(rows_res["rows"]) == 2
    lev_col = next(c["column_id"] for c in g["columns"] if c["title"] == "Leverage")
    nw_row = next(r["row_id"] for r in rows_res["rows"] if r["name"] == "Northwind.pdf")
    cell_det = client.get(f"/api/grids/{grid_id}/cells/{nw_row}/{lev_col}", headers=as_user("ben")).json()
    assert cell_det["flag"] == "rule" and "Above 5x" in cell_det["flag_reason"]

    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ben"))
    assert exp.status_code == 200, exp.text
    assert "spreadsheetml" in exp.headers["content-type"]
    saved_art_id = exp.headers.get("x-conclave-artifact-id")
    assert saved_art_id and saved_art_id.startswith("art_")

    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_user("ben")).status_code == 200
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_user("chloe")).status_code == 404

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
    assert ws_ans["B2"].data_type == "s" and str(ws_ans["B2"].value).startswith("'")
    assert ws_ans["B3"].data_type == "s" and str(ws_ans["B3"].value).startswith("'")
    assert ws_ans["C2"].value == 4.5 and ws_ans["C2"].number_format == '0.00"x"'
    assert ws_ans["C3"].value == 6.25
    assert ws_ans["D2"].value.date() == dt.date(2029, 6, 30)
    assert ws_ans["C2"].hyperlink is not None and re.match(r"^#Sources!A\d+$", ws_ans["C2"].hyperlink.target)
    assert ws_ans["F2"].value == '=COUNTIF(Flags!B2:E2,"<>")'

    ws_flags = wb["Flags"]
    assert ws_flags["C2"].value is None
    assert ws_flags["C3"].value and "Above 5x" in str(ws_flags["C3"].value)
    assert wb["Sources"].max_row >= 9

    t_id = core.post(
        f"{s}/v1/tasks", json={"space_id": room, "requested_by": "ana", "agent_role": "grid_reader"}
    ).json()["task_id"]
    read_res = core.post(f"{s}/v1/tasks/{t_id}/grids/read", json={"grid_id": grid_id}).json()
    cite_params = {"server": "grids", "object_ref": read_res["id"], "task_id": t_id}
    cite = client.get("/api/citations", params=cite_params, headers=as_user("ben"))
    assert cite.status_code == 200, cite.text
    assert "4.5x" in cite.json()["evidence"]["text"]
    assert client.get("/api/citations", params=cite_params, headers=as_user("chloe")).status_code == 404

    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")
    ).raise_for_status()
    assert client.get(f"/api/grids/{grid_id}", headers=as_user("chloe")).status_code == 404
    grid_after_join = client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).json()
    expected_late = (
        "Someone joined this room after this grid was created, so the Excel file can't be saved in the room."
    )
    assert (
        grid_after_join["can_save_export"] is False and grid_after_join["export_save_reason"] == expected_late
    )
    exp_after_join = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ana"))
    assert exp_after_join.status_code == 200
    assert exp_after_join.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in exp_after_join.headers
    assert exp_after_join.headers.get("x-conclave-save-reason") == expected_late
    assert exp_after_join.content[:2] == b"PK"

    client.post(
        "/api/personal/sessions", json={"name": "Keep Active Grid"}, headers=as_user("ana")
    ).raise_for_status()
    arch_room = client.post(
        "/api/personal/sessions", json={"name": "Archived Grid Space"}, headers=as_user("ana")
    ).json()["space_id"]
    arch_art = _upload_file(client, arch_room, "Archived.pdf", pdf1, post_message="false").json()[
        "artifact_id"
    ]
    arch_grid = client.post(
        f"/api/spaces/{arch_room}/grids",
        json={"title": "Archived Loan Review", "questions": questions[:1], "artifact_ids": [arch_art]},
        headers=as_user("ana"),
    ).json()["grid_id"]
    client.patch(
        f"/api/spaces/{arch_room}", json={"archived": True}, headers=as_user("ana")
    ).raise_for_status()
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

    assert client.delete(f"/api/question-sets/{set_id}", headers=as_user("ana")).status_code == 200
    assert client.delete(f"/api/grids/{grid_id}", headers=as_user("ben")).status_code == 403
    assert client.delete(f"/api/grids/{grid_id}", headers=as_user("ana")).status_code == 200


def test_grid_excel_and_scenario_workbook_strip_illegal_xml_control_chars():
    """Grid Excel export and scenario workbook renderer must strip XML control chars from unit / number_format."""
    from edge_api.office.grid_excel.workbook import build_grid_workbook
    from edge_api.office.scenario_workbook import render

    payload = {
        "title": "Credit Grid",
        "space_name": "Desk",
        "columns": [
            {
                "column_id": "c1",
                "title": "Debt",
                "question": "Total debt?",
                "answer_type": "number",
                "unit": "$M\x07",
            }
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
    src = (
        Path(__file__).resolve().parents[2]
        / "web"
        / "src"
        / "components"
        / "viewers"
        / "chart"
        / "InlineChart.tsx"
    )
    text = src.read_text(encoding="utf-8")
    fn_body = text[text.index("const exportCsv = () => {") : text.index("const { downloadSvg,")]
    assert any(marker in fn_body for marker in ("^[=+\\-@]", "^[=+@", 'startsWith("=")', "quote", "formula"))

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
