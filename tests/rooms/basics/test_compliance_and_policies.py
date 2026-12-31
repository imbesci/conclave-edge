from __future__ import annotations

from tests.helpers import as_user
from tests.rooms.basics.helpers import _create_approval, _deliver_labeled, _intern_label


def test_compliance_wall_crossing_release_lineage_and_audit_through_edge(
    client, stack, room, tmp_path, monkeypatch
):
    monkeypatch.setenv("CONCLAVE_AUDIT_BASE", f"file://{tmp_path}")

    assert client.get("/api/audit/exports", headers=as_user("ana")).status_code == 403
    assert client.get("/api/me", headers=as_user("elena")).json()["is_compliance"] is True

    wc = client.post(
        "/api/wall-crossings",
        json={"principal_id": "dana", "space_id": room, "purpose": "Credit review", "duration_hours": 12},
        headers=as_user("ana"),
    )
    assert wc.status_code == 201
    cid = wc.json()["crossing_id"]
    assert (
        client.post(
            f"/api/wall-crossings/{cid}/decide", json={"allow": True}, headers=as_user("ana")
        ).status_code
        == 403
    )
    dec = client.post(f"/api/wall-crossings/{cid}/decide", json={"allow": True}, headers=as_user("elena"))
    assert dec.status_code == 200 and dec.json()["status"] == "approved"
    assert client.get(f"/api/spaces/{room}", headers=as_user("dana")).status_code == 200
    rev = client.post(f"/api/wall-crossings/{cid}/revoke", headers=as_user("elena"))
    assert rev.status_code == 200 and rev.json()["status"] == "revoked"
    assert client.get(f"/api/spaces/{room}", headers=as_user("dana")).status_code == 404

    wealth = _intern_label(stack, all_of=["wealth-clients"])
    m = _deliver_labeled(stack, "personal_ben", "ben", wealth, "pos-wm-001", "Harrow $8m")
    rel = client.post(
        "/api/releases",
        json={
            "source_message_id": m,
            "target_space_id": room,
            "redacted_text": "Aggregate <$10m",
            "justification": "Anonymized",
        },
        headers=as_user("ben"),
    )
    assert rel.status_code == 201
    approved = client.post(
        f"/api/releases/{rel.json()['release_id']}/decide", json={"allow": True}, headers=as_user("elena")
    ).json()
    assert approved["status"] == "approved"
    lin = client.get(
        f"/api/lineage?message_id={approved['released_message_id']}", headers=as_user("elena")
    ).json()
    assert any(n["kind"] == "release" for n in lin["nodes"])

    assert client.post("/api/audit/export", headers=as_user("elena")).json()["exported"] is True
    assert client.get("/api/audit/verify", headers=as_user("elena")).json()["valid"] is True

    t_apr = client.post(
        "/api/spaces/personal_ana/runs", json={"prompt": "Email ana"}, headers=as_user("ana")
    ).json()["task_id"]
    apr = _create_approval(
        stack,
        t_apr,
        args_digest="sha256:edgec1",
        summary={"action": "Send email", "to": ["ana"], "subject": "S", "preview": "p", "body": "FULL BODY"},
    )
    assert (
        client.get(f"/api/approvals/{apr['approval_id']}", headers=as_user("ana")).json()["summary"]["body"]
        == "FULL BODY"
    )
    assert client.get(f"/api/approvals/{apr['approval_id']}", headers=as_user("ben")).status_code == 403


def test_admin_config_approval_policies_simulator_and_playbooks_through_edge(client):
    assert client.get("/api/config/platform", headers=as_user("ben")).status_code == 403
    assert any(
        r["role"] == "platform_admin" for r in client.get("/api/me", headers=as_user("frank")).json()["roles"]
    )
    updated = client.post(
        "/api/config/platform",
        json={"reason": "tune cap", "max_concurrent_tasks_per_room": 10},
        headers=as_user("frank"),
    )
    assert updated.status_code == 200 and updated.json()["max_concurrent_tasks_per_room"] == 10

    pol = client.post(
        "/api/approval-policies",
        json={
            "name": "Edge sandbox export gate",
            "owner_tier": "division",
            "division_id": "credit",
            "tool_pattern": "sandbox.export",
            "stages": [{"role": "requester"}, {"role": "compliance"}],
        },
        headers=as_user("ana"),
    )
    assert pol.status_code == 201
    sim = client.post(
        "/api/policies/simulate-approval",
        json={"space_id": "div-credit", "tool": "sandbox.export", "args": {"path": "x.csv"}},
        headers=as_user("ana"),
    ).json()
    assert sim["required"] is True and len(sim["stages"]) == 2

    pb = client.post(
        "/api/playbooks",
        json={
            "division_id": "credit",
            "space_id": "div-credit",
            "slug": "edge-brief",
            "name": "Credit Brief",
            "prompt_template": "Summarize {input}",
            "steps": [{"kind": "agent", "role": "lead"}, {"kind": "review_gate", "role": "reviewer"}],
            "schedule_cron": "0 7 * * 1-5",
            "schedule_enabled": True,
        },
        headers=as_user("ana"),
    )
    assert pb.status_code == 201
    pb_id = pb.json()["playbook_id"]
    run = client.post(f"/api/playbooks/{pb_id}/run", json={"input": "Northwind"}, headers=as_user("ana"))
    assert run.status_code == 201 and run.json()["task_id"] and run.json()["run_id"]
    assert any(
        r["run_id"] == run.json()["run_id"]
        for r in client.get(f"/api/playbooks/{pb_id}/runs", headers=as_user("ana")).json()
    )
    assert any(
        sc["schedule_id"] == "conclave-playbook:div:credit:edge-brief"
        for sc in client.get("/api/schedules", headers=as_user("ana")).json()
    )
    trig = client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_user("ana"))
    assert trig.status_code == 202 and trig.json()["triggered"] is True
    assert client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_user("ben")).status_code == 403

    for path in ("/api/config/platform", "/api/config/platform/history", "/api/connectors"):
        assert client.get(path, headers=as_user("ana")).status_code == 403
    assert "touched_groups" not in sim
    assert (
        client.post(
            "/api/policies/simulate-approval",
            json={"space_id": "personal_frank", "tool": "sandbox.export"},
            headers=as_user("ana"),
        ).status_code
        == 404
    )
    assert all(
        x["playbook_id"] != pb_id for x in client.get("/api/playbooks", headers=as_user("chloe")).json()
    )
    assert (
        client.post(
            f"/api/playbooks/{pb_id}/run", json={"input": "Northwind"}, headers=as_user("chloe")
        ).status_code
        == 404
    )
    client.patch(
        f"/api/playbooks/{pb_id}/schedule", json={"schedule_enabled": False}, headers=as_user("ana")
    ).raise_for_status()
    assert client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_user("ana")).status_code == 409
    assert (
        client.post(
            f"/api/playbooks/{pb_id}/run", json={"input": "x" * 5000}, headers=as_user("ana")
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/playbooks/{pb_id}/run",
            json={"space_id": "personal_ana", "input": "Northwind"},
            headers=as_user("ana"),
        ).status_code
        == 403
    )
    pb_v2 = client.post(
        "/api/playbooks",
        json={
            "division_id": "credit",
            "space_id": "div-credit",
            "slug": "edge-brief",
            "name": "Credit Brief v2 (manual only)",
            "prompt_template": "Summarize v2 {input}",
        },
        headers=as_user("ana"),
    )
    assert pb_v2.status_code == 201
    assert all(
        sc["schedule_id"] != "conclave-playbook:div:credit:edge-brief"
        for sc in client.get("/api/schedules", headers=as_user("ana")).json()
    )
    assert (
        client.patch(
            f"/api/playbooks/{pb_id}/schedule", json={"schedule_enabled": True}, headers=as_user("ana")
        ).status_code
        == 409
    )

    credit_sp = next(
        (
            x
            for x in client.get("/api/admin/division-spaces", headers=as_user("ana")).json()
            if x["space_id"] == "div-credit"
        ),
        None,
    )
    assert credit_sp is not None and credit_sp.get("admission") == [["credit"]]
    pol_id = pol.json()["policy_id"]
    assert client.delete(f"/api/approval-policies/{pol_id}", headers=as_user("frank")).status_code == 403
    assert client.delete(f"/api/approval-policies/{pol_id}", headers=as_user("ana")).status_code == 200


def test_deactivated_admin_blocked_and_scheduled_task_cancellation(client, stack):
    core, s = stack["core"], stack["session"]
    core.post(
        f"{s}/v1/principals",
        json={
            "principal_id": "deact_admin",
            "display_name": "Ex Admin",
            "barrier": "public",
            "is_compliance": True,
            "groups": ["research"],
        },
    ).raise_for_status()
    core.post(
        f"{s}/v1/roles", json={"principal_id": "deact_admin", "role": "platform_admin", "scope_id": "*"}
    ).raise_for_status()
    assert client.get("/api/config/platform", headers=as_user("deact_admin")).status_code == 200
    core.patch(
        f"{s}/scim/v2/Users/deact_admin",
        json={"Operations": [{"op": "replace", "path": "active", "value": False}]},
    ).raise_for_status()
    for path in ("/api/config/platform", "/api/connectors", "/api/audit/exports", "/api/schedules"):
        assert client.get(path, headers=as_user("deact_admin")).status_code == 403

    pb = client.post(
        "/api/playbooks",
        json={
            "division_id": "credit",
            "space_id": "div-credit",
            "slug": "cancel-test",
            "name": "Cancel Test",
            "prompt_template": "Run cancel test {input}",
            "schedule_cron": "0 7 * * 1-5",
            "schedule_enabled": True,
        },
        headers=as_user("ana"),
    ).json()
    task_id = core.post(
        f"{s}/v1/playbooks/{pb['playbook_id']}/trigger", json={"trigger_kind": "scheduled"}
    ).json()["task_id"]
    client.post("/api/spaces/div-credit/join", headers=as_user("ben")).raise_for_status()
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_user("ben")).status_code == 403
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_user("ana")).status_code == 202
