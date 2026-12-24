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

    r_au = client.get("/api/audit/events", params={"q": secret_claim}, headers=_as("elena"))
    assert r_au.status_code == 200
    assert r_au.json()["events"] == []
    assert secret_claim not in r_au.text
    assert secret_quote not in r_au.text

    r_all = client.get("/api/audit/events", params={"limit": 250}, headers=_as("elena"))
    assert r_all.status_code == 200
    assert secret_claim not in r_all.text
    assert secret_quote not in r_all.text
