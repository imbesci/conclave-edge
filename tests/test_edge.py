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
