from __future__ import annotations

import json
import os
import uuid

from tests.helpers import as_user, create_room
from tests.verification.helpers import (
    _add_doc_read,
    _ensure_checker,
    _flawed_pnl_xlsx,
    _free_label,
    _run_core_jobs,
    _settle_checker_launches,
)


def test_edge_send_gate_and_workbook_check_end_to_end(client, stack):
    from session_svc.approvals.policy_matching import _args_digest

    core, session = stack["core"], stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)

    space_id = create_room(client, "ana", "Send Gate Room", ["ben"])
    client.put(
        f"/api/spaces/{space_id}/verification-setting", headers=as_user("ana"), json={"mode": "required"}
    ).raise_for_status()

    up = client.post(
        f"/api/spaces/{space_id}/files",
        headers=as_user("ana"),
        files={
            "file": (
                "model.xlsx",
                _flawed_pnl_xlsx(999),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 201
    art_id = up.json()["artifact_id"]

    assert (
        client.get(f"/api/artifacts/{art_id}/workbook-check", headers=as_user("ben")).json()["status"]
        == "none"
    )
    assert client.post(f"/api/artifacts/{art_id}/workbook-check", headers=as_user("chloe")).status_code == 404
    ran = client.post(f"/api/artifacts/{art_id}/workbook-check", headers=as_user("ben"))
    assert ran.status_code == 201
    body = ran.json()
    assert body["status"] == "done" and body["formulas"] == 8
    assert any(f["kind"] == "typed_over" and f["cell"] == "C14" for f in body["findings"])

    assert (
        client.post(
            "/api/desk-approvals",
            headers=as_user("ana"),
            json={"subject_kind": "artifact", "subject_id": art_id},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/desk-approvals",
            headers=as_user("ben"),
            json={"subject_kind": "artifact", "subject_id": art_id, "note": "Reviewed"},
        ).status_code
        == 201
    )

    up_txt = client.post(
        f"/api/spaces/{space_id}/files",
        headers=as_user("ana"),
        files={"file": ("notes.txt", b"Just text", "text/plain")},
    )
    assert up_txt.status_code == 201
    assert (
        client.post(
            f"/api/artifacts/{up_txt.json()['artifact_id']}/workbook-check", headers=as_user("ana")
        ).status_code
        == 400
    )

    tid = core.post(
        f"{session}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    _add_doc_read(stack, tid, free_label, "doc-sg", "Brief", "Northwind leverage is 4.1x.")
    email_args = {
        "to": ["client@example.com"],
        "subject": "Update",
        "body": "Northwind leverage is 4.1x. Cash is $9 million.",
    }
    apr_id = core.post(
        f"{session}/v1/approvals",
        json={
            "task_id": tid,
            "tool": "actions.email_send",
            "args_digest": _args_digest(email_args),
            "summary": {"action": "Send email", **email_args},
        },
    ).json()["approval_id"]

    blocked = client.post(f"/api/approvals/{apr_id}", headers=as_user("ana"), json={"allow": True})
    assert blocked.status_code == 409 and blocked.json()["detail"]["error"] == "check_required"

    _run_core_jobs("verify-run")
    _settle_checker_launches(
        stack,
        [{"n": 2, "verdict": "not_supported", "reason": "No cash figure found."}],
        require_one=True,
    )
    _run_core_jobs("launch-outcomes")

    assert client.get(f"/api/send-checks/approval/{apr_id}", headers=as_user("chloe")).status_code == 404
    gate = client.get(f"/api/send-checks/approval/{apr_id}", headers=as_user("ana")).json()
    assert gate["required"] is True and gate["state"] == "needs_look" and gate["check"]["passed"] == 1

    acc = client.post(
        f"/api/send-checks/approval/{apr_id}/accept",
        headers=as_user("ana"),
        json={"n": 2, "reason": "Confirmed with treasury"},
    )
    assert acc.status_code == 200 and acc.json()["state"] == "passed"
    approved = client.post(f"/api/approvals/{apr_id}", headers=as_user("ana"), json={"allow": True})
    assert approved.status_code == 200 and approved.json()["status"] == "approved"


def test_edge_send_checks_block_non_member_compliance_admin(client, stack):
    """Non-member compliance_admin (Elena) has no automatic view into Ana's personal send-check claims or sources."""
    import psycopg
    from session_svc.approvals.policy_matching import _args_digest
    from session_svc.config.tool_arguments import canonical_tool_args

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

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        apr_id = f"apr_e_{tag}"
        chk_id = f"chk_e_{tag}"
        conn.execute(
            """insert into approval
                 (approval_id, task_id, approver, tool, args_digest, summary, status, stages, current_stage)
               values (%s, %s, 'ana', 'actions.email_send', %s, %s, 'pending', %s, 0)""",
            (
                apr_id,
                tid,
                digest,
                json.dumps({"args": email_args}),
                json.dumps([{"stage": 1, "role": "requester", "status": "pending"}]),
            ),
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
            (
                chk_id,
                secret_claim,
                json.dumps([{"server": "room_files", "object_ref": "doc1", "quote": secret_quote}]),
            ),
        )

    r_elena = client.get(f"/api/send-checks/approval/{apr_id}", headers=as_user("elena"))
    assert (
        r_elena.status_code == 404 and secret_claim not in r_elena.text and secret_quote not in r_elena.text
    )

    r_ana = client.get(f"/api/send-checks/approval/{apr_id}", headers=as_user("ana"))
    assert r_ana.status_code == 200 and secret_claim in r_ana.text
