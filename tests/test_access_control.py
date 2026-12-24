"""End-to-end access control tests through edge-api against real conclave-core and Postgres."""

from __future__ import annotations

import os
import uuid

import psycopg
from psycopg.rows import dict_row


def _tag() -> str:
    return uuid.uuid4().hex[:6]


def _as(user: str) -> dict[str, str]:
    return {"x-conclave-user": user}


def _db_conn():
    return psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], row_factory=dict_row)


def test_expired_wall_crossing_and_deactivated_account_blocked_through_edge(stack, client):
    t = _tag()
    core = stack["core"]
    session = stack["session"]

    room = core.post(
        f"{session}/v1/spaces",
        json={"kind": "private", "name": f"EdgeWC {t}", "created_by": "ana", "members": ["ana"]},
    ).json()["space_id"]

    # Approve wall-crossing for Dana (private barrier) into Ana's public-barrier room
    wc_id = core.post(
        f"{session}/v1/wall-crossings",
        json={
            "principal_id": "dana",
            "space_id": room,
            "requested_by": "ana",
            "purpose": "deal",
            "duration_hours": 1,
        },
    ).json()["crossing_id"]
    core.post(
        f"{session}/v1/wall-crossings/{wc_id}/decide",
        json={"approver": "elena", "allow": True, "auto_join": True},
    ).raise_for_status()

    art = core.post(
        f"{session}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": f"file:///tmp/ewc_{t}.txt",
            "name": f"ewc_{t}.txt",
            "kind": "text",
            "size_bytes": 50,
            "chunks": [{"ord": 0, "text": f"EDGE_WC_SECRET_{t}"}],
        },
    ).json()["artifact_id"]
    grid_id = core.post(
        f"{session}/v1/spaces/{room}/grids",
        json={
            "created_by": "ana",
            "title": f"EdgeWC Grid {t}",
            "questions": [{"title": "Q", "question": "Q?", "answer_type": "text"}],
            "artifact_ids": [art],
        },
    ).json()["grid_id"]
    core.post(f"{session}/v1/grids/{grid_id}/stop", json={"actor": "ana"}).raise_for_status()

    with _db_conn() as conn:
        conn.execute(
            "update wall_crossing set expires_at = now() - interval '1 hour' where crossing_id = %s",
            (wc_id,),
        )
        conn.commit()

    assert client.get(f"/api/spaces/{room}", headers=_as("dana")).status_code == 404
    assert client.get(f"/api/grids/{grid_id}", headers=_as("dana")).status_code == 404
    assert client.get(f"/api/grids/{grid_id}/rows", headers=_as("dana")).status_code == 404
    assert client.get(f"/api/spaces/{room}/files", headers=_as("dana")).status_code == 404
    assert client.get(f"/api/spaces/{room}/artifacts", headers=_as("dana")).status_code == 404

    # Deactivated account is immediately refused on /api/me, /api/people, /api/models, templates, and room routes
    deact = f"deact_u_{t}"
    core.post(
        f"{session}/v1/principals",
        json={"principal_id": deact, "display_name": "Deact User", "barrier": "public", "groups": ["credit"]},
    ).raise_for_status()
    room2 = core.post(
        f"{session}/v1/spaces",
        json={"kind": "private", "name": f"DeactRoom {t}", "created_by": deact, "members": [deact]},
    ).json()["space_id"]
    art2 = core.post(
        f"{session}/v1/spaces/{room2}/uploads",
        json={
            "uploaded_by": deact,
            "uri": f"file:///tmp/deact_{t}.txt",
            "name": f"deact_{t}.txt",
            "kind": "text",
            "size_bytes": 20,
            "chunks": [{"ord": 0, "text": "hello"}],
        },
    ).json()["artifact_id"]
    grid2 = core.post(
        f"{session}/v1/spaces/{room2}/grids",
        json={
            "created_by": deact,
            "title": f"Deact Grid {t}",
            "questions": [{"title": "Q", "question": "Q?", "answer_type": "text"}],
            "artifact_ids": [art2],
        },
    ).json()["grid_id"]
    core.post(f"{session}/v1/grids/{grid2}/stop", json={"actor": deact}).raise_for_status()

    with _db_conn() as conn:
        conn.execute("update principal set active = false where principal_id = %s", (deact,))
        conn.commit()

    assert client.get("/api/me", headers=_as(deact)).status_code == 403
    assert client.get("/api/people", headers=_as(deact)).status_code == 403
    assert client.get("/api/models", headers=_as(deact)).status_code == 403
    assert client.get("/api/scenarios/templates", headers=_as(deact)).status_code == 403
    assert client.get(f"/api/spaces/{room2}", headers=_as(deact)).status_code == 403
    assert client.get(f"/api/grids/{grid2}", headers=_as(deact)).status_code == 403


def test_prejoin_thread_reply_hidden_via_single_message_endpoint(stack, client):
    t = _tag()
    core = stack["core"]
    session = stack["session"]

    room = core.post(
        f"{session}/v1/spaces",
        json={"kind": "private", "name": f"EdgeThread {t}", "created_by": "ana", "members": ["ana"]},
    ).json()["space_id"]
    m1 = core.post(
        f"{session}/v1/spaces/{room}/messages",
        json={"author": "ana", "kind": "chat", "body": {"text": f"Epoch 1 root {t}"}},
    ).json()["message_id"]
    core.post(f"{session}/v1/spaces/{room}/members", json={"principal_id": "ben", "added_by": "ana"}).raise_for_status()
    secret_reply = f"EDGE_PREJOIN_THREAD_SECRET_{t}"
    m2 = core.post(
        f"{session}/v1/spaces/{room}/messages",
        json={"author": "ana", "kind": "chat", "body": {"text": secret_reply}, "thread_root_id": m1},
    ).json()["message_id"]

    assert client.get(f"/api/spaces/{room}/messages", params={"thread_root_id": m1}, headers=_as("ben")).status_code == 404
    r = client.get(f"/api/spaces/{room}/messages/{m2}", headers=_as("ben"))
    assert r.status_code in (403, 404), (
        f"GET /api/spaces/{{room}}/messages/{{m2}} leaked pre-join thread reply to late joiner Ben: "
        f"status={r.status_code}, body={r.text}"
    )
    assert client.get(f"/api/spaces/{room}/messages/{m2}", headers=_as("ana")).status_code == 200


def test_compliance_admin_audit_events_redacts_personal_claims(stack, client):
    import json

    t = _tag()
    core = stack["core"]
    session = stack["session"]

    ps = core.post(
        f"{session}/v1/spaces",
        json={"kind": "personal", "name": f"Ana Personal {t}", "created_by": "ana"},
    ).json()["space_id"]
    tid = core.post(
        f"{session}/v1/tasks",
        json={"space_id": ps, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]

    secret_claim = f"EDGE_PERSONAL_EMAIL_CLAIM_{t}"
    secret_quote = f"EDGE_PERSONAL_SOURCE_QUOTE_{t}"
    appr_id = f"apr_e_{t}"
    chk_id = f"chk_e_{t}"

    from session_svc.approval_engine import _args_digest
    from session_svc.config_common import canonical_tool_args

    email_args = {"to": "ext@example.com", "subject": "Private", "body": secret_claim}
    digest = _args_digest(canonical_tool_args("actions.email_send", email_args))

    with _db_conn() as conn:
        conn.execute(
            """insert into approval
                 (approval_id, task_id, approver, tool, args_digest, summary, status, stages, current_stage)
               values (%s, %s, 'ana', 'actions.email_send', %s, %s, 'pending', %s, 0)""",
            (
                appr_id,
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
            (chk_id, appr_id, ps, digest),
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
        conn.commit()

    try:
        r_au = client.get("/api/audit/events", params={"q": secret_claim}, headers=_as("elena"))
        assert r_au.status_code == 200
        assert r_au.json()["events"] == []
        assert secret_claim not in r_au.text
        assert secret_quote not in r_au.text

        r_all = client.get("/api/audit/events", params={"limit": 250}, headers=_as("elena"))
        assert r_all.status_code == 200
        assert secret_claim not in r_all.text
        assert secret_quote not in r_all.text
    finally:
        with _db_conn() as conn:
            conn.execute("update approval set status = 'cancelled' where approval_id = %s", (appr_id,))
            conn.execute("update task set status = 'cancelled' where task_id = %s", (tid,))
            conn.commit()


def test_send_to_people_attachments_do_not_leak_restricted_or_prejoin_metadata(stack, client):
    import json

    t = _tag()
    core = stack["core"]
    session = stack["session"]
    policy = stack["policy"]

    # Create an isolated division space (ana has deal-falcon, ben does NOT) without mutating shared div-credit
    div_space = core.post(
        f"{session}/v1/spaces",
        json={
            "kind": "division",
            "name": f"DivAttach {t}",
            "created_by": "ana",
            "admission": [["credit"]],
            "members": ["ana", "ben"],
        },
    ).json()["space_id"]
    lbl_falcon = core.post(
        f"{policy}/v1/labels:intern", json={"all_of": ["credit", "deal-falcon"], "any_of": []}
    ).json()["label_id"]

    # (a) Restricted-label artifact in division space
    secret_name = f"CONFIDENTIAL_FALCON_TERM_SHEET_{t}.txt"
    art_sec = core.post(
        f"{session}/v1/spaces/{div_space}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": f"file:///tmp/{secret_name}",
            "name": secret_name,
            "kind": "text",
            "size_bytes": 1234,
            "chunks": [{"ord": 0, "text": "Deal Falcon terms"}],
            "post_message": False,
        },
    ).json()["artifact_id"]
    with _db_conn() as conn:
        conn.execute("update artifact set label_ids = %s where artifact_id = %s", ([lbl_falcon], art_sec))
        conn.commit()

    assert client.get(f"/api/spaces/{div_space}/artifacts/{art_sec}", headers=_as("ben")).status_code in (403, 404)

    r_send = client.post(
        f"/api/spaces/{div_space}/send",
        headers=_as("ana"),
        json={"text": f"Check this {t}", "to": "people", "artifact_ids": [art_sec]},
    )
    r_send.raise_for_status()

    ben_msgs = client.get(f"/api/spaces/{div_space}/messages", headers=_as("ben")).json()
    ana_msgs = client.get(f"/api/spaces/{div_space}/messages", headers=_as("ana")).json()
    assert secret_name not in json.dumps(ben_msgs)
    assert secret_name in json.dumps(ana_msgs)

    # (b) Pre-join artifact in a private room
    room = core.post(
        f"{session}/v1/spaces",
        json={"kind": "private", "name": f"PrivAttach {t}", "created_by": "ana", "members": ["ana"]},
    ).json()["space_id"]
    prejoin_name = f"PREJOIN_SECRET_MODEL_{t}.txt"
    art_pj = core.post(
        f"{session}/v1/spaces/{room}/uploads",
        json={
            "uploaded_by": "ana",
            "uri": f"file:///tmp/{prejoin_name}",
            "name": prejoin_name,
            "kind": "text",
            "size_bytes": 4567,
            "chunks": [{"ord": 0, "text": "Pre-join valuation"}],
        },
    ).json()["artifact_id"]
    core.post(f"{session}/v1/spaces/{room}/members", json={"principal_id": "ben", "added_by": "ana"}).raise_for_status()
    assert client.get(f"/api/spaces/{room}/artifacts/{art_pj}", headers=_as("ben")).status_code in (403, 404)

    # Pre-send /address warns Ana that Ben won't see the message, while Ben probing gets 404.
    addr_ana = client.post(
        f"/api/spaces/{room}/address",
        headers=_as("ana"),
        json={"text": "", "to": "people", "artifact_ids": [art_pj]},
    )
    assert addr_ana.status_code == 200, addr_ana.text
    assert [p["principal_id"] for p in addr_ana.json()["hidden_from"]] == ["ben"]
    assert "won't see this message" in addr_ana.json()["attachment_notice"]
    assert (
        client.post(
            f"/api/spaces/{room}/address",
            headers=_as("ben"),
            json={"text": "", "to": "people", "artifact_ids": [art_pj]},
        ).status_code
        == 404
    )

    client.post(
        f"/api/spaces/{room}/send",
        headers=_as("ana"),
        json={"text": f"Attached {t}", "to": "people", "artifact_ids": [art_pj]},
    ).raise_for_status()

    ben_priv_msgs = client.get(f"/api/spaces/{room}/messages", headers=_as("ben")).json()
    ana_priv_msgs = client.get(f"/api/spaces/{room}/messages", headers=_as("ana")).json()
    assert prejoin_name not in json.dumps(ben_priv_msgs)
    assert prejoin_name in json.dumps(ana_priv_msgs)
