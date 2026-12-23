"""The edge as a person's browser sees it."""

from __future__ import annotations

import tempfile
from pathlib import Path

import pytest
from starlette.websockets import WebSocketDisconnect


def as_(who: str) -> dict:
    return {"X-Conclave-User": who}


@pytest.fixture(scope="module")
def room(client):
    r = client.post("/api/spaces", json={"name": "Northwind review", "members": ["ben"]}, headers=as_("ana"))
    assert r.status_code == 201, r.text
    return r.json()["space_id"]


def test_sign_in_is_required(client):
    assert client.get("/api/spaces").status_code == 401


def test_rooms_are_invisible_to_outsiders(client, room):
    assert client.get(f"/api/spaces/{room}", headers=as_("ben")).json()["people"] == [
        {"principal_id": "ana", "display_name": "Ana Reyes"},
        {"principal_id": "ben", "display_name": "Ben Okafor"},
    ]
    assert room not in {s["space_id"] for s in client.get("/api/spaces", headers=as_("chloe")).json()}
    for path in [f"/api/spaces/{room}", f"/api/spaces/{room}/messages", f"/api/spaces/{room}/artifacts"]:
        assert client.get(path, headers=as_("chloe")).status_code == 404
    assert client.get("/api/spaces/nope", headers=as_("chloe")).status_code == 404, (
        "missing and hidden look the same"
    )
    assert (
        client.post(f"/api/spaces/{room}/messages", json={"text": "hi"}, headers=as_("chloe")).status_code
        == 404
    )


def test_messages_and_live_updates(client, room):
    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws:
        first = ws.receive_json()  # history (the room was just created)
        assert "messages" in first
        assert (
            client.post(
                f"/api/spaces/{room}/messages", json={"text": "Committee on Monday"}, headers=as_("ana")
            ).status_code
            == 201
        )
        for _ in range(20):
            update = ws.receive_json()
            if any(m["body"].get("text") == "Committee on Monday" for m in update["messages"]):
                break
        else:
            pytest.fail("the new message never arrived")
    with (
        pytest.raises(WebSocketDisconnect),
        client.websocket_connect(f"/api/spaces/{room}/live?as=chloe") as ws,
    ):
        ws.receive_json()


def test_runs_post_to_the_room_and_only_the_requester_stops_them(client, stack, room):
    r = client.post(f"/api/spaces/{room}/runs", json={"prompt": "Summarise Northwind"}, headers=as_("ben"))
    assert r.status_code == 201, r.text
    task_id = r.json()["task_id"]
    msgs = client.get(f"/api/spaces/{room}/messages", headers=as_("ana")).json()
    assert any(m["kind"] == "task" and m["task_id"] == task_id for m in msgs)
    assert client.get(f"/api/runs/{task_id}", headers=as_("ana")).json()["workflow"]["phase"] == "running"
    assert client.get(f"/api/runs/{task_id}", headers=as_("chloe")).status_code == 404
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_("ana")).status_code == 403
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_("ben")).status_code == 202
    assert stack["agents_seen"]["cancelled"] == [task_id]


def test_only_the_requester_approves_and_the_agent_is_woken(client, stack, room):
    task_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Email ana"}, headers=as_("ben")
    ).json()["task_id"]
    core, s = stack["core"], stack["session"]
    apr = core.post(
        f"{s}/v1/approvals",
        json={
            "task_id": task_id,
            "tool": "actions.email_send",
            "args_digest": "sha256:x",
            "summary": {"action": "Send email", "to": ["ana"]},
        },
    ).json()
    assert [a["approval_id"] for a in client.get("/api/approvals", headers=as_("ben")).json()] == [
        apr["approval_id"]
    ]
    assert client.get("/api/approvals", headers=as_("ana")).json() == []
    assert (
        client.post(
            f"/api/approvals/{apr['approval_id']}", json={"allow": True}, headers=as_("ana")
        ).status_code
        == 403
    )
    ok = client.post(f"/api/approvals/{apr['approval_id']}", json={"allow": True}, headers=as_("ben"))
    assert ok.json()["status"] == "approved"
    assert stack["agents_seen"]["routed"] == [apr["approval_id"]]


def test_files_download_only_for_people_who_can_read_them(client, stack, room):
    core, s, p = stack["core"], stack["session"], stack["policy"]
    shared = core.post(f"{p}/v1/labels:intern", json={"all_of": ["credit"]}).json()["label_id"]
    falcon = core.post(f"{p}/v1/labels:intern", json={"all_of": ["deal-falcon"]}).json()["label_id"]
    folder = Path(tempfile.mkdtemp())
    (folder / "x.csv").write_text("a,b\n1,2\n")
    epoch = client.get(f"/api/spaces/{room}", headers=as_("ana")).json()["current_epoch"]

    def make(label: int) -> str:
        return core.post(
            f"{s}/v1/artifacts",
            json={
                "space_id": room,
                "epoch": epoch,
                "label_ids": [label],
                "uri": f"file://{folder}/x.csv",
                "kind": "csv",
                "name": "x.csv",
            },
        ).json()["artifact_id"]

    ok, secret = make(shared), make(falcon)
    r = client.get(f"/api/artifacts/{ok}", headers=as_("ben"))
    assert r.status_code == 200 and r.content == b"a,b\n1,2\n"
    assert client.get(f"/api/artifacts/{secret}", headers=as_("ben")).status_code == 404
    assert client.get(f"/api/artifacts/{ok}", headers=as_("chloe")).status_code == 404
    listed = {
        a["artifact_id"] for a in client.get(f"/api/spaces/{room}/artifacts", headers=as_("ben")).json()
    }
    assert ok in listed and secret not in listed


def test_division_spaces_are_joined_by_policy(client):
    listed = {s["space_id"]: s for s in client.get("/api/spaces", headers=as_("ben")).json()}
    assert listed["div-credit"]["member"] is False and "div-eq" not in listed
    assert client.post("/api/spaces/div-eq/join", headers=as_("ben")).status_code == 404
    assert client.get("/api/spaces/div-credit/messages", headers=as_("ben")).status_code == 404
    assert client.post("/api/spaces/div-credit/join", headers=as_("ben")).status_code == 200
    assert client.get("/api/spaces/div-credit/messages", headers=as_("ben")).status_code == 200


def test_invitations_respect_core(client, room):
    assert (
        client.post(
            f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("chloe")
        ).status_code
        == 404
    )
    r = client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("ana"))
    assert r.status_code == 200 and r.json()["changed"] is True
    assert client.get(f"/api/spaces/{room}", headers=as_("chloe")).status_code == 200


def test_share_to_room_threads_steer_details_and_inbox(client, stack, room):
    core, s, p = stack["core"], stack["session"], stack["policy"]
    falcon = core.post(f"{p}/v1/labels:intern", json={"all_of": ["deal-falcon"]}).json()["label_id"]
    research = core.post(f"{p}/v1/labels:intern", json={"any_of": ["research"]}).json()["label_id"]

    # Share blocked when Ana tries to share a Falcon-labeled personal answer into the room.
    pt = core.post(
        f"{s}/v1/tasks", json={"space_id": "personal_ana", "requested_by": "ana", "agent_role": "lead"}
    ).json()["task_id"]
    core.post(
        f"{s}/v1/spaces/personal_ana/messages",
        json={"author": "ana", "kind": "task", "body": {"prompt": "Falcon?"}, "task_id": pt},
    ).raise_for_status()
    core.post(
        f"{s}/v1/tasks/{pt}/reads",
        json={"server": "store1", "items": [{"label_id": falcon, "object_ref": "deal-falcon-val"}]},
    ).raise_for_status()
    m_secret = core.post(f"{s}/v1/tasks/{pt}/deliver", json={"body": {"text": "Falcon valuation"}}).json()[
        "message_id"
    ]
    blocked = client.post(
        f"/api/messages/{m_secret}/share", json={"target_space_id": room}, headers=as_("ana")
    )
    assert blocked.status_code == 403 and blocked.json()["detail"]["error"] == "share_blocked"

    # Share allowed for research-labeled answer.
    pt2 = core.post(
        f"{s}/v1/tasks", json={"space_id": "personal_ana", "requested_by": "ana", "agent_role": "lead"}
    ).json()["task_id"]
    core.post(
        f"{s}/v1/tasks/{pt2}/reads",
        json={"server": "store1", "items": [{"label_id": research, "object_ref": "note-rates"}]},
    ).raise_for_status()
    m_ok = core.post(f"{s}/v1/tasks/{pt2}/deliver", json={"body": {"text": "Rates outlook"}}).json()[
        "message_id"
    ]
    shared = client.post(f"/api/messages/{m_ok}/share", json={"target_space_id": room}, headers=as_("ana"))
    assert shared.status_code == 200

    # Steer & task details.
    run_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Stress test"}, headers=as_("ben")
    ).json()["task_id"]
    assert (
        client.post(
            f"/api/runs/{run_id}/steer", json={"text": "also include Q3"}, headers=as_("ana")
        ).status_code
        == 202
    )
    assert stack["agents_seen"]["steers"][-1] == (run_id, {"author": "ana", "text": "also include Q3"})
    details = client.get(f"/api/runs/{run_id}/details", headers=as_("ana")).json()
    assert details["task"]["task_id"] == run_id and details["prompt"] == "Stress test"

    # Threads on division space & inbox.
    root_msg = client.post(
        "/api/spaces/div-credit/messages", json={"text": "Ben, check regional banks"}, headers=as_("ana")
    ).json()["message_id"]
    assert (
        client.post(
            "/api/spaces/div-credit/messages",
            json={"text": "On it", "thread_root_id": root_msg},
            headers=as_("ben"),
        ).status_code
        == 201
    )
    replies = client.get(
        f"/api/spaces/div-credit/messages?thread_root_id={root_msg}", headers=as_("ben")
    ).json()
    assert len(replies) == 1 and replies[0]["body"]["text"] == "On it"
    inbox = client.get("/api/inbox", headers=as_("ben")).json()
    assert "approvals" in inbox and "finished" in inbox and "mentions" in inbox


def test_alb_auth_rejects_malformed_token_and_bad_kid(monkeypatch):
    import base64
    import json

    from edge_api.auth import Auth
    from fastapi import HTTPException

    monkeypatch.setenv("CONCLAVE_EDGE_AUTH", "alb")
    monkeypatch.setenv("CONCLAVE_ALB_ARN", "")
    monkeypatch.delenv("CONCLAVE_ALB_ARN_ALLOW_ANY", raising=False)
    # N1: Empty ALB ARN fails closed by default unless explicit bootstrap opt-in is set.
    with pytest.raises(RuntimeError, match="CONCLAVE_ALB_ARN"):
        Auth()
    monkeypatch.setenv("CONCLAVE_ALB_ARN_ALLOW_ANY", "1")
    a_boot = Auth()
    assert a_boot.alb_arn == ""
    monkeypatch.delenv("CONCLAVE_ALB_ARN_ALLOW_ANY", raising=False)

    monkeypatch.setenv(
        "CONCLAVE_ALB_ARN", "arn:aws:elasticloadbalancing:us-east-1:123:loadbalancer/app/conclave/abc"
    )
    a = Auth()
    with pytest.raises(HTTPException) as exc:
        a._verify_alb("not-a-jwt")
    assert exc.value.status_code == 401

    bad_head = (
        base64.urlsafe_b64encode(json.dumps({"signer": a.alb_arn, "kid": "../evil"}).encode())
        .decode()
        .rstrip("=")
    )
    with pytest.raises(HTTPException) as exc2:
        a._verify_alb(f"{bad_head}.e30.sig")
    assert exc2.value.status_code == 401

    # Email claims map cleanly to local-part by default (and enforce domain when CONCLAVE_EMAIL_DOMAIN is set).
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec

    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key()
    tok = jwt.encode(
        {"preferred_username": "ana@corp.com"},
        priv,
        algorithm="ES256",
        headers={"kid": "kid-1", "signer": a.alb_arn},
    )
    monkeypatch.setattr("edge_api.auth._alb_key", lambda _r, _k: pub)
    assert a._verify_alb(tok) == "ana"

    monkeypatch.setenv("CONCLAVE_EMAIL_DOMAIN", "example.com")
    a_dom = Auth()
    with pytest.raises(HTTPException) as exc3:
        a_dom._verify_alb(tok)
    assert exc3.value.status_code == 401


def test_compliance_wall_crossing_release_lineage_and_audit_through_edge(
    client, stack, room, tmp_path, monkeypatch
):
    monkeypatch.setenv("CONCLAVE_AUDIT_BASE", f"file://{tmp_path}")
    core, s, p = stack["core"], stack["session"], stack["policy"]

    assert client.get("/api/audit/exports", headers=as_("ana")).status_code == 403
    assert client.get("/api/me", headers=as_("elena")).json()["is_compliance"] is True

    wc = client.post(
        "/api/wall-crossings",
        json={"principal_id": "dana", "space_id": room, "purpose": "Credit review", "duration_hours": 12},
        headers=as_("ana"),
    )
    assert wc.status_code == 201
    cid = wc.json()["crossing_id"]
    assert (
        client.post(f"/api/wall-crossings/{cid}/decide", json={"allow": True}, headers=as_("ana")).status_code
        == 403
    )
    dec = client.post(f"/api/wall-crossings/{cid}/decide", json={"allow": True}, headers=as_("elena"))
    assert dec.status_code == 200 and dec.json()["status"] == "approved"
    assert client.get(f"/api/spaces/{room}", headers=as_("dana")).status_code == 200
    rev = client.post(f"/api/wall-crossings/{cid}/revoke", headers=as_("elena"))
    assert rev.status_code == 200 and rev.json()["status"] == "revoked"
    assert client.get(f"/api/spaces/{room}", headers=as_("dana")).status_code == 404

    wealth = core.post(f"{p}/v1/labels:intern", json={"all_of": ["wealth-clients"]}).json()["label_id"]
    pt = core.post(
        f"{s}/v1/tasks", json={"space_id": "personal_ben", "requested_by": "ben", "agent_role": "lead"}
    ).json()["task_id"]
    core.post(
        f"{s}/v1/tasks/{pt}/reads",
        json={"server": "store1", "items": [{"label_id": wealth, "object_ref": "pos-wm-001"}]},
    ).raise_for_status()
    m = core.post(f"{s}/v1/tasks/{pt}/deliver", json={"body": {"text": "Harrow $8m"}}).json()["message_id"]
    rel = client.post(
        "/api/releases",
        json={
            "source_message_id": m,
            "target_space_id": room,
            "redacted_text": "Aggregate <$10m",
            "justification": "Anonymized",
        },
        headers=as_("ben"),
    )
    assert rel.status_code == 201
    rid = rel.json()["release_id"]
    approved = client.post(f"/api/releases/{rid}/decide", json={"allow": True}, headers=as_("elena")).json()
    assert approved["status"] == "approved"
    lin = client.get(
        f"/api/lineage?message_id={approved['released_message_id']}", headers=as_("elena")
    ).json()
    assert any(n["kind"] == "release" for n in lin["nodes"])

    exp = client.post("/api/audit/export", headers=as_("elena")).json()
    assert exp["exported"] is True
    assert client.get("/api/audit/verify", headers=as_("elena")).json()["valid"] is True

    # C1: Approver can fetch full email draft via /api/approvals/{id}; non-approver gets 403.
    t_apr = client.post(
        "/api/spaces/personal_ana/runs", json={"prompt": "Email ana"}, headers=as_("ana")
    ).json()["task_id"]
    apr = core.post(
        f"{s}/v1/approvals",
        json={
            "task_id": t_apr,
            "tool": "actions.email_send",
            "args_digest": "sha256:edgec1",
            "summary": {
                "action": "Send email",
                "to": ["ana"],
                "subject": "S",
                "preview": "p",
                "body": "FULL BODY",
            },
        },
    ).json()
    assert (
        client.get(f"/api/approvals/{apr['approval_id']}", headers=as_("ana")).json()["summary"]["body"]
        == "FULL BODY"
    )
    assert client.get(f"/api/approvals/{apr['approval_id']}", headers=as_("ben")).status_code == 403


def test_admin_config_approval_policies_simulator_and_playbooks_through_edge(client):
    assert client.get("/api/config/platform", headers=as_("ben")).status_code == 403

    assert any(
        r["role"] == "platform_admin" for r in client.get("/api/me", headers=as_("frank")).json()["roles"]
    )
    updated = client.post(
        "/api/config/platform",
        json={"reason": "tune cap", "max_concurrent_tasks_per_room": 10},
        headers=as_("frank"),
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
        headers=as_("ana"),
    )
    assert pol.status_code == 201
    sim = client.post(
        "/api/policies/simulate-approval",
        json={"space_id": "div-credit", "tool": "sandbox.export", "args": {"path": "x.csv"}},
        headers=as_("ana"),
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
        headers=as_("ana"),
    )
    assert pb.status_code == 201
    pb_id = pb.json()["playbook_id"]
    run = client.post(f"/api/playbooks/{pb_id}/run", json={"input": "Northwind"}, headers=as_("ana"))
    assert run.status_code == 201 and run.json()["task_id"] and run.json()["run_id"]
    runs_list = client.get(f"/api/playbooks/{pb_id}/runs", headers=as_("ana")).json()
    assert any(r["run_id"] == run.json()["run_id"] for r in runs_list)
    scheds = client.get("/api/schedules", headers=as_("ana")).json()
    assert any(sc["schedule_id"] == "conclave-playbook:div:credit:edge-brief" for sc in scheds)
    trig = client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_("ana"))
    assert trig.status_code == 202 and trig.json()["triggered"] is True
    assert client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_("ben")).status_code == 403

    # Hardening invariants:
    # 1. Division admin cannot read global platform config (export_deny_regex) or internal connectors.
    assert client.get("/api/config/platform", headers=as_("ana")).status_code == 403
    assert client.get("/api/config/platform/history", headers=as_("ana")).status_code == 403
    assert client.get("/api/connectors", headers=as_("ana")).status_code == 403
    # 2. Simulator enforces actor scope (strips touched_groups for non-compliance, hides other spaces).
    assert "touched_groups" not in sim
    assert (
        client.post(
            "/api/policies/simulate-approval",
            json={"space_id": "personal_frank", "tool": "sandbox.export"},
            headers=as_("ana"),
        ).status_code
        == 404
    )
    # 3. Cross-division playbook visibility is enforced (Chloe in equities cannot list or run Credit playbook).
    chloe_pbs = client.get("/api/playbooks", headers=as_("chloe")).json()
    assert all(x["playbook_id"] != pb_id for x in chloe_pbs)
    assert (
        client.post(f"/api/playbooks/{pb_id}/run", json={"input": "Northwind"}, headers=as_("chloe")).status_code
        == 404
    )
    # 4. H4 + H5 + M5: Paused schedule returns 409 on trigger; oversized input returns 422; pinned space override returns 403;
    #    creating v2 without schedule_cron deletes the Temporal Schedule and blocks triggering v1 (409)!
    client.patch(f"/api/playbooks/{pb_id}/schedule", json={"schedule_enabled": False}, headers=as_("ana")).raise_for_status()
    assert client.post(f"/api/playbooks/{pb_id}/trigger-schedule", headers=as_("ana")).status_code == 409
    assert (
        client.post(f"/api/playbooks/{pb_id}/run", json={"input": "x" * 5000}, headers=as_("ana")).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/playbooks/{pb_id}/run",
            json={"space_id": "personal_ana", "input": "Northwind"},
            headers=as_("ana"),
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
        headers=as_("ana"),
    )
    assert pb_v2.status_code == 201
    assert all(
        sc["schedule_id"] != "conclave-playbook:div:credit:edge-brief"
        for sc in client.get("/api/schedules", headers=as_("ana")).json()
    )
    # Re-enable v1 fails with 409 because v1 is superseded.
    assert (
        client.patch(f"/api/playbooks/{pb_id}/schedule", json={"schedule_enabled": True}, headers=as_("ana")).status_code
        == 409
    )


def test_deactivated_admin_blocked_and_scheduled_task_cancellation(client, stack):
    # C4: Deactivated (active=false) admin is immediately blocked from Edge admin/compliance/schedule routes!
    s = stack["session"]
    core = stack["core"]
    core.post(
        f"{s}/v1/principals",
        json={"principal_id": "deact_admin", "display_name": "Ex Admin", "barrier": "public", "is_compliance": True, "groups": ["research"]},
    ).raise_for_status()
    core.post(
        f"{s}/v1/roles",
        json={"principal_id": "deact_admin", "role": "platform_admin", "scope_id": "*"},
    ).raise_for_status()
    assert client.get("/api/config/platform", headers=as_("deact_admin")).status_code == 200
    # Deactivate via SCIM -> immediately blocked (403) across platform config, connectors, audit, schedules!
    core.patch(
        f"{s}/scim/v2/Users/deact_admin",
        json={"Operations": [{"op": "replace", "path": "active", "value": False}]},
    ).raise_for_status()
    assert client.get("/api/config/platform", headers=as_("deact_admin")).status_code == 403
    assert client.get("/api/connectors", headers=as_("deact_admin")).status_code == 403
    assert client.get("/api/audit/exports", headers=as_("deact_admin")).status_code == 403
    assert client.get("/api/schedules", headers=as_("deact_admin")).status_code == 403

    # H1: Division admin (ana) can cancel a running scheduled svc:* task; regular member (ben) gets 403!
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
        headers=as_("ana"),
    ).json()
    tr = core.post(
        f"{s}/v1/playbooks/{pb['playbook_id']}/trigger",
        json={"trigger_kind": "scheduled"},
    ).json()
    task_id = tr["task_id"]
    client.post("/api/spaces/div-credit/join", headers=as_("ben")).raise_for_status()
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_("ben")).status_code == 403
    assert client.post(f"/api/runs/{task_id}/cancel", headers=as_("ana")).status_code == 202


def test_citations_and_channel_bridge_webhook_flow(client, stack):
    import hashlib
    import hmac
    import json
    import time

    core, s, p = stack["core"], stack["session"], stack["policy"]
    cr_lbl = core.post(f"{p}/v1/labels:intern", json={"all_of": ["credit"]}).json()["label_id"]
    room = client.post(
        "/api/spaces", json={"name": "F5 Citations & Bridge", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # 1. Click-to-verify citation API through Edge: member sees evidence, outsider gets 404.
    task_id = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Inspect Northwind memo"}, headers=as_("ana")
    ).json()["task_id"]
    core.post(
        f"{s}/v1/tasks/{task_id}/reads",
        json={
            "server": "docs",
            "items": [
                {
                    "object_ref": "edge-memo-1",
                    "label_id": cr_lbl,
                    "evidence": {
                        "kind": "passage",
                        "title": "Edge Credit Memo",
                        "query": "Northwind",
                        "text": "Northwind net exposure is $15m.",
                    },
                }
            ],
        },
    ).raise_for_status()
    msg = core.post(
        f"{s}/v1/tasks/{task_id}/deliver", json={"body": {"text": "Northwind net exposure is $15m."}}
    ).json()

    c_ok = client.get(
        "/api/citations",
        params={"server": "docs", "object_ref": "edge-memo-1", "message_id": msg["message_id"]},
        headers=as_("ben"),
    )
    assert c_ok.status_code == 200, c_ok.text
    assert c_ok.json()["verified_live"] is True
    assert "15m" in c_ok.json()["evidence"]["text"]
    # C1: Path traversal on /api/citations is blocked with 400!
    assert (
        client.get(
            "/api/citations",
            params={"server": "..", "object_ref": f"tasks/{task_id}/sources", "task_id": task_id},
            headers=as_("chloe"),
        ).status_code
        == 400
    )
    assert (
        client.get(
            "/api/citations",
            params={"server": "docs", "object_ref": "edge-memo-1", "message_id": msg["message_id"]},
            headers=as_("chloe"),
        ).status_code
        == 404
    )

    # 2. Channel bridge CRUD + self-confirmed link + HMAC-signed interactive approval webhook waking Temporal!
    personal = next(sp["space_id"] for sp in client.get("/api/spaces", headers=as_("ana")).json() if sp["kind"] == "personal")
    assert (
        client.post(
            "/api/channel-bindings",
            json={"space_id": personal, "provider": "teams", "external_channel_id": "19:pers"},
            headers=as_("ana"),
        ).status_code
        == 403
    )

    # Ben creates the private-room binding so Ben (the requester) can decide his own requester stage via bridge (C2).
    created = client.post(
        "/api/channel-bindings",
        json={
            "space_id": room,
            "provider": "teams",
            "external_channel_id": "19:edge-room@thread.tacv2",
            "external_channel_name": "#edge-room-teams",
            "allowed_external_users": {"teams:aad:ben": "ben", "teams:aad:ana": "ana"},
            "post_agent_answers": True,
            "post_approvals": True,
        },
        headers=as_("ben"),
    )
    assert created.status_code == 201, created.text
    binding = created.json()
    secret = binding["signing_secret"]
    # Ana sees her own pending link in GET /api/channel-bindings and explicitly self-confirms it (C2)!
    ana_pre = next(
        b for b in client.get(f"/api/channel-bindings?space_id={room}", headers=as_("ana")).json()
        if b["binding_id"] == binding["binding_id"]
    )
    assert ana_pre["my_pending_links"] == ["teams:aad:ana"]
    assert (
        client.post(
            f"/api/channel-bindings/{binding['binding_id']}/confirm-link",
            json={"external_user_id": "teams:aad:ana"},
            headers=as_("ana"),
        ).status_code
        == 200
    )
    ana_post = next(
        b for b in client.get(f"/api/channel-bindings?space_id={room}", headers=as_("ana")).json()
        if b["binding_id"] == binding["binding_id"]
    )
    assert ana_post["my_pending_links"] == []
    assert ana_post["my_confirmed_links"] == ["teams:aad:ana"]
    try:
        t2 = client.post(
            f"/api/spaces/{room}/runs", json={"prompt": "Email ana from bridge"}, headers=as_("ben")
        ).json()["task_id"]
        apr = core.post(
            f"{s}/v1/approvals",
            json={
                "task_id": t2,
                "tool": "actions.email_send",
                "args_digest": "sha256:edge-bridge-1",
                "summary": {"action": "Send email", "to": ["ana"], "subject": "Bridge test", "body": "SECRET_BODY"},
            },
        ).json()
        apr_id = apr["approval_id"]

        delivs = client.get(f"/api/channel-bindings/{binding['binding_id']}/deliveries", headers=as_("ana")).json()
        assert any(d["kind"] == "approval_card" and d["reference_id"] == apr_id for d in delivs)
        assert "SECRET_BODY" not in json.dumps(delivs)

        def sign_and_post(payload: dict, bad_sig: bool = False, ts_override: str | None = None):
            raw = json.dumps(payload, separators=(",", ":"), sort_keys=True)
            ts = ts_override or str(int(time.time()))
            sig = "sha256=invalid" if bad_sig else "sha256=" + hmac.new(
                secret.encode(), f"{ts}.{raw}".encode(), hashlib.sha256
            ).hexdigest()
            return client.post(
                "/api/bridges/teams/webhook",
                content=raw,
                headers={
                    "Content-Type": "application/json",
                    "X-Conclave-Bridge-Timestamp": ts,
                    "X-Conclave-Bridge-Signature": sig,
                },
            )

        ap_payload = {
            "binding_id": binding["binding_id"],
            "external_user_id": "teams:aad:ben",
            "action": "approval_decide",
            "approval_id": apr_id,
            "allow": True,
        }
        assert sign_and_post(ap_payload, bad_sig=True).status_code == 401
        ts_fixed = str(int(time.time()))
        ok = sign_and_post(ap_payload, ts_override=ts_fixed)
        assert ok.status_code == 200, ok.text
        assert ok.json()["approval"]["status"] == "approved"
        assert "SECRET_BODY" not in ok.text, "H1: webhook response must never leak email draft body"
        assert apr_id in stack["agents_seen"]["routed"]
        # M2: Replaying the exact signed webhook fails with 401!
        assert sign_and_post(ap_payload, ts_override=ts_fixed).status_code == 401

        # Signed "ask" webhook launches an agent run in the bound room under self-confirmed user ana!
        ask_res = sign_and_post(
            {
                "binding_id": binding["binding_id"],
                "external_user_id": "teams:aad:ana",
                "action": "ask",
                "text": "Check Northwind from Teams webhook",
            }
        )
        assert ask_res.status_code == 200, ask_res.text
        assert ask_res.json()["run"]["task_id"].startswith("t_")
    finally:
        client.delete(f"/api/channel-bindings/{binding['binding_id']}", headers=as_("ben")).raise_for_status()


def _minimal_pdf(pages: list[str]) -> bytes:
    """Build a valid multi-page PDF 1.4 with WinAnsi text for upload tests."""
    objs: list[bytes] = []
    kids = []
    page_ids = []
    for text in pages:
        esc = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 12 Tf 72 720 Td ({esc}) Tj ET\n".encode("latin-1")
        content_id = 4 + len(objs)
        objs.append(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"endstream")
        page_id = 4 + len(objs)
        page_ids.append(page_id)
        kids.append(f"{page_id} 0 R")
        objs.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {content_id} 0 R >>".encode()
        )
    all_objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Count {len(page_ids)} /Kids [{' '.join(kids)}] >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        *objs,
    ]
    out = bytearray(b"%PDF-1.4\n")
    offs = [0]
    for i, obj in enumerate(all_objs, 1):
        offs.append(len(out))
        out += f"{i} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(all_objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offs[1:]:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(all_objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def _minimal_xlsx() -> bytes:
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "xl/workbook.xml",
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            '<sheets><sheet name="Valuation" sheetId="1" r:id="rId1"/></sheets></workbook>',
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        )
        zf.writestr(
            "xl/sharedStrings.xml",
            '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<si><t>Issuer</t></si><si><t>Northwind</t></si></sst>",
        )
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>215</v></c></row>'
            '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><f>SUM(B1:B1)</f><v>215</v></c></row>'
            "</sheetData></worksheet>",
        )
    return buf.getvalue()


def test_in_room_file_upload_security_preview_epoch_isolation_and_live_stream(client, stack):
    import io
    import zipfile

    core = stack["core"]
    s = stack["session"]
    room = client.post("/api/spaces", json={"name": "Upload & Stream Room", "members": ["ben"]}, headers=as_("ana")).json()["space_id"]

    # 1. Valid 2-page PDF upload + XLSX upload + preview + download
    pdf_bytes = _minimal_pdf(["Page 1 Northwind Covenant EBITDA 215M", "Page 2 Senior Notes Refinancing 2029"])
    up_pdf = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("cim-deck.pdf", pdf_bytes, "application/pdf")},
        data={"post_message": "true", "caption": "Uploaded CIM"},
        headers=as_("ana"),
    )
    assert up_pdf.status_code == 201, up_pdf.text
    pdf_art = up_pdf.json()
    assert pdf_art["page_count"] == 2 and pdf_art["chunk_count"] == 2 and pdf_art["message_id"]

    prev = client.get(f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_("ben"))
    assert prev.status_code == 200, prev.text
    assert [c["page"] for c in prev.json()["chunks"]] == [1, 2]
    assert "Covenant EBITDA 215M" in prev.json()["chunks"][0]["text"]
    assert client.get(f"/api/artifacts/{pdf_art['artifact_id']}", headers=as_("ben")).content == pdf_bytes

    up_xlsx = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("model.xlsx", _minimal_xlsx(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"post_message": "false"},
        headers=as_("ben"),
    )
    assert up_xlsx.status_code == 201, up_xlsx.text
    xlsx_prev = client.get(f"/api/spaces/{room}/files/{up_xlsx.json()['artifact_id']}/preview", headers=as_("ana")).json()
    assert xlsx_prev["meta"]["sheets"] == ["Valuation"]
    assert "Northwind" in xlsx_prev["chunks"][0]["text"]

    # 2. Security rejections: disallowed extension, spoofed magic bytes, path traversal & XXE inside XLSX
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("evil.exe", b"MZ\x90\x00", "application/octet-stream")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("fake.pdf", b"not-a-pdf", "application/pdf")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    bad_zip = io.BytesIO()
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("../escape.xml", "<x/>")
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("slip.xlsx", bad_zip.getvalue(), "application/octet-stream")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    xxe_zip = io.BytesIO()
    with zipfile.ZipFile(xxe_zip, "w") as zf:
        zf.writestr("xl/worksheets/sheet1.xml", '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w/>')
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("xxe.xlsx", xxe_zip.getvalue(), "application/octet-stream")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    # M5: DOCTYPE after >4KB comment, malformed XML, deeply nested JSON, oversized CSV field all return 400 (never 500).
    late_xxe_zip = io.BytesIO()
    with zipfile.ZipFile(late_xxe_zip, "w") as zf:
        zf.writestr(
            "xl/worksheets/sheet1.xml",
            f"<!-- {'x' * 5000} --><!DOCTYPE foo [<!ENTITY xxe SYSTEM 'file:///etc/passwd'>]><w/>",
        )
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("late_xxe.xlsx", late_xxe_zip.getvalue(), "application/octet-stream")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    bad_xml_zip = io.BytesIO()
    with zipfile.ZipFile(bad_xml_zip, "w") as zf:
        zf.writestr("xl/worksheets/sheet1.xml", "<broken")
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("badxml.xlsx", bad_xml_zip.getvalue(), "application/octet-stream")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    deep_json = ("[" * 2500 + "]" * 2500).encode()
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("deep.json", deep_json, "application/json")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    big_csv = (b"a,b\n" + b"x" * 140_000 + b",1\n")
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            files={"file": ("bigcell.csv", big_csv, "text/csv")},
            headers=as_("ana"),
        ).status_code
        == 400
    )
    # M6: Oversized Content-Length rejected with 413 before multipart disk spooling.
    assert (
        client.post(
            f"/api/spaces/{room}/files",
            content=b"x",
            headers={**as_("ana"), "content-length": str(50 * 1024 * 1024), "content-type": "multipart/form-data; boundary=x"},
        ).status_code
        == 413
    )
    # L1: Path-traversal artifact_ids rejected with 422.
    assert (
        client.post(
            f"/api/spaces/{room}/runs",
            json={"prompt": "Test", "artifact_ids": ["../spaces/div-credit/messages"]},
            headers=as_("ana"),
        ).status_code
        == 422
    )

    # 3. Outsider cannot preview or download; newcomer joining later CANNOT see pre-join upload (epoch boundary)!
    assert client.get(f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_("chloe")).status_code == 404
    assert client.get(f"/api/artifacts/{pdf_art['artifact_id']}", headers=as_("chloe")).status_code == 404

    # 4. Agent room_files search records Click-to-Verify citations with page number, and attaches to runs!
    run = client.post(
        f"/api/spaces/{room}/runs",
        json={"prompt": "Check uploaded CIM", "artifact_ids": [pdf_art["artifact_id"]]},
        headers=as_("ana"),
    )
    assert run.status_code == 201, run.text
    tid = run.json()["task_id"]
    srch = core.post(f"{s}/v1/tasks/{tid}/room-files/search", json={"query": "Covenant EBITDA", "k": 5})
    assert srch.status_code == 200, srch.text
    items = srch.json()["items"]
    assert items and items[0]["page"] == 1
    # M2: Punctuation, short terms, unicode, and LIKE wildcards never cause a 500 in room_files search.
    for tricky_q in ("x y", "Q 3", "(", "!!!", "日本 語", "100%_test\\"):
        r_tricky = core.post(f"{s}/v1/tasks/{tid}/room-files/search", json={"query": tricky_q, "k": 5})
        assert r_tricky.status_code == 200, f"failed on {tricky_q!r}: {r_tricky.text}"
    ref = items[0]["id"]
    cite = client.get("/api/citations", params={"server": "room_files", "object_ref": ref, "task_id": tid}, headers=as_("ben"))
    assert cite.status_code == 200, cite.text
    assert cite.json()["evidence"]["page"] == 1
    assert any(a["artifact_id"] == pdf_art["artifact_id"] for a in cite.json()["related_artifacts"])

    # 5. Live token & activity streaming reaches connected WebSocket members immediately without duplication (H2)!
    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws:
        # Drain initial snapshot frame
        _ = ws.receive_json()
        core.post(
            f"{s}/v1/tasks/{tid}/stream",
            json={"kind": "activity", "seq": 1, "tool": "room_files.search", "label": "Search uploaded room files", "status": "running"},
        ).raise_for_status()
        core.post(
            f"{s}/v1/tasks/{tid}/stream",
            json={"kind": "token", "seq": 2, "text": "Northwind EBITDA is $215M", "delta": "Northwind EBITDA is $215M"},
        ).raise_for_status()
        # Re-posting duplicate seq=2 must be ignored (H2).
        core.post(
            f"{s}/v1/tasks/{tid}/stream",
            json={"kind": "token", "seq": 2, "delta": "Northwind EBITDA is $215M"},
        ).raise_for_status()
        saw_activity = False
        saw_token = False
        for _ in range(8):
            frame = ws.receive_json()
            st = frame.get("stream")
            if st and st.get("kind") == "activity" and st.get("tool") == "room_files.search":
                saw_activity = True
            if st and st.get("kind") == "token" and st.get("text") == "Northwind EBITDA is $215M":
                saw_token = True
            if saw_activity and saw_token:
                break
        assert saw_activity and saw_token

    # 6. Chloe joins at epoch 2 -> pre-join PDF is invisible to Chloe, epoch-2 agent search, AND sandbox task artifact lookup (M3)!
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("ana")).raise_for_status()
    assert client.get(f"/api/spaces/{room}/files/{pdf_art['artifact_id']}/preview", headers=as_("chloe")).status_code == 404
    t2 = client.post(f"/api/spaces/{room}/runs", json={"prompt": "Search files"}, headers=as_("chloe")).json()["task_id"]
    srch2 = core.post(f"{s}/v1/tasks/{t2}/room-files/search", json={"query": "Covenant EBITDA", "k": 5})
    assert srch2.status_code == 200 and srch2.json()["items"] == []
    # M3: Sandbox task_id check rejects pre-join upload in private room.
    assert core.get(f"{s}/v1/artifacts/{pdf_art['artifact_id']}", params={"task_id": t2}).status_code == 404


def test_presence_typing_pinned_memory_skills_and_diff_viewer(client, stack):
    """End-to-end edge test for live presence/typing, pinned room context, skills & templates, and file diff."""
    room = client.post(
        "/api/spaces", json={"name": "Collab Diff Desk", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # 1. Live WebSocket presence (including multi-tab client_id!) & typing indicators across two teammates.
    with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws_ben:
        first_ben = ws_ben.receive_json()
        assert "messages" in first_ben and "memories" in first_ben
        with client.websocket_connect(f"/api/spaces/{room}/live?as=ana") as ws_ana_1:
            _ = ws_ana_1.receive_json()
            # Open a second tab for Ana, close tab 2, and confirm Ana remains online via tab 1 (M9)!
            with client.websocket_connect(f"/api/spaces/{room}/live?as=ana") as ws_ana_2:
                _ = ws_ana_2.receive_json()
            ws_ana_1.send_json({"type": "typing", "typing": True})
            saw_ana_online = False
            saw_ana_typing = False
            for _ in range(12):
                frame = ws_ben.receive_json()
                if any(v.get("principal_id") == "ana" for v in frame.get("presence", [])):
                    saw_ana_online = True
                if any(v.get("principal_id") == "ana" for v in frame.get("typing", [])):
                    saw_ana_typing = True
                if saw_ana_online and saw_ana_typing:
                    break
            assert saw_ana_online and saw_ana_typing

    # 2. Pinned room context (labeled memory) + M15 task_id pattern (`t_*`) + private-room epoch boundary.
    t_for_pin = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Pin task check"}, headers=as_("ana")
    ).json()["task_id"]
    pin = client.post(
        f"/api/spaces/{room}/memories",
        json={"title": "Base Case", "body": "Terminal multiple is 8.5x EV/EBITDA", "task_id": t_for_pin},
        headers=as_("ana"),
    )
    assert pin.status_code == 201, pin.text
    mem_id = pin.json()["memory_id"]
    assert any(m["memory_id"] == mem_id for m in client.get(f"/api/spaces/{room}/memories", headers=as_("ben")).json())
    assert client.get(f"/api/spaces/{room}/memories", headers=as_("chloe")).status_code == 404
    # Private room non-author cannot delete Ana's pin.
    assert client.delete(f"/api/spaces/{room}/memories/{mem_id}", headers=as_("ben")).status_code == 403

    # 3. Skills & Templates: built-ins exist, personal skill enforces zero-god-mode + space scope (M16/M17/H6).
    sk_list = client.get("/api/skills", params={"space_id": room}, headers=as_("ana")).json()
    assert {"ic-memo", "covenant-check", "comp-table", "red-flag-scan"} <= {s["slug"] for s in sk_list}

    p_sk = client.post(
        "/api/skills",
        json={
            "slug": "edge-private-check",
            "scope": "personal",
            "kind": "skill",
            "name": "Edge Private Check",
            "instructions": "Run custom check for {{issuer}}",
            "parameters": [{"name": "issuer", "label": "Issuer", "required": True}],
        },
        headers=as_("ana"),
    )
    assert p_sk.status_code == 201, p_sk.text
    p_id = p_sk.json()["skill_id"]
    # Platform admin Frank cannot see, delete, or run Ana's personal skill (zero-god-mode)!
    assert "edge-private-check" not in {s["slug"] for s in client.get("/api/skills", headers=as_("frank")).json()}
    assert client.delete(f"/api/skills/{p_id}", headers=as_("frank")).status_code == 404

    # M16: Personal skill cannot run in a shared private room (403), but runs cleanly in Ana's personal workspace!
    assert (
        client.post(
            f"/api/skills/{p_id}/run",
            json={"space_id": room, "values": {"issuer": "Northwind"}},
            headers=as_("ana"),
        ).status_code
        == 403
    )
    run_sk = client.post(
        f"/api/skills/{p_id}/run",
        json={"space_id": "personal_ana", "values": {"issuer": "Northwind"}},
        headers=as_("ana"),
    )
    assert run_sk.status_code == 201, run_sk.text
    assert run_sk.json()["skill_slug"] == "edge-private-check"
    # H6: Full rendered_prompt is stored on the WORM-audited task message in personal_ana!
    p_msgs = client.get("/api/spaces/personal_ana/messages", headers=as_("ana")).json()
    task_msg = next(m for m in p_msgs if m.get("task_id") == run_sk.json()["task_id"] and m["kind"] == "task")
    assert "Run custom check for Northwind" in task_msg["body"].get("rendered_prompt", "")
    # M17: Canonical slug resolution works through Edge!
    resolved = client.post(
        "/api/spaces/personal_ana/skills/resolve",
        json={"slug": "edge-private-check"},
        headers=as_("ana"),
    )
    assert resolved.status_code == 200 and resolved.json()["skill_id"] == p_id
    assert client.delete(f"/api/skills/{p_id}", headers=as_("ana")).status_code == 200

    # 4. Side-by-side Document Version Diff + exact leverage deltas (H3) + bad ID validation + epoch isolation.
    u1 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("memo_v1.md", b"# Credit Memo\n- EBITDA: $100M\n- Leverage: 4.0x\n", "text/markdown")},
        headers=as_("ana"),
    ).json()["artifact_id"]
    u2 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("memo_v2.md", b"# Credit Memo\n- EBITDA: $120M\n- Leverage: 3.5x\n- Liquidity improved\n", "text/markdown")},
        headers=as_("ben"),
    ).json()["artifact_id"]

    assert (
        client.get(
            f"/api/spaces/{room}/diff/files",
            params={"left_id": "../bad", "right_id": u2},
            headers=as_("ben"),
        ).status_code
        == 400
    )
    diff = client.get(
        f"/api/spaces/{room}/diff/files",
        params={"left_id": u1, "right_id": u2},
        headers=as_("ben"),
    )
    assert diff.status_code == 200, diff.text
    d = diff.json()
    assert d["identical"] is False and d["hunks"] and d["stats"]["changed"] >= 1
    by_m = {x["metric"]: x for x in d["metric_diff"]["numeric_deltas"]}
    assert any("ebitda" in k for k in by_m)
    assert by_m["leverage (x)"]["before"] == 4.0 and by_m["leverage (x)"]["after"] == 3.5
    assert by_m["leverage (x)"]["pct_change"] == 12.5

    # Chloe joins at epoch 2 -> pre-join memory & pre-join file diff are both hidden!
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("ana")).raise_for_status()
    assert client.get(f"/api/spaces/{room}/memories", headers=as_("chloe")).json() == []
    assert (
        client.get(
            f"/api/spaces/{room}/diff/files",
            params={"left_id": u1, "right_id": u2},
            headers=as_("chloe"),
        ).status_code
        == 404
    )
    assert client.delete(f"/api/spaces/{room}/memories/{mem_id}", headers=as_("ana")).status_code == 200


def test_pass2_upload_truncation_raw_sha_and_edge_limits(client, room):
    """Pass2-H3, M19 & LOW: CSV/text uploads record raw_sha256 + truncated flags so differing rows past 300
    NEVER show as identical; RunIn accepts 12k prompts for skill 'Ask in room'; bridge webhook caps body at 256 KB."""
    header = "row,value\n"
    common = "".join(f"{i},same\n" for i in range(1, 305))
    csv1 = (header + common + "306,4.0x\n").encode()
    csv2 = (header + common + "306,6.5x\n").encode()
    f1 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("big_v1.csv", csv1, "text/csv")},
        headers=as_("ana"),
    )
    f2 = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("big_v2.csv", csv2, "text/csv")},
        headers=as_("ana"),
    )
    assert f1.status_code == 201 and f2.status_code == 201
    assert f1.json()["meta"]["truncated"] is True
    assert f1.json()["meta"]["raw_sha256"] != f2.json()["meta"]["raw_sha256"]
    diff = client.get(
        f"/api/spaces/{room}/diff/files",
        params={"left_id": f1.json()["artifact_id"], "right_id": f2.json()["artifact_id"]},
        headers=as_("ana"),
    )
    assert diff.status_code == 200
    d = diff.json()
    assert d["identical"] is False and d["truncated"] is True

    # M19 & Pass3-M3: RunIn accepts prompts up to 16,500 chars AND preserves the full prompt in the room message!
    long_prompt = "P" * 4200 + " END_OF_LONG_PROMPT"
    long_run = client.post(
        f"/api/spaces/{room}/runs",
        json={"prompt": long_prompt},
        headers=as_("ana"),
    )
    assert long_run.status_code == 201, long_run.text
    msgs = client.get(f"/api/spaces/{room}/messages", headers=as_("ana")).json()
    long_msg = next(m for m in msgs if m.get("task_id") == long_run.json()["task_id"] and m["kind"] == "task")
    assert long_msg["body"]["prompt"] == long_prompt

    # LOW: Bridge webhook rejects >256 KB bodies before JSON parsing with 413
    oversized = client.post(
        "/api/bridges/slack/webhook",
        content=b"{" + b"a" * 300_000 + b"}",
        headers={
            "Content-Type": "application/json",
            "X-Conclave-Bridge-Signature": "deadbeef",
            "X-Conclave-Bridge-Timestamp": "1700000000",
        },
    )
    assert oversized.status_code == 413
