"""Edge API tests for verified answers, settings, send gates, Excel formula checks, desk sign-off, reports, and model quality."""

from __future__ import annotations

import io
import time
import zipfile
from xml.etree import ElementTree as ET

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
