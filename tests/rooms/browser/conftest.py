from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile

import httpx
import psycopg
import pytest

from tests.browser_driver import ChromeSession, free_port, require_chrome
from tests.conftest import Served
from tests.helpers import as_user, create_room, minimal_xlsx
from tests.rooms.browser.helpers import (
    PG_BASE,
    TEST_DB,
    TEST_DB_URL,
    WEB_DIST,
    _large_60_section_text,
    _make_fake_agents,
    _start_service_proc,
)


@pytest.fixture(scope="module")
def env():
    require_chrome()

    with psycopg.connect(f"{PG_BASE}/postgres", autocommit=True) as conn:
        conn.execute(f"drop database if exists {TEST_DB} with (force)")
        conn.execute(f"create database {TEST_DB}")

    art_dir = tempfile.mkdtemp(prefix="conclave-ui-wf-art-")
    broker_dir = tempfile.mkdtemp(prefix="conclave-ui-wf-broker-")
    token = "ui-workflows-secret"

    from conclave_db import apply_migrations

    apply_migrations(TEST_DB_URL)
    with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
        conn.execute(
            "update feature_flag set default_enabled = true where feature_key = 'verification.answers'"
        )

    p_port, s_port, e_port = free_port(), free_port(), free_port()
    p_url, s_url, e_url = (
        f"http://127.0.0.1:{p_port}",
        f"http://127.0.0.1:{s_port}",
        f"http://127.0.0.1:{e_port}",
    )
    core_hdr = {"Authorization": f"Bearer {token}", "X-Conclave-Service": "core:conclave-core"}
    agent_hdr = {"Authorization": f"Bearer {token}", "X-Conclave-Service": "agents:conclave-agents-worker"}
    agents_srv = Served(_make_fake_agents(s_url, core_hdr), "ui-wf-agents", session_scoped=True)

    sub_env = {
        **os.environ,
        "CONCLAVE_APP_DB_URL": TEST_DB_URL,
        "CONCLAVE_SERVICE_AUTH": "static",
        "CONCLAVE_SERVICE_TOKEN": token,
        "CONCLAVE_BROKER_KEY_FILE": os.path.join(broker_dir, "broker.pem"),
        "CONCLAVE_ARTIFACT_BASE": f"file://{art_dir}",
        "CONCLAVE_EDGE_AUTH": "dev",
        "CONCLAVE_EDGE_DEV_AUTH_OK": "1",
        "CONCLAVE_LIVE_INTERVAL": "0.2",
        "CONCLAVE_WEB_DIR": str(WEB_DIST),
        "CONCLAVE_POLICY_URL": p_url,
        "CONCLAVE_SESSION_URL": s_url,
        "CONCLAVE_AGENTS_URL": agents_srv.url,
    }

    procs: list[subprocess.Popen] = [
        _start_service_proc("policy_svc.app:app", p_port, sub_env),
        _start_service_proc("session_svc.app:app", s_port, sub_env),
        _start_service_proc("edge_api.app:app", e_port, sub_env),
    ]
    core = httpx.Client(headers=core_hdr, timeout=30)
    agent_client = httpx.Client(headers=agent_hdr, timeout=30)
    edge = httpx.Client(base_url=e_url, timeout=30)
    ana = as_user("ana")

    try:
        for g in ["research", "credit"]:
            core.post(f"{s_url}/v1/groups", json={"group_id": g, "display_name": g}).raise_for_status()
        for pid, name in [("ana", "Ana Reyes"), ("ben", "Ben Okafor")]:
            core.post(
                f"{s_url}/v1/principals",
                json={
                    "principal_id": pid,
                    "display_name": name,
                    "barrier": "public",
                    "groups": ["research", "credit"],
                },
            ).raise_for_status()
        core.post(
            f"{s_url}/v1/agent-definitions",
            json={
                "role": "lead",
                "version": 9,
                "tools": [
                    "store1.*",
                    "room_files.*",
                    "artifacts.*",
                    "scenarios.*",
                    "sandbox.*",
                    "actions.email_send",
                ],
            },
        ).raise_for_status()
        core.post(
            f"{s_url}/v1/agent-definitions",
            json={"role": "analyst", "version": 8, "tools": ["sandbox.*", "artifacts.*", "scenarios.*"]},
        ).raise_for_status()

        deal_id = create_room(
            edge,
            "ana",
            "Project Falcon — Northwind Senior Secured Credit Facility Restructuring 2026",
            ["ben"],
        )
        edge.put(
            f"/api/spaces/{deal_id}/verification-setting", headers=ana, json={"mode": "required"}
        ).raise_for_status()
        off_id = create_room(edge, "ana", "Credit Research Desk", ["ben"])

        two_sheet_xlsx = minimal_xlsx(
            {
                "Cover": [["Northwind Model Cover"], ["Prepared for IC"]],
                "Summary": [["Metric", None, None, None, "Q4"], ["Revenue ($m)", None, None, None, 125]],
            }
        )
        xlsx_id = edge.post(
            f"/api/spaces/{deal_id}/files",
            headers=ana,
            files={
                "file": (
                    "Northwind_Model_2Sheet.xlsx",
                    two_sheet_xlsx,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
            data={"post_message": "false"},
        ).json()["artifact_id"]
        bigtxt_id = edge.post(
            f"/api/spaces/{deal_id}/files",
            headers=ana,
            files={"file": ("Northwind_Indenture_60sec.txt", _large_60_section_text(), "text/plain")},
            data={"post_message": "false"},
        ).json()["artifact_id"]

        t_md = core.post(
            f"{s_url}/v1/tasks", json={"space_id": deal_id, "requested_by": "ana", "agent_role": "lead"}
        ).json()["task_id"]
        md_v1_id = agent_client.post(
            f"{s_url}/v1/tasks/{t_md}/artifacts",
            json={
                "render_mode": "markdown",
                "title": "Northwind Thesis",
                "name": "thesis.md",
                "content": "# Thesis v1\n\nLeverage 4.0x.\n",
            },
        ).json()["artifact_id"]
        edge.post(
            f"/api/spaces/{deal_id}/artifacts/{md_v1_id}/edits",
            headers=ana,
            json={"content": "# Thesis v2\n\nLeverage 3.9x.\n", "note": "v2 update"},
        ).raise_for_status()
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute("update task set status = 'done' where task_id = %s", (t_md,))

        tmpl = edge.get("/api/scenarios/templates", headers=ana).json()[0]
        tmpl_id = tmpl.get("template_id") or tmpl["id"]
        sc_id = edge.post(
            f"/api/spaces/{deal_id}/scenarios",
            headers=ana,
            json={"template_id": tmpl_id, "title": "Northwind Rate Shock"},
        ).json()["scenario_id"]
        mon_id = edge.post(
            f"/api/spaces/{deal_id}/monitors",
            headers=ana,
            json={
                "name": "Northwind Leverage Monitor",
                "subjects": ["Northwind Logistics"],
                "figures": [{"name": "Net leverage", "note": "x EBITDA"}],
                "conditions": [
                    {
                        "type": "above",
                        "subject": "Northwind Logistics",
                        "figure": "Net leverage",
                        "limit": "4.5x",
                    }
                ],
                "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
            },
        ).json()["monitor_id"]

        email_args = {
            "to": ["ic@client.example"],
            "subject": "Northwind Q4",
            "body": "Northwind EBITDA is $85.0m and 2027 capex is $99.5m.",
        }
        email_canon = {
            "to": sorted(set(email_args["to"])),
            "subject": email_args["subject"],
            "body": email_args["body"],
        }
        email_digest = (
            "sha256:"
            + hashlib.sha256(
                json.dumps(email_canon, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest()
        )
        t_send = core.post(
            f"{s_url}/v1/tasks", json={"space_id": deal_id, "requested_by": "ben", "agent_role": "lead"}
        ).json()["task_id"]
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute(
                """insert into approval (approval_id, task_id, approver, tool, args_digest, status, summary, stages, current_stage, expires_at)
                   values ('apr_chk_1', %s, 'ben', 'actions.email_send', %s, 'pending', %s::jsonb, %s::jsonb, 0, now() + interval '2 days')""",
                (
                    t_send,
                    email_digest,
                    json.dumps({"action": "Send email", "args": email_args}),
                    json.dumps([{"role": "peer", "status": "pending"}]),
                ),
            )
            conn.execute(
                """insert into content_check
                     (check_id, subject_kind, subject_id, space_id, epoch, label_ids, content_sha256,
                      root_task_id, requested_by, required, status, current, claims_total, claims_passed, finished_at)
                   values ('chk_apr_p', 'approval', 'apr_chk_1', %s, 1, '{}', %s, %s, 'ben', true, 'done', true, 1, 0, now())""",
                (deal_id, email_digest, t_send),
            )
            conn.execute(
                """insert into content_claim
                     (check_id, n, start_at, end_at, kind, text, context, verdict, method, evidence, calculations, note)
                   values ('chk_apr_p', 1, 0, 22, 'sentence', '2027 capex is $99.5m.', '', 'unsupported', 'rule', '[]'::jsonb, '[]'::jsonb, 'Not found in sources.')"""
            )
        core.post(
            f"{s_url}/v1/spaces/{deal_id}/messages",
            json={
                "author": "agent:lead",
                "kind": "approval",
                "task_id": t_send,
                "body": {
                    "approval_id": "apr_chk_1",
                    "tool": "actions.email_send",
                    "approver": "ben",
                    "status": "pending",
                    "summary": {"action": "Send email", "args": email_args},
                },
            },
        ).raise_for_status()

        edge.post(
            f"/api/spaces/{deal_id}/send",
            headers=ana,
            json={"text": "Quick human teammate note in deal room", "to": "people"},
        ).raise_for_status()

        root_msg_id = edge.post(
            f"/api/spaces/{off_id}/send",
            headers=ana,
            json={"text": "Thread root for review check", "to": "people"},
        ).json()["message"]["message_id"]
        t_thr = core.post(
            f"{s_url}/v1/tasks",
            json={
                "space_id": off_id,
                "requested_by": "ana",
                "agent_role": "analyst",
                "thread_root_id": root_msg_id,
                "check_answer": True,
            },
        ).json()["task_id"]
        sc_thr = edge.post(
            f"/api/spaces/{off_id}/scenarios",
            headers=ana,
            json={"template_id": tmpl_id, "title": "Thread Calc", "post_message": False},
        ).json()["scenario_id"]
        core.post(
            f"{s_url}/v1/spaces/{off_id}/messages",
            json={
                "author": "ana",
                "kind": "task",
                "task_id": t_thr,
                "thread_root_id": root_msg_id,
                "body": {"text": "Run Python analysis in thread"},
            },
        ).raise_for_status()
        thr_text = "Thread EBITDA is $85.0m and unverified debt is $500.0m."
        thr_reply_id = core.post(
            f"{s_url}/v1/spaces/{off_id}/messages",
            json={
                "author": "agent:analyst",
                "kind": "agent",
                "task_id": t_thr,
                "thread_root_id": root_msg_id,
                "body": {
                    "text": thr_text,
                    "artifacts": [
                        {
                            "artifact_id": sc_thr,
                            "name": "thread-calc.scenario.json",
                            "title": "Thread Calc",
                            "kind": "scenario",
                            "render_mode": "scenario",
                            "version": 1,
                        }
                    ],
                },
            },
        ).json()["message_id"]
        thr_digest = "sha256:" + hashlib.sha256(thr_text.encode("utf-8", "surrogatepass")).hexdigest()
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute(
                """insert into content_check
                     (check_id, subject_kind, subject_id, space_id, epoch, label_ids, content_sha256,
                      root_task_id, requested_by, required, status, current, claims_total, claims_passed, finished_at)
                   values ('chk_thr_p', 'message', %s, %s, 1, '{}', %s, %s, 'ana', false, 'done', true, 2, 1, now())""",
                (thr_reply_id, off_id, thr_digest, t_thr),
            )
            conn.execute(
                """insert into content_claim
                     (check_id, n, start_at, end_at, kind, text, context, verdict, method, evidence, calculations, note)
                   values
                     ('chk_thr_p', 1, 0, 23, 'sentence', 'Thread EBITDA is $85.0m', '', 'supported', 'rule', '[]'::jsonb, '[]'::jsonb, 'ok'),
                     ('chk_thr_p', 2, 24, 55, 'sentence', 'unverified debt is $500.0m.', '', 'unsupported', 'rule', '[]'::jsonb, '[]'::jsonb, 'Not in sources.')"""
            )
            conn.execute("update task set status = 'done' where task_id = %s", (t_thr,))

        grid_id = edge.post(
            f"/api/spaces/{deal_id}/grids",
            headers=ana,
            json={
                "title": "Northwind Check Grid",
                "artifact_ids": [xlsx_id, bigtxt_id],
                "questions": [
                    {"title": "Q4 Revenue", "question": "Q4 revenue?", "answer_type": "number", "unit": "$m"},
                    {"title": "Cure Clause", "question": "Equity cure limit?", "answer_type": "text"},
                ],
            },
        ).json()["grid_id"]
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.row_factory = psycopg.rows.dict_row
            r_map = {
                r["artifact_id"]: r["row_id"]
                for r in conn.execute(
                    "select row_id, artifact_id from grid_row where grid_id = %s", (grid_id,)
                ).fetchall()
            }
            c_map = {
                c["title"]: c["column_id"]
                for c in conn.execute(
                    "select column_id, title from grid_column where grid_id = %s", (grid_id,)
                ).fetchall()
            }
            for aid, ctitle, disp, val, ev in [
                (
                    xlsx_id,
                    "Q4 Revenue",
                    "$125m",
                    125.0,
                    [
                        {
                            "server": "room_files",
                            "object_ref": xlsx_id,
                            "artifact_id": xlsx_id,
                            "sheet": "Summary",
                            "cell": "E2",
                            "quote": "125",
                        }
                    ],
                ),
                (
                    bigtxt_id,
                    "Cure Clause",
                    "Capped at $25.0m",
                    "Capped at $25.0m",
                    [
                        {
                            "server": "room_files",
                            "object_ref": bigtxt_id,
                            "artifact_id": bigtxt_id,
                            "quote": "EBITDA Covenant Cure Clause 7.14",
                        }
                    ],
                ),
            ]:
                rid, cid = r_map[aid], c_map[ctitle]
                ans_id = f"ga_{rid[-5:]}_{cid[-5:]}"
                conn.execute(
                    """insert into grid_answer (answer_id, grid_id, row_id, column_id, space_id, epoch, label_ids, attempt, kind, question, stated, value, display, confidence, reasons, evidence, created_by)
                       values (%s, %s, %s, %s, %s, 1, '{}', 1, 'agent', %s, true, %s::jsonb, %s, 'high', '{}', %s::jsonb, 'ana')""",
                    (ans_id, grid_id, rid, cid, deal_id, ctitle, json.dumps(val), disp, json.dumps(ev)),
                )
                conn.execute(
                    "update grid_cell set state = 'answered', answer_id = %s where row_id = %s and column_id = %s",
                    (ans_id, rid, cid),
                )

        with ChromeSession(
            e_url,
            width=1440,
            height=900,
            extra_args=("--no-first-run", "--no-default-browser-check"),
        ) as chrome:
            chrome.set_viewport(1440, 900, scale=2)
            chrome.wait_for("window.location.origin.startsWith('http') && document.readyState === 'complete'")
            chrome.eval(
                "localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave-theme', 'light');"
            )

            yield {
                "edge_url": e_url,
                "s_url": s_url,
                "core": core,
                "edge": edge,
                "db_url": TEST_DB_URL,
                "chrome": chrome,
                "deal_id": deal_id,
                "off_id": off_id,
                "grid_id": grid_id,
                "xlsx_id": xlsx_id,
                "bigtxt_id": bigtxt_id,
                "md_v1_id": md_v1_id,
                "sc_id": sc_id,
                "mon_id": mon_id,
            }
    finally:
        agents_srv.stop()
        for proc in procs:
            proc.terminate()
        for proc in procs:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        core.close()
        agent_client.close()
        edge.close()
        shutil.rmtree(art_dir, ignore_errors=True)
        shutil.rmtree(broker_dir, ignore_errors=True)
        with psycopg.connect(f"{PG_BASE}/postgres", autocommit=True) as conn:
            conn.execute(f"drop database if exists {TEST_DB} with (force)")
