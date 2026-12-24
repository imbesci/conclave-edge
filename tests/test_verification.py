"""Edge API tests for verified answers, settings, send gates, Excel formula checks, desk sign-off, reports, and model quality."""

from __future__ import annotations

import base64
import io
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import httpx
import openpyxl
import pytest
from edge_api.workbook_check import analyze_workbook


def _h(user: str) -> dict[str, str]:
    return {"X-Conclave-User": user}


def _xlsx_bytes(wb: openpyxl.Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _inject_cached_values(data: bytes, sheet_xml_path: str, cached: dict[str, str]) -> bytes:
    """Write cached ``<v>`` values onto formula cells in an openpyxl-generated workbook."""
    out = io.BytesIO()
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ET.register_namespace("", ns)
    with zipfile.ZipFile(io.BytesIO(data), "r") as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            raw = zin.read(item.filename)
            if item.filename == sheet_xml_path:
                root = ET.fromstring(raw)
                for cell in root.iter(f"{{{ns}}}c"):
                    ref = cell.attrib.get("r", "")
                    if ref in cached:
                        val_str = cached[ref]
                        if val_str.startswith("#"):
                            cell.attrib["t"] = "e"
                        v_el = cell.find(f"{{{ns}}}v")
                        if v_el is None:
                            v_el = ET.SubElement(cell, f"{{{ns}}}v")
                        v_el.text = val_str
                raw = ET.tostring(root, encoding="utf-8", xml_declaration=True)
            zout.writestr(item, raw)
    return out.getvalue()


# ---------------------------------------------------------------- Excel formula checks (unit)


def test_workbook_check_detects_all_nine_issue_kinds_with_low_false_alarms():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"

    # Header years (2024..2027) should NOT trigger false alarms on SUM or typed-over checks.
    ws["A1"] = "Metric"
    for idx, yr in enumerate((2024, 2025, 2026, 2027), start=2):
        ws.cell(1, idx, yr)

    # Clean roll-forward in row 2 (seed in B2, formulas in C2:E2 -> NO typed-over false alarm on B2)
    ws["A2"] = "Opening Debt"
    ws["B2"] = 100
    ws["C2"] = "=B2*1.05"
    ws["D2"] = "=C2*1.05"
    ws["E2"] = "=D2*1.05"

    # Column C10:C18: formulas with a typed-over number in C14 and a pattern break in C16
    for r in range(10, 19):
        ws.cell(r, 2, r * 10)  # B10:B18 base numbers
        ws.cell(r, 3, f"=B{r}*2")
    ws["C14"] = 280  # typed-over number inside formulas!
    ws["C16"] = "=B16*3+5"  # breaks the *2 pattern!
    ws["C19"] = "=SUM(C10:C18)"  # intentional total at bottom: NOT a pattern break!

    # Incomplete total: D10:D15 are numbers, D16 sums only D10:D14 (misses D15)
    for r in range(10, 16):
        ws.cell(r, 4, r)
    ws["D16"] = "=SUM(D10:D14)"

    # Error values, text ref, empty ref, external link, circular ref, stale cached value
    ws["F2"] = "=1/0"  # cached #DIV/0! injected below
    ws["F3"] = "TBD"
    ws["F4"] = "=F3*10"  # text cell in arithmetic
    ws["F5"] = "=F9+10"  # F9 is empty!
    ws["F6"] = '=IF(ISBLANK(F9), 0, F9)'  # safe IF(ISBLANK) -> must NOT flag empty_or_text_ref!
    ws["F7"] = "=[OtherModel.xlsx]Summary!B4"  # external workbook link

    # Circular reference G2 <-> G3
    ws["G2"] = "=G3+1"
    ws["G3"] = "=G2+1"

    # Hidden row feeding SUM, vs SUBTOTAL(109) ignoring hidden row
    ws["H1"] = 10
    ws["H2"] = 25
    ws["H3"] = 15
    ws.row_dimensions[2].hidden = True
    ws["H4"] = "=SUM(H1:H3)"  # includes hidden row 2!
    ws["H5"] = "=SUBTOTAL(109,H1:H3)"  # ignores hidden row 2 -> must NOT flag hidden_in_total!

    # Stale cached value: I1=10, I2=20, I3=SUM(I1:I2) with stale cached 999
    ws["I1"] = 10
    ws["I2"] = 20
    ws["I3"] = "=SUM(I1:I2)"
    ws["I4"] = "=SUM(I1:I2)"  # accurate cached 30 -> must NOT flag!

    # Hidden sheet feeding a total
    hidden_ws = wb.create_sheet("HiddenInputs")
    hidden_ws.sheet_state = "hidden"
    hidden_ws["A1"] = 50
    ws["J1"] = "=SUM(HiddenInputs!A1:A1)"

    raw = _xlsx_bytes(wb)
    raw = _inject_cached_values(
        raw,
        "xl/worksheets/sheet1.xml",
        {"F2": "#DIV/0!", "I3": "999", "I4": "30"},
    )
    report = analyze_workbook(raw)
    by_kind = {}
    for f in report.findings:
        by_kind.setdefault(f["kind"], []).append(f)

    assert any(f["cell"] == "F2" and f["severity"] == "high" for f in by_kind.get("error_value", []))
    assert any(f["cell"] == "C14" and "C10" in f["message"] and "C18" in f["message"] for f in by_kind.get("typed_over", []))
    assert not any(f["cell"] == "B2" for f in by_kind.get("typed_over", [])), "roll-forward seed must not false-alarm"
    assert any(f["cell"] == "C16" for f in by_kind.get("pattern_break", []))
    assert not any(f["cell"] == "C19" for f in by_kind.get("pattern_break", [])), "bottom SUM must not false-alarm"
    assert any(f["cell"] == "D16" and "D15" in f["message"] for f in by_kind.get("incomplete_total", []))
    assert any(f["cell"] == "F4" and f["severity"] == "medium" for f in by_kind.get("empty_or_text_ref", []))
    assert any(f["cell"] == "F5" and f["severity"] == "low" for f in by_kind.get("empty_or_text_ref", []))
    assert not any(f["cell"] == "F6" for f in by_kind.get("empty_or_text_ref", [])), "IF(ISBLANK) must not false-alarm"
    assert any(f["cell"] == "F7" for f in by_kind.get("external_link", []))
    assert any(f["cell"] in ("G2", "G3") for f in by_kind.get("circular_reference", []))
    assert any(f["cell"] == "H4" and "hidden row" in f["message"] for f in by_kind.get("hidden_in_total", []))
    assert not any(f["cell"] == "H5" for f in by_kind.get("hidden_in_total", [])), "SUBTOTAL(109) skips hidden rows"
    assert any(f["cell"] == "J1" and "HiddenInputs" in f["message"] for f in by_kind.get("hidden_in_total", []))
    assert any(f["cell"] == "I3" and "999" in f["message"] and "30" in f["message"] for f in by_kind.get("stale_cached_value", []))
    assert not any(f["cell"] == "I4" for f in by_kind.get("stale_cached_value", []))
    assert report.sheets == 2 and report.formulas >= 18 and not report.truncated


def test_workbook_check_flags_hidden_sheet_references_outside_aggregates():
    """Formulas on visible sheets referencing hidden/veryHidden sheets via direct addition, SUMPRODUCT, or SUMIF are flagged."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws["A1"] = 100
    ws["B1"] = "=Secret!A1 + A1"
    ws["B2"] = "=SUMPRODUCT(Secret!A1:A2)"
    ws["B3"] = '=SUMIF(Secret!A1:A2, ">0")'
    secret = wb.create_sheet("Secret")
    secret.sheet_state = "veryHidden"
    secret["A1"] = 500
    secret["A2"] = 600
    secret["B1"] = "=A1*2"  # hidden sheet referencing itself should not false-alarm

    report = analyze_workbook(_xlsx_bytes(wb))
    flagged = {(f["kind"], f["sheet"], f["cell"]) for f in report.findings}
    assert ("hidden_in_total", "Summary", "B1") in flagged
    assert ("hidden_in_total", "Summary", "B2") in flagged
    assert ("hidden_in_total", "Summary", "B3") in flagged
    assert ("hidden_in_total", "Secret", "B1") not in flagged


def test_clean_workbook_has_zero_findings():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws["A1"], ws["B1"], ws["C1"], ws["D1"] = "Line", 2024, 2025, 2026
    ws["A2"], ws["B2"], ws["C2"], ws["D2"] = "Revenue", 100, 110, 121
    ws["A3"], ws["B3"], ws["C3"], ws["D3"] = "Costs", 60, 65, 70
    ws["A4"], ws["B4"], ws["C4"], ws["D4"] = "EBITDA", "=B2-B3", "=C2-C3", "=D2-D3"
    ws["A5"], ws["B5"], ws["C5"], ws["D5"] = "Margin", "=B4/B2", "=C4/C2", "=D4/D2"
    raw = _inject_cached_values(_xlsx_bytes(wb), "xl/worksheets/sheet1.xml", {"B4": "40", "C4": "45", "D4": "51"})
    report = analyze_workbook(raw)
    assert report.findings == []
    assert report.formulas == 6


def test_workbook_check_rejects_zip_bomb_and_xxe():
    # Spoofed/oversized decompression bomb (>30 MB uncompressed)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", b"A" * (31 * 1024 * 1024))
    with pytest.raises(ValueError, match="safety limit"):
        analyze_workbook(buf.getvalue())

    # XXE / DOCTYPE declaration inside OOXML XML member
    xxe_buf = io.BytesIO()
    with zipfile.ZipFile(xxe_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><workbook/>')
    with pytest.raises(ValueError, match="DTD/entity"):
        analyze_workbook(xxe_buf.getvalue())


# ---------------------------------------------------------------- Edge API integration tests


def _run_core_jobs(*names: str) -> None:
    from session_svc.app import db
    from session_svc.jobs import run_job

    for name in names:
        run_job(db, name)


def _free_label(stack) -> int:
    return (
        stack["core"]
        .post(f"{stack['policy']}/v1/labels:intern", json={"all_of": [], "any_of": []})
        .json()["label_id"]
    )


def _ensure_checker(stack) -> None:
    stack["core"].post(
        f"{stack['session']}/v1/agent-definitions",
        json={"role": "checker", "version": 2, "tools": ["store1.*", "docs.*", "room_files.*", "crm.*"]},
    ).raise_for_status()


def test_edge_verification_answers_settings_signoff_reports_and_quality(client, stack):
    core = stack["core"]
    session = stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)
    _run_core_jobs("verify-new-answers", "launch-outcomes")  # initialize consumer cursor before delivering

    # Create a private room owned by ana with ben as member (chloe is outsider)
    sp = client.post("/api/spaces", headers=_h("ana"), json={"name": "Credit Verify Room", "members": ["ben"]})
    assert sp.status_code == 201
    space_id = sp.json()["space_id"]

    # Room setting: owner can change, regular member gets 403, outsider gets 404
    assert client.get(f"/api/spaces/{space_id}/verification-setting", headers=_h("chloe")).status_code == 404
    assert client.put(f"/api/spaces/{space_id}/verification-setting", headers=_h("ben"), json={"mode": "on"}).status_code == 403
    r_set = client.put(f"/api/spaces/{space_id}/verification-setting", headers=_h("ana"), json={"mode": "on"})
    assert r_set.status_code == 200 and r_set.json()["effective"] == "on"

    # Per-run check_answer flag flows through edge -> agents -> core task
    run_res = client.post(
        f"/api/spaces/{space_id}/runs",
        headers=_h("ana"),
        json={"prompt": "Check Northwind leverage", "check_answer": True},
    )
    assert run_res.status_code == 201
    task_id = run_res.json()["task_id"]
    assert stack["agents_seen"]["runs"][-1].get("check_answer") is True

    # Record a source read and deliver an answer with 1 supported claim + 1 unsupported claim
    core.post(
        f"{session}/v1/tasks/{task_id}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "label_id": free_label,
                    "object_ref": "doc-nw#0",
                    "evidence": {
                        "kind": "passage",
                        "doc_id": "doc-nw",
                        "chunk_id": "doc-nw#0",
                        "title": "Northwind Q4",
                        "text": "Northwind net leverage stood at 4.1x at Q4 close.",
                    },
                }
            ],
        },
    ).raise_for_status()
    delivered = core.post(
        f"{session}/v1/tasks/{task_id}/deliver",
        json={"body": {"text": "Net leverage is 4.1x."}},
    ).json()
    mid = delivered["message_id"]

    # Run core verification jobs and wait briefly for the check to finish
    for _ in range(30):
        _run_core_jobs("verify-new-answers", "verify-run")
        batch = client.get(f"/api/spaces/{space_id}/verification", headers=_h("ben"), params={"message_ids": mid})
        assert batch.status_code == 200
        if batch.json()["messages"][mid]["status"] == "done":
            break
        time.sleep(0.1)
    assert batch.json()["messages"][mid]["status"] == "done"
    assert batch.json()["messages"][mid]["passed"] == 1

    single = client.get(f"/api/messages/{mid}/verification", headers=_h("ben"))
    assert single.status_code == 200 and len(single.json()["claims"]) == 1
    assert client.get(f"/api/messages/{mid}/verification", headers=_h("chloe")).status_code == 404

    # Manual re-check endpoint
    recheck = client.post(f"/api/messages/{mid}/verification", headers=_h("ben"))
    assert recheck.status_code == 202

    # Desk-approve an answer & withdraw it
    d_ok = client.post(
        "/api/desk-approvals",
        headers=_h("ben"),
        json={"subject_kind": "message", "subject_id": mid, "note": "Verified against Q4 report"},
    )
    assert d_ok.status_code == 201 and len(d_ok.json()["approvals"]) == 1
    did = d_ok.json()["approvals"][0]["desk_approval_id"]
    listed = client.get("/api/desk-approvals", headers=_h("ana"), params={"subject_kind": "message", "subject_id": mid})
    assert listed.status_code == 200 and listed.json()["approvals"][0]["note"] == "Verified against Q4 report"
    assert client.post(f"/api/desk-approvals/{did}/withdraw", headers=_h("ana")).status_code == 403
    assert client.post(f"/api/desk-approvals/{did}/withdraw", headers=_h("ben")).status_code == 200

    # Report a bad citation
    rpt = client.post(
        "/api/citation-reports",
        headers=_h("ben"),
        json={"message_id": mid, "claim_n": 1, "reason": "Quoted gross leverage instead of net"},
    )
    assert rpt.status_code == 201 and len(rpt.json()["reports"]) == 1
    assert client.post(
        "/api/citation-reports",
        headers=_h("chloe"),
        json={"message_id": mid, "claim_n": 1, "reason": "Unauthorized"},
    ).status_code == 404

    # Platform admin can view model quality; regular user and compliance admin cannot
    assert client.get("/api/model-quality", headers=_h("frank"), params={"days": 30}).status_code == 200
    assert client.get("/api/model-quality", headers=_h("ana"), params={"days": 30}).status_code == 403
    assert client.get("/api/model-quality", headers=_h("elena"), params={"days": 30}).status_code == 403
    assert client.get("/api/model-quality", headers=_h("frank"), params={"days": 14}).status_code == 400


def test_edge_send_gate_and_workbook_check_end_to_end(client, stack):
    from session_svc.approval_engine import _args_digest

    core = stack["core"]
    session = stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)

    # Create a room with verification required before sending
    sp = client.post("/api/spaces", headers=_h("ana"), json={"name": "Send Gate Room", "members": ["ben"]})
    space_id = sp.json()["space_id"]
    client.put(f"/api/spaces/{space_id}/verification-setting", headers=_h("ana"), json={"mode": "required"}).raise_for_status()

    # Upload an Excel file with a typed-over cell and run the edge workbook check
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "P&L"
    for r in range(10, 19):
        ws.cell(r, 2, r * 10)
        ws.cell(r, 3, f"=B{r}*2")
    ws["C14"] = 999
    up = client.post(
        f"/api/spaces/{space_id}/files",
        headers=_h("ana"),
        files={"file": ("model.xlsx", _xlsx_bytes(wb), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert up.status_code == 201
    art_id = up.json()["artifact_id"]

    # Before running: status none
    assert client.get(f"/api/artifacts/{art_id}/workbook-check", headers=_h("ben")).json()["status"] == "none"
    # Outsider gets 404
    assert client.post(f"/api/artifacts/{art_id}/workbook-check", headers=_h("chloe")).status_code == 404
    # Member runs check -> findings persisted in core
    ran = client.post(f"/api/artifacts/{art_id}/workbook-check", headers=_h("ben"))
    assert ran.status_code == 201
    body = ran.json()
    assert body["status"] == "done" and body["formulas"] == 8
    assert any(f["kind"] == "typed_over" and f["cell"] == "C14" for f in body["findings"])
    # Author cannot desk-approve own uploaded file, peer ben can
    assert client.post(
        "/api/desk-approvals",
        headers=_h("ana"),
        json={"subject_kind": "artifact", "subject_id": art_id},
    ).status_code == 403
    assert client.post(
        "/api/desk-approvals",
        headers=_h("ben"),
        json={"subject_kind": "artifact", "subject_id": art_id, "note": "Reviewed"},
    ).status_code == 201

    # Non-xlsx file returns 400 from workbook check
    up_txt = client.post(
        f"/api/spaces/{space_id}/files",
        headers=_h("ana"),
        files={"file": ("notes.txt", b"Just text", "text/plain")},
    )
    assert up_txt.status_code == 201
    assert client.post(f"/api/artifacts/{up_txt.json()['artifact_id']}/workbook-check", headers=_h("ana")).status_code == 400

    # Outgoing email approval gated until checked (and failing claim accepted with reason)
    t_res = core.post(
        f"{session}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()
    tid = t_res["task_id"]
    core.post(
        f"{session}/v1/tasks/{tid}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "label_id": free_label,
                    "object_ref": "doc-sg#0",
                    "evidence": {
                        "kind": "passage",
                        "doc_id": "doc-sg",
                        "chunk_id": "doc-sg#0",
                        "title": "Brief",
                        "text": "Northwind leverage is 4.1x.",
                    },
                }
            ],
        },
    ).raise_for_status()
    email_args = {"to": ["client@example.com"], "subject": "Update", "body": "Northwind leverage is 4.1x. Cash is $9 million."}
    apr = core.post(
        f"{session}/v1/approvals",
        json={
            "task_id": tid,
            "tool": "actions.email_send",
            "args_digest": _args_digest(email_args),
            "summary": {"action": "Send email", **email_args},
        },
    ).json()
    apr_id = apr["approval_id"]

    # Blocked before check completes
    blocked = client.post(f"/api/approvals/{apr_id}", headers=_h("ana"), json={"allow": True})
    assert blocked.status_code == 409 and blocked.json()["detail"]["error"] == "check_required"

    # Run first pass + complete checker agent with claim 2 unsupported
    _run_core_jobs("verify-run")
    claims_launch = core.post(f"{session}/v1/launches/claim", json={"limit": 20}).json()
    assert len(claims_launch) >= 1
    chk_task = claims_launch[-1]["task_id"]
    core.post(
        f"{session}/v1/tasks/{chk_task}/result",
        json={"result": {"claims": [{"n": 2, "verdict": "not_supported", "reason": "No cash figure found."}]}},
    ).raise_for_status()

    # Approver sees failing claim via edge send-check endpoint; outsider gets 404
    assert client.get(f"/api/send-checks/approval/{apr_id}", headers=_h("chloe")).status_code == 404
    gate = client.get(f"/api/send-checks/approval/{apr_id}", headers=_h("ana")).json()
    assert gate["required"] is True and gate["state"] == "needs_look" and gate["check"]["passed"] == 1

    # Accept failing claim with written reason -> gate turns passed -> approval succeeds
    acc = client.post(
        f"/api/send-checks/approval/{apr_id}/accept",
        headers=_h("ana"),
        json={"n": 2, "reason": "Confirmed with treasury"},
    )
    assert acc.status_code == 200 and acc.json()["state"] == "passed"
    approved = client.post(f"/api/approvals/{apr_id}", headers=_h("ana"), json={"allow": True})
    assert approved.status_code == 200 and approved.json()["status"] == "approved"


def test_edge_send_checks_block_non_member_compliance_admin(client, stack):
    """Non-member compliance_admin (Elena) has no automatic view into Ana's personal send-check claims or sources."""
    from session_svc.approval_engine import _args_digest
    from session_svc.config_common import canonical_tool_args

    core, session = stack["core"], stack["session"]
    tag = uuid.uuid4().hex[:6]
    ps = core.post(
        f"{session}/v1/spaces",
        json={"kind": "personal", "name": f"Ana Personal {tag}", "created_by": "ana"},
    ).json()["space_id"]
    tid = core.post(
        f"{session}/v1/tasks",
        json={"space_id": ps, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    secret_claim = f"EDGE_PERSONAL_EMAIL_CLAIM_{tag}"
    secret_quote = f"EDGE_PERSONAL_SOURCE_QUOTE_{tag}"
    email_args = {"to": ["ben"], "subject": "Private", "body": secret_claim}
    digest = _args_digest(canonical_tool_args("actions.email_send", email_args))

    import psycopg

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        apr_id = f"apr_e_{tag}"
        chk_id = f"chk_e_{tag}"
        conn.execute(
            """insert into approval
                 (approval_id, task_id, approver, tool, args_digest, summary, status, stages, current_stage)
               values (%s, %s, 'ana', 'actions.email_send', %s, %s, 'pending', %s, 0)""",
            (apr_id, tid, digest, json.dumps({"args": email_args}), json.dumps([{"stage": 1, "role": "requester", "status": "pending"}])),
        )
        conn.execute(
            """insert into content_check
                 (check_id, subject_kind, subject_id, space_id, epoch, label_ids, content_sha256, required, status, claims_total, claims_passed, current)
               values (%s, 'approval', %s, %s, 1, '{}', %s, true, 'done', 1, 0, true)""",
            (chk_id, apr_id, ps, digest),
        )
        conn.execute(
            """insert into content_claim
                 (check_id, n, start_at, end_at, kind, text, context, verdict, method, evidence, calculations, note)
               values (%s, 1, 0, 10, 'figure', %s, '', 'unsupported', 'rule', %s, '[]', 'note')""",
            (chk_id, secret_claim, json.dumps([{"server": "room_files", "object_ref": "doc1", "quote": secret_quote}])),
        )

    # Elena (compliance_admin, not in Ana's personal space and not deciding this stage) gets 404.
    r_elena = client.get(f"/api/send-checks/approval/{apr_id}", headers=_h("elena"))
    assert r_elena.status_code == 404 and secret_claim not in r_elena.text and secret_quote not in r_elena.text

    # Ana (requester) can still inspect her own send-check.
    r_ana = client.get(f"/api/send-checks/approval/{apr_id}", headers=_h("ana"))
    assert r_ana.status_code == 200 and secret_claim in r_ana.text


# ---------------------------------------------------------------- Headless Chrome UI test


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


class _CDP:
    """Single persistent CDP session so device emulation (390px mobile) stays active across commands."""

    def __init__(self, ws_url: str) -> None:
        import websockets.sync.client as ws_sync

        self._cm = ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=32 * 1024 * 1024)
        self._conn = self._cm.__enter__()
        self._id = 0

    def close(self) -> None:
        self._cm.__exit__(None, None, None)

    def call(self, method: str, params: dict | None = None) -> dict:
        self._id += 1
        req_id = self._id
        self._conn.send(json.dumps({"id": req_id, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self._conn.recv(timeout=15))
            if msg.get("id") == req_id:
                return msg.get("result") or {}

    def eval(self, expr: str):
        res = self.call(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": True},
        )
        return res.get("result", {}).get("value")

    def shot(self, out_dir: Path | None, name: str) -> None:
        if out_dir is None:
            return
        out_dir.mkdir(parents=True, exist_ok=True)
        res = self.call("Page.captureScreenshot", {"format": "png"})
        raw = res.get("data")
        if raw:
            (out_dir / name).write_bytes(base64.b64decode(raw))

    def resize(self, width: int, height: int, *, mobile: bool = False) -> None:
        self.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": width, "height": height, "deviceScaleFactor": 2, "mobile": mobile},
        )


def test_chrome_verification_ui_light_dark_and_mobile(client, stack):
    """Drives the built web app in headless Chrome across answer verification, in-text claim marks,
    pre-send approval gating, Excel formula checks, and the Model quality admin tab (light, dark, 390px)."""
    from edge_api.app import app as edge_app
    from session_svc.approval_engine import _args_digest

    from tests.conftest import Served

    chrome = _find_chrome()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core = stack["core"]
    session = stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)
    _run_core_jobs("verify-new-answers", "launch-outcomes")

    # 1. Seed a room with required verification, a mixed verified answer, a gated email approval, and a flawed .xlsx
    sp = client.post(
        "/api/spaces",
        headers=_h("ana"),
        json={"name": "Northwind Credit Desk", "members": ["ben", "frank"]},
    )
    assert sp.status_code == 201
    space_id = sp.json()["space_id"]
    client.put(
        f"/api/spaces/{space_id}/verification-setting",
        headers=_h("ana"),
        json={"mode": "required"},
    ).raise_for_status()

    # Upload an Excel file with typed-over cell + incomplete total
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "P&L"
    for r in range(10, 19):
        ws.cell(r, 2, r * 10)
        ws.cell(r, 3, f"=B{r}*2")
    ws["C14"] = 280
    ws["C19"] = "=SUM(C10:C17)"
    up = client.post(
        f"/api/spaces/{space_id}/files",
        headers=_h("ben"),
        files={
            "file": (
                "Northwind_Model.xlsx",
                _xlsx_bytes(wb),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 201

    # Seed 6 answers from 3 users with model usage so Model quality renders populated rows too
    model_usage = {
        "total_tokens": 1850,
        "latency_ms": 2400,
        "models": {"anthropic/claude-sonnet-4.5": {"total_tokens": 1850}},
    }
    first_mid = None
    for idx, who in enumerate(("ana", "ben", "frank", "ana", "ben", "frank")):
        t_id = core.post(
            f"{session}/v1/tasks",
            json={"space_id": space_id, "requested_by": who, "agent_role": "lead"},
        ).json()["task_id"]
        core.post(
            f"{session}/v1/tasks/{t_id}/reads",
            json={
                "server": "docs",
                "items": [
                    {
                        "label_id": free_label,
                        "object_ref": "doc-nw-ui#0",
                        "evidence": {
                            "kind": "passage",
                            "doc_id": "doc-nw-ui",
                            "chunk_id": "doc-nw-ui#0",
                            "title": "Northwind Q4 Credit Review",
                            "text": "Northwind net leverage is 4.1x against a 3.5x target. Covenant headroom is 18%.",
                        },
                    }
                ],
            },
        ).raise_for_status()
        body_text = (
            "Net leverage is 4.1x. Cash on hand was $9 million."
            if idx == 5
            else "Net leverage is 4.1x. Covenant headroom is 18%."
        )
        m = core.post(
            f"{session}/v1/tasks/{t_id}/deliver",
            json={"body": {"text": body_text}, "usage": model_usage},
        ).json()
        if idx == 5:
            first_mid = m["message_id"]

    for _ in range(30):
        _run_core_jobs("verify-new-answers", "verify-run")
        st = client.get(f"/api/messages/{first_mid}/verification", headers=_h("ana")).json()
        if st["status"] in ("checking", "done"):
            break
        time.sleep(0.1)

    # Settle the checker run for the mixed answer (claim 2 unsupported)
    for c in core.post(f"{session}/v1/launches/claim", json={"limit": 20}).json():
        core.post(
            f"{session}/v1/tasks/{c['task_id']}/result",
            json={
                "result": {
                    "claims": [
                        {"n": 2, "verdict": "not_supported", "reason": "No source mentions cash on hand."}
                    ]
                }
            },
        ).raise_for_status()
    _run_core_jobs("launch-outcomes")

    # Add a pending outgoing email approval in the same room so we see the blocked send-gate card
    t_em = core.post(
        f"{session}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{session}/v1/tasks/{t_em}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "label_id": free_label,
                    "object_ref": "doc-nw-ui#0",
                    "evidence": {
                        "kind": "passage",
                        "doc_id": "doc-nw-ui",
                        "chunk_id": "doc-nw-ui#0",
                        "title": "Northwind Q4 Credit Review",
                        "text": "Northwind net leverage is 4.1x.",
                    },
                }
            ],
        },
    ).raise_for_status()
    email_args = {
        "to": ["desk@example.com"],
        "subject": "Northwind update",
        "body": "Net leverage is 4.1x. Cash is $9 million.",
    }
    apr = core.post(
        f"{session}/v1/approvals",
        json={
            "task_id": t_em,
            "tool": "actions.email_send",
            "args_digest": _args_digest(email_args),
            "summary": {"action": "Send email", **email_args},
        },
    ).json()
    _run_core_jobs("verify-run")
    for c in core.post(f"{session}/v1/launches/claim", json={"limit": 20}).json():
        core.post(
            f"{session}/v1/tasks/{c['task_id']}/result",
            json={
                "result": {
                    "claims": [
                        {"n": 2, "verdict": "not_supported", "reason": "Cash figure is not in the credit review."}
                    ]
                }
            },
        ).raise_for_status()
    _run_core_jobs("launch-outcomes")
    assert client.get(f"/api/send-checks/approval/{apr['approval_id']}", headers=_h("ana")).json()["state"] == "needs_look"

    shot_env = os.environ.get("CONCLAVE_VERIF_SHOTS")
    shot_dir = Path(shot_env) if shot_env else None

    edge_srv = Served(edge_app, "edge-verif-chrome")
    with socket.socket() as s_port:
        s_port.bind(("127.0.0.1", 0))
        cdp_port = s_port.getsockname()[1]
    user_dir = tempfile.mkdtemp(prefix="conclave-verif-chrome-")
    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--window-size=1280,840",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            f"{edge_srv.url}/spaces/{space_id}",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(50):
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1).json()
                page = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page:
                    ws_url = page["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"
        cdp = _CDP(ws_url)
        try:
            # Sign in as ana in dev mode
            for _ in range(40):
                if cdp.eval("Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'ana')"):
                    break
                time.sleep(0.15)
            cdp.eval("Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'ana')?.click()")

            # Navigate directly to our verification room once signed in
            for _ in range(40):
                if cdp.eval("Boolean(document.querySelector('nav.nav'))"):
                    break
                time.sleep(0.15)
            cdp.eval(
                "Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Northwind Credit Desk'))?.click()"
            )

            # Wait for verification strip, in-text mark, room setting, and blocked send-check card
            for _ in range(50):
                ready = cdp.eval(
                    """Boolean(
                      document.querySelector('mark.verif-claim-mark') &&
                      document.querySelector('[data-testid="conclave-room-verification-setting"]') &&
                      document.querySelector('[data-testid="conclave-send-check-approval"]')
                    )"""
                )
                if ready:
                    break
                time.sleep(0.15)
            assert cdp.eval("Boolean(document.querySelector('mark.verif-claim-mark'))"), "unsupported claim should be marked in answer text"
            assert cdp.eval(
                "document.body.innerText.includes('1 of 2 verified, 1 needs a look')"
            ), "score label should appear"
            assert cdp.eval(
                "Boolean(document.querySelector('[data-testid=\"conclave-approval-card\"] button[disabled]'))"
            ), "Approve button must be disabled while send-check fails"

            # Click the in-text marked claim to open the verification panel
            cdp.eval("document.querySelector('mark.verif-claim-mark')?.click()")
            for _ in range(30):
                if cdp.eval("Boolean(document.querySelector('.verif-panel .verif-claim-row'))"):
                    break
                time.sleep(0.1)
            assert cdp.eval("Boolean(document.querySelector('.verif-panel .evidence-link'))")
            cdp.shot(shot_dir, "01-space-light.png")

            # Scroll to the blocked outgoing email approval card and capture it
            cdp.eval("document.querySelector('[data-testid=\"conclave-approval-card\"]')?.scrollIntoView({ block: 'center' })")
            time.sleep(0.2)
            cdp.shot(shot_dir, "01b-send-gate-light.png")

            # Open the Excel file and inspect the Formula check tab
            cdp.eval(
                "Array.from(document.querySelectorAll('.aside-file-main')).find(b => b.textContent.includes('Northwind_Model.xlsx'))?.click()"
            )
            for _ in range(40):
                if cdp.eval(
                    "Array.from(document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')).some(b => b.textContent.trim() === 'Formula check')"
                ):
                    break
                time.sleep(0.15)
            cdp.eval(
                "Array.from(document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')).find(b => b.textContent.trim() === 'Formula check')?.click()"
            )
            for _ in range(40):
                if cdp.eval("Boolean(document.querySelector('[data-testid=\"conclave-workbook-check\"] .verif-wb-finding'))"):
                    break
                time.sleep(0.15)
            assert cdp.eval(
                "document.querySelector('[data-testid=\"conclave-workbook-check\"]')?.innerText.includes('C14 is a typed number')"
            )
            cdp.shot(shot_dir, "02-workbook-light.png")

            # Toggle dark mode and capture space + workbook in dark mode
            cdp.eval("document.querySelector('button[aria-label=\"Toggle theme\"]')?.click()")
            time.sleep(0.25)
            cdp.shot(shot_dir, "03-workbook-dark.png")
            cdp.eval("document.querySelector('button[aria-label=\"Close artifact drawer\"]')?.click()")
            time.sleep(0.25)
            cdp.shot(shot_dir, "04-space-dark.png")

            # Check 390px mobile layout (real mobile viewport width!)
            cdp.resize(390, 844, mobile=True)
            time.sleep(0.35)
            assert cdp.eval("window.innerWidth") == 390
            overflow = cdp.eval("document.documentElement.scrollWidth - window.innerWidth")
            assert overflow <= 2, f"horizontal overflow on 390px space view: {overflow}px"
            cdp.shot(shot_dir, "05-space-mobile-dark.png")

            # Switch to frank (platform_admin) and verify Model quality tab in desktop light + dark + 390px mobile
            cdp.resize(1280, 840, mobile=False)
            time.sleep(0.2)
            cdp.eval("document.querySelector('button[aria-label=\"Toggle theme\"]')?.click()")
            cdp.eval("document.querySelector('button[aria-label=\"Sign out\"]')?.click()")
            for _ in range(40):
                if cdp.eval("Array.from(document.querySelectorAll('button.chip')).some(b => b.textContent.trim() === 'frank')"):
                    break
                time.sleep(0.15)
            cdp.eval("Array.from(document.querySelectorAll('button.chip')).find(b => b.textContent.trim() === 'frank')?.click()")
            for _ in range(40):
                if cdp.eval("Array.from(document.querySelectorAll('nav.nav button.ri')).some(b => b.textContent.includes('Admin config'))"):
                    break
                time.sleep(0.15)
            cdp.eval("Array.from(document.querySelectorAll('nav.nav button.ri')).find(b => b.textContent.includes('Admin config'))?.click()")
            for _ in range(40):
                if cdp.eval("Array.from(document.querySelectorAll('.admin-tab-btn')).some(b => b.textContent.includes('Model quality'))"):
                    break
                time.sleep(0.15)
            cdp.eval("Array.from(document.querySelectorAll('.admin-tab-btn')).find(b => b.textContent.includes('Model quality'))?.click()")
            for _ in range(40):
                if cdp.eval("Boolean(document.querySelector('[data-testid=\"conclave-model-quality-tab\"] table tbody tr'))"):
                    break
                time.sleep(0.15)
            assert cdp.eval(
                "document.querySelector('[data-testid=\"conclave-model-quality-tab\"]')?.innerText.includes('claude-sonnet-4.5')"
            )
            assert cdp.eval(
                "document.querySelector('[data-testid=\"conclave-model-quality-tab\"]')?.innerText.includes('Small sample')"
            )
            cdp.shot(shot_dir, "06-model-quality-light.png")

            cdp.eval("document.querySelector('button[aria-label=\"Toggle theme\"]')?.click()")
            time.sleep(0.25)
            cdp.shot(shot_dir, "07-model-quality-dark.png")

            cdp.resize(390, 844, mobile=True)
            time.sleep(0.35)
            assert cdp.eval("window.innerWidth") == 390
            mq_overflow = cdp.eval("document.documentElement.scrollWidth - window.innerWidth")
            assert mq_overflow <= 2, f"horizontal overflow on 390px model quality view: {mq_overflow}px"
            cdp.shot(shot_dir, "08-model-quality-mobile.png")
        finally:
            cdp.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)

