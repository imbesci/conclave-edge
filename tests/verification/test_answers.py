from __future__ import annotations

import time

from tests.helpers import as_user, create_room
from tests.verification.helpers import (
    _add_doc_read,
    _ensure_checker,
    _free_label,
    _run_core_jobs,
    _turn_on_answer_checks,
)


def test_edge_verification_answers_settings_signoff_reports_and_quality(client, stack):
    core, session = stack["core"], stack["session"]
    free_label = _free_label(stack)
    _ensure_checker(stack)
    _turn_on_answer_checks()
    _run_core_jobs("verify-new-answers", "launch-outcomes")

    space_id = create_room(client, "ana", "Credit Verify Room", ["ben"])

    assert (
        client.get(f"/api/spaces/{space_id}/verification-setting", headers=as_user("chloe")).status_code
        == 404
    )
    assert (
        client.put(
            f"/api/spaces/{space_id}/verification-setting", headers=as_user("ben"), json={"mode": "on"}
        ).status_code
        == 403
    )
    r_set = client.put(
        f"/api/spaces/{space_id}/verification-setting", headers=as_user("ana"), json={"mode": "on"}
    )
    assert r_set.status_code == 200 and r_set.json()["effective"] == "on"

    run_res = client.post(
        f"/api/spaces/{space_id}/runs",
        headers=as_user("ana"),
        json={"prompt": "Check Northwind leverage", "check_answer": True},
    )
    assert run_res.status_code == 201
    task_id = run_res.json()["task_id"]
    assert stack["agents_seen"]["runs"][-1].get("check_answer") is True

    _add_doc_read(
        stack,
        task_id,
        free_label,
        "doc-nw",
        "Northwind Q4",
        "Northwind net leverage stood at 4.1x at Q4 close.",
    )
    mid = core.post(
        f"{session}/v1/tasks/{task_id}/deliver",
        json={"body": {"text": "Net leverage is 4.1x."}},
    ).json()["message_id"]

    batch = None
    for _ in range(30):
        _run_core_jobs("verify-new-answers", "verify-run")
        batch = client.get(
            f"/api/spaces/{space_id}/verification", headers=as_user("ben"), params={"message_ids": mid}
        )
        assert batch.status_code == 200
        if batch.json()["messages"][mid]["status"] == "done":
            break
        time.sleep(0.1)
    assert batch is not None
    assert batch.json()["messages"][mid]["status"] == "done"
    assert batch.json()["messages"][mid]["passed"] == 1

    single = client.get(f"/api/messages/{mid}/verification", headers=as_user("ben"))
    assert single.status_code == 200 and len(single.json()["claims"]) == 1
    assert client.get(f"/api/messages/{mid}/verification", headers=as_user("chloe")).status_code == 404

    assert client.post(f"/api/messages/{mid}/verification", headers=as_user("ben")).status_code == 202

    d_ok = client.post(
        "/api/desk-approvals",
        headers=as_user("ben"),
        json={"subject_kind": "message", "subject_id": mid, "note": "Verified against Q4 report"},
    )
    assert d_ok.status_code == 201 and len(d_ok.json()["approvals"]) == 1
    did = d_ok.json()["approvals"][0]["desk_approval_id"]
    listed = client.get(
        "/api/desk-approvals", headers=as_user("ana"), params={"subject_kind": "message", "subject_id": mid}
    )
    assert listed.status_code == 200 and listed.json()["approvals"][0]["note"] == "Verified against Q4 report"
    assert client.post(f"/api/desk-approvals/{did}/withdraw", headers=as_user("ana")).status_code == 403
    assert client.post(f"/api/desk-approvals/{did}/withdraw", headers=as_user("ben")).status_code == 200

    rpt = client.post(
        "/api/citation-reports",
        headers=as_user("ben"),
        json={"message_id": mid, "claim_n": 1, "reason": "Quoted gross leverage instead of net"},
    )
    assert rpt.status_code == 201 and len(rpt.json()["reports"]) == 1
    assert (
        client.post(
            "/api/citation-reports",
            headers=as_user("chloe"),
            json={"message_id": mid, "claim_n": 1, "reason": "Unauthorized"},
        ).status_code
        == 404
    )

    assert client.get("/api/model-quality", headers=as_user("frank"), params={"days": 30}).status_code == 200
    assert client.get("/api/model-quality", headers=as_user("ana"), params={"days": 30}).status_code == 403
    assert client.get("/api/model-quality", headers=as_user("elena"), params={"days": 30}).status_code == 403
    assert client.get("/api/model-quality", headers=as_user("frank"), params={"days": 14}).status_code == 400
