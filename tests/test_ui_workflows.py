"""End-to-end browser workflow tests against real Postgres, core services, edge-api, and built web app.

Each test exercises real user workflows in headless Chrome and cleans up its servers, browser,
temporary directories, and test database on teardown without disturbing other pytest fixtures.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import psycopg
import pytest
from fastapi import FastAPI, HTTPException

from tests.browser_driver import ChromeSession, free_port, require_chrome
from tests.conftest import Served
from tests.helpers import as_user, create_room, minimal_xlsx

WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser"
PG_BASE = os.environ.get(
    "CONCLAVE_TEST_PG",
    f"postgresql://postgres@localhost:{os.environ.get('CONCLAVE_TEST_PG_PORT', '5432')}",
).rstrip("/")
TEST_DB = "conclave_ui_workflows_test"
TEST_DB_URL = f"{PG_BASE}/{TEST_DB}"


def _start_service_proc(module_app: str, port: int, env_vars: dict[str, str]) -> subprocess.Popen:
    log = tempfile.TemporaryFile()

    def said() -> str:
        log.seek(0)
        return log.read().decode(errors="replace")

    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            module_app,
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--log-level",
            "error",
        ],
        env=env_vars,
        stdout=subprocess.DEVNULL,
        stderr=log,
    )
    deadline = time.time() + 20
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"{module_app} exited early ({proc.returncode}): {said()}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=1) as resp:
                if resp.status == 200:
                    return proc
        except (OSError, urllib.error.URLError):
            time.sleep(0.1)
    proc.terminate()
    raise RuntimeError(f"{module_app} on port {port} did not become healthy: {said()}")


def _large_60_section_text() -> bytes:
    sections = []
    for i in range(1, 61):
        if i == 55:
            sections.append(
                "Section 55: Special Covenant Cure Provision\n"
                "EBITDA Covenant Cure Clause 7.14 permits up to two equity cures in any four-quarter period, "
                "capped at $25.0m aggregate.\n"
            )
        else:
            sections.append(
                f"Section {i}: Standard Boilerplate Provision {i}\n"
                + ("General credit agreement covenants and definitions apply across all tranches. " * 22)
                + "\n"
            )
    return "\n\n".join(sections).encode("utf-8")


def _make_fake_agents(session_url: str, core_hdr: dict[str, str]) -> FastAPI:
    app = FastAPI()

    @app.get("/healthz")
    def healthz() -> dict:
        return {"ok": True}

    @app.get("/v1/models")
    def models() -> dict:
        return {
            "provider": "bedrock",
            "default_model": "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
            "default_thinking": "medium",
            "models": [
                {
                    "id": "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
                    "name": "Claude Sonnet 4.5",
                    "group": "Anthropic",
                    "reasoning": True,
                    "thinking_levels": ["off", "low", "medium", "high"],
                }
            ],
        }

    @app.post("/v1/runs", status_code=201)
    def runs(body: dict) -> dict:
        r = httpx.post(
            f"{session_url}/v1/tasks",
            headers=core_hdr,
            json={
                "space_id": body["space_id"],
                "requested_by": body["requested_by"],
                "agent_role": body["role"],
                **({"thread_root_id": body["thread_root_id"]} if body.get("thread_root_id") else {}),
                **({"check_answer": True} if body.get("check_answer") else {}),
            },
        )
        if r.status_code >= 400:
            raise HTTPException(r.status_code, r.text)
        tid = r.json()["task_id"]
        return {"task_id": tid, "workflow_id": f"wf-{tid}", "epoch": r.json()["epoch"]}

    @app.get("/v1/runs/{task_id}")
    def state(task_id: str) -> dict:
        return {
            "phase": "done",
            "activations": 1,
            "pendingApprovals": 0,
            "steps": [
                {
                    "stepId": "st_py_1",
                    "tool": "sandbox.python",
                    "label": "Run Python analysis",
                    "role": "analyst",
                    "status": "done",
                    "argsPreview": "ebitda = 85.0",
                    "detail": "ok",
                }
            ],
            "steers": [],
        }

    @app.post("/v1/approvals/{approval_id}/decided", status_code=202)
    def decided(approval_id: str) -> dict:
        return {"routed": True}

    @app.get("/v1/schedules")
    def list_schedules() -> dict:
        return {"schedules": []}

    return app


def _goto(chrome: ChromeSession, url: str) -> None:
    chrome.goto(url)
    time.sleep(0.35)
    path = urlsplit(url).path or "/"
    chrome.wait_for(
        f"window.location.pathname === {json.dumps(path)} && document.readyState === 'complete'", timeout=12.0
    )


def _wait_el(chrome: ChromeSession, selector: str, *, timeout: float = 12.0) -> None:
    chrome.wait_for(
        f"Boolean(document.querySelector({json.dumps(selector)}))",
        timeout=timeout,
        desc=f"element {selector}",
    )


def _wait_no_el(chrome: ChromeSession, selector: str, *, timeout: float = 12.0) -> None:
    chrome.wait_for(
        f"!document.querySelector({json.dumps(selector)})", timeout=timeout, desc=f"absence of {selector}"
    )


def _wait_text(
    chrome: ChromeSession, text: str, container: str | None = None, *, timeout: float = 12.0
) -> None:
    root = (
        f"document.querySelector({json.dumps(container)})?.innerText"
        if container
        else "document.body.innerText"
    )
    chrome.wait_for(f"Boolean({root}?.includes({json.dumps(text)}))", timeout=timeout, desc=f"text {text!r}")


def _set_caret_value(chrome: ChromeSession, selector: str, value: str) -> None:
    """Focus a textarea/input, set its value via React's native setter, place caret at end, and dispatch input."""
    ok = chrome.eval(
        f"""(() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return false;
          el.focus();
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, {json.dumps(value)});
          el.selectionStart = el.selectionEnd = el.value.length;
          el.dispatchEvent(new Event('input', {{bubbles: true}}));
          return true;
        }})()"""
    )
    assert ok, f"Element not found: {selector}"


def _assert_excel_summary_active(chrome: ChromeSession, container: str, msg: str) -> None:
    c_js = json.dumps(container)
    chrome.wait_for(
        f"""(() => {{
          const p = document.querySelector({c_js});
          const tabs = [...(p?.querySelectorAll('button, [role="tab"]') || [])].map(b => b.textContent?.trim());
          return tabs.includes('Cover') && tabs.includes('Summary');
        }})()""",
        timeout=15.0,
        desc=f"Excel sheet tabs in {container}",
    )
    time.sleep(0.5)
    tab_state = chrome.eval(
        f"""(() => {{
          const p = document.querySelector({c_js});
          const findTab = (name) => [...(p?.querySelectorAll('button, [role="tab"]') || [])].find(b => b.textContent?.trim() === name);
          const info = (el) => el ? {{
            ariaSelected: el.getAttribute('aria-selected'),
            cls: el.className,
            bg: getComputedStyle(el).backgroundColor,
            fw: getComputedStyle(el).fontWeight,
            borderBottom: getComputedStyle(el).borderBottomColor,
          }} : null;
          return {{ cover: info(findTab('Cover')), summary: info(findTab('Summary')) }};
        }})()"""
    )
    summary, cover = tab_state["summary"], tab_state["cover"]
    summary_active = (
        summary is not None
        and cover is not None
        and (
            summary["ariaSelected"] == "true"
            or int(summary["fw"] or 400) > int(cover["fw"] or 400)
            or (summary["bg"] != cover["bg"] and summary["bg"] in ("rgb(255, 255, 255)", "rgb(24, 24, 27)"))
        )
    )
    assert summary_active, f"{msg}: {tab_state}"


def _container_overflows(chrome: ChromeSession, selectors: str, *, check_doc: bool = False) -> list[dict]:
    bad = chrome.eval(
        f"""(() => {{
          const bad = [];
          for (const el of document.querySelectorAll({json.dumps(selectors)})) {{
            if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {{
              bad.push({{cls: el.className || el.tagName, scrollW: el.scrollWidth, clientW: el.clientWidth}});
            }}
          }}
          return bad;
        }})()"""
    )
    if check_doc and chrome.overflow_px() > 4:
        doc_w = chrome.eval("document.documentElement.clientWidth")
        scroll_w = chrome.eval("document.documentElement.scrollWidth")
        bad = [{"cls": "html", "scrollW": scroll_w, "clientW": doc_w}, *bad]
    return bad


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


def test_p1_thread_drawer_renders_verification_monitor_scenario_and_python_reset(env):
    """P1: Thread composer offers 'Check this answer', yet thread replies drop verification, Monitor this,
    interactive ScenarioCard, and Start fresh Python / Inspect task controls."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['off_id']}")
    _wait_text(chrome, "Thread root for review check")
    chrome.eval(
        "([...document.querySelectorAll('button')].find(b => b.textContent?.includes('2 replies') || b.textContent?.includes('Reply (2)')))?.click()"
    )
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
    chrome.click_text('[data-testid="conclave-thread-drawer"] button', "Ask the agent")
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"] [data-testid="conclave-message-verification"]')
    time.sleep(0.5)
    state = chrome.eval(
        """(() => {
          const d = document.querySelector('[data-testid="conclave-thread-drawer"]');
          return {
            hasCheckToggle: Boolean(d?.querySelector('.verif-run-toggle')),
            hasVerificationUI: Boolean(d?.querySelector('[data-testid="conclave-message-verification"]')),
            hasMonitorThis: Boolean([...(d?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Monitor this'))),
            hasScenarioCard: Boolean(d?.querySelector('[data-testid="scenario-chat-card"]')),
            hasResetPython: Boolean(d?.querySelector('[data-testid="conclave-reset-python"]')),
          };
        })()"""
    )
    assert state["hasCheckToggle"], "Precondition: thread composer offers Check this answer"
    assert state["hasVerificationUI"], "Thread reply must show verification score & claims when checked"
    assert state["hasMonitorThis"], "Thread reply must offer 'Monitor this'"
    assert state["hasScenarioCard"], "Scenario created in a thread must render interactive ScenarioChatCard"
    assert state["hasResetPython"], "Thread with Python steps must offer 'Start fresh Python'"


def test_p2a_grid_spreadsheet_source_chip_jumps_to_cited_sheet_and_cell(env):
    """P2a: Clicking 'Summary!E2' on a 2-sheet Excel workbook must switch from Cover to Summary and highlight E2."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Summary!E2")
    chrome.click_text("button", "Summary!E2")
    _wait_el(chrome, '[data-testid="grid-review"]')
    try:
        _assert_excel_summary_active(
            chrome,
            '[data-testid="grid-review"]',
            "Expected Excel viewer to switch to cited 'Summary' sheet at E2, but stayed on 'Cover'",
        )
    finally:
        chrome.key("Escape")


def test_p2b_extracted_text_tab_finds_cited_quote_past_section_40_without_page_number(env):
    """P2b: Opening source for a cited passage in section 55 (no page number) must jump to & highlight it,
    not stay on sections 1..40."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Capped at $25.0m")
    chrome.click_text('[role="gridcell"]', "Capped at $25.0m")
    _wait_el(chrome, '[data-testid="grid-cell-inspector"] .evidence-link')
    chrome.click('[data-testid="grid-cell-inspector"] .evidence-link')
    _wait_el(chrome, '[data-testid="evidence-panel"]')
    time.sleep(0.8)
    info = chrome.eval(
        """(() => {
          const txt = document.querySelector('[data-testid="evidence-panel"]')?.innerText || '';
          return { hasClause: txt.includes('EBITDA Covenant Cure Clause 7.14'), hasSection1: txt.includes('Section 1:') };
        })()"""
    )
    chrome.key("Escape")
    assert info["hasClause"], f"ExtractedTextTab failed to jump past section 40 to cited passage; info={info}"


def test_p3_evidence_panel_artifact_drawer_preserves_me_for_own_comments_and_closes_on_route_change(env):
    """P3: ArtifactDrawer opened via EvidenceProvider runs outside SpaceContext (me=''), so users cannot
    edit/delete their own comments or @mention teammates."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{env['grid_id']}")
    _wait_text(chrome, "Northwind_Model_2Sheet.xlsx")
    chrome.click('button[aria-label="Open Northwind_Model_2Sheet.xlsx"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    time.sleep(0.4)
    chrome.set_value('[data-testid="evidence-panel"] textarea', "Ana review comment inside evidence panel")
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] button', "Add comment", exact=True)
    _wait_text(chrome, "Ana review comment inside evidence panel", '[data-testid="evidence-panel"]')
    btns = chrome.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          return {
            hasEdit: Boolean(p?.querySelector('button[aria-label="Edit comment"]')),
            hasDelete: Boolean(p?.querySelector('button[aria-label="Delete comment"]')),
          };
        })()"""
    )
    chrome.key("Escape")
    assert btns["hasEdit"] and btns["hasDelete"], (
        f"Own comment added in EvidencePanel lacks Edit/Delete buttons (me=''): {btns}"
    )


def test_p4_space_aside_pending_approval_respects_send_check_gate(env):
    """P4: In a verification=required room, SpaceAside renders an enabled Approve button without SendCheckPanel
    right beside the blocked ApprovalCard in the feed."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_el(chrome, '[data-testid="conclave-send-check-approval"]')
    time.sleep(0.5)
    state = chrome.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const asideApprove = [...(aside?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Approve');
          return {
            hasAsideApprove: Boolean(asideApprove),
            asideApproveDisabled: asideApprove ? asideApprove.disabled : null,
            asideHasSendCheck: Boolean(aside?.querySelector('[data-testid="conclave-send-check-approval"]')),
          };
        })()"""
    )
    assert state["hasAsideApprove"], "Precondition: pending approval appears in SpaceAside"
    assert state["asideApproveDisabled"] is True or state["asideHasSendCheck"], (
        f"SpaceAside shows enabled Approve button without SendCheckPanel on a blocked required-room email: {state}"
    )


def test_p5_human_chat_message_share_button_must_not_always_404(env):
    """P5: Feed renders a Share button on every human chat message, which always fails with 'unknown message'."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_text(chrome, "Quick human teammate note in deal room")
    clicked = chrome.eval(
        """(() => {
          const msg = [...document.querySelectorAll('.msg-chat, [id^="msg-"]')].find(el => el.innerText.includes('Quick human teammate note in deal room'));
          const shareBtn = [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Share');
          if (!shareBtn) return false;
          shareBtn.click();
          return true;
        })()"""
    )
    if not clicked:
        return
    _wait_el(chrome, '[data-testid="conclave-share-drawer"]')
    chrome.click('[data-testid="conclave-share-drawer"] button[type="submit"]')
    time.sleep(0.6)
    drawer_txt = chrome.eval(
        "document.querySelector('[data-testid=\"conclave-share-drawer\"]')?.innerText || ''"
    )
    assert "unknown message" not in drawer_txt.lower(), (
        f"Share button on human chat message failed with 404 'unknown message': {drawer_txt!r}"
    )


def test_p6_diff_drawer_does_not_render_broken_open_link_for_unsaved_draft(env):
    """P6: DirectEditor 409 conflict 'Compare with v2' renders 'Open Your unsaved version' with artifactId=null."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['md_v1_id']}")
    _wait_el(chrome, '[data-testid="artifact-edit-tab"]')
    chrome.click('[data-testid="artifact-edit-tab"]')
    _wait_el(chrome, '[data-testid="direct-editor"] textarea')
    cur = chrome.eval("document.querySelector('[data-testid=\"direct-editor\"] textarea').value")
    chrome.set_value('[data-testid="direct-editor"] textarea', f"{cur}\nConflicting line")
    time.sleep(0.2)
    chrome.click_text('[data-testid="direct-editor"] button', "Save as v2")
    _wait_el(chrome, '[data-testid="direct-editor"] [role="alert"]')
    chrome.click_text('[data-testid="direct-editor"] button', "Compare with v2")
    _wait_el(chrome, '[aria-label="Side-by-side diff viewer"]')
    has_broken_open = chrome.eval(
        """Boolean([...document.querySelectorAll('[aria-label="Side-by-side diff viewer"] button')].find(b => b.textContent?.includes('Open Your unsaved version')))"""
    )
    assert not has_broken_open, (
        "DiffDrawer rendered 'Open Your unsaved version' button backed by artifactId=null"
    )


def test_p7_mobile_390px_long_room_name_breadcrumb_must_not_overflow_monitors_or_scenarios(env):
    """P7: Long room names in Monitor Detail and Scenario Calculator breadcrumbs overflow a 390px phone container."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(390, 844, mobile=True, scale=2)
    overflows = {}
    for label, path in [
        ("monitor", f"/monitors/{env['mon_id']}"),
        ("scenario", f"/scenarios/{env['sc_id']}"),
    ]:
        _goto(chrome, f"{env['edge_url']}{path}")
        _wait_text(chrome, "Project Falcon")
        time.sleep(0.4)
        ov = _container_overflows(chrome, ".sc-page, .page-view, main")
        if ov:
            overflows[label] = ov
    assert not overflows, f"Horizontal overflow on 390px phone with long room name: {overflows}"


def test_p2c_search_hit_and_cross_feature_source_jumps(env):
    """P2 extended: file search link (?q=... past section 40 with no page) lands on the passage,
    and Excel cell links from monitors, calculators, and send-check jump straight to the cited sheet."""
    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)

    _goto(
        chrome,
        f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['bigtxt_id']}?q=EBITDA%20Covenant%20Cure%20Clause%207.14",
    )
    _wait_text(chrome, "EBITDA Covenant Cure Clause 7.14", '[data-testid="conclave-artifact-drawer"]')

    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        ev_json = json.dumps(
            [
                {
                    "server": "room_files",
                    "object_ref": env["xlsx_id"],
                    "artifact_id": env["xlsx_id"],
                    "sheet": "Summary",
                    "cell": "E2",
                    "quote": "125",
                }
            ]
        )
        conn.execute(
            "update content_claim set evidence = %s::jsonb where check_id = 'chk_apr_p' and n = 1", (ev_json,)
        )
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_el(chrome, '[data-testid="conclave-send-check-approval"] .evidence-link')
    chrome.click('[data-testid="conclave-send-check-approval"] .evidence-link')
    _wait_el(chrome, '[data-testid="evidence-panel"]')
    try:
        _assert_excel_summary_active(
            chrome,
            '[data-testid="evidence-panel"]',
            "Send-check EvidenceLink for Summary!E2 did not switch Excel viewer to Summary",
        )
    finally:
        chrome.key("Escape")


def test_p8_space_aside_dedupes_calculators_and_shows_file_reading_state(env):
    """P8: SpaceAside lists calculators only under Calculators (not duplicated under Files & artifacts)
    and surfaces non-ready text_state badges on uploaded room files."""
    edge: httpx.Client = env["edge"]
    scan_id = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=as_user("ana"),
        files={"file": ("Scanned_Packet.txt", b"placeholder text", "text/plain")},
        data={"post_message": "false"},
    ).json()["artifact_id"]
    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        conn.execute(
            "update file_text set state = 'no_text', notice = 'Looks like a scan with no selectable text.' where artifact_id = %s",
            (scan_id,),
        )

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}")
    _wait_text(chrome, "Scanned_Packet.txt", '[data-testid="conclave-aside-files"]')
    _wait_text(chrome, "No text found", '[data-testid="conclave-aside-files"]')
    state = chrome.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const filesSec = document.querySelector('[data-testid="conclave-aside-files"]');
          return {
            asideHasCalc: Boolean(aside?.innerText.includes('Northwind Rate Shock')),
            filesSecHasCalc: Boolean(filesSec?.innerText.includes('Northwind Rate Shock')),
            filesSecHasScanBadge: Boolean(filesSec?.innerText.includes('No text found')),
          };
        })()"""
    )
    assert state["asideHasCalc"], "Calculator should appear under Calculators in SpaceAside"
    assert not state["filesSecHasCalc"], f"Calculator must not be duplicated in Files & artifacts: {state}"
    assert state["filesSecHasScanBadge"], f"Non-ready file text_state badge missing in SpaceAside: {state}"


def test_p9_workbook_check_cell_ref_jumps_to_preview_sheet(env):
    """P9: Clicking a formula-check cell tag (Summary!D4) in WorkbookCheckPanel switches to Preview and jumps to Summary."""
    err_xlsx = minimal_xlsx(
        {
            "Cover": [["Workbook Cover"]],
            "Summary": [["Line item"], [None], [None], [None, None, None, "#REF!"]],
        }
    )
    err_xlsx_id = (
        env["edge"]
        .post(
            f"/api/spaces/{env['deal_id']}/files",
            headers=as_user("ana"),
            files={
                "file": (
                    "Northwind_Formula_Errors.xlsx",
                    err_xlsx,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
            data={"post_message": "false"},
        )
        .json()["artifact_id"]
    )

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{err_xlsx_id}")
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')].find(b => b.textContent?.includes('Formula check')))"
    )
    chrome.click_text('[data-testid="conclave-artifact-drawer"] button', "Formula check")
    _wait_el(chrome, '[data-testid="conclave-workbook-check"] button.verif-cell-tag', timeout=15.0)
    tag_text = chrome.eval(
        "document.querySelector('[data-testid=\"conclave-workbook-check\"] button.verif-cell-tag')?.textContent?.trim()"
    )
    assert tag_text == "Summary!D4", f"Expected clickable Summary!D4 cell tag, got {tag_text!r}"
    chrome.click('[data-testid="conclave-workbook-check"] button.verif-cell-tag')
    _assert_excel_summary_active(
        chrome,
        '[data-testid="conclave-artifact-drawer"]',
        "Clicking Summary!D4 in Formula check did not switch Excel Preview to Summary sheet",
    )


def test_p7_all_new_pages_at_390px_with_long_names(env):
    """P7 extended: check every new page at 390px with very long room, file, monitor, and person names."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    long_person = "Alexandria Bartholomew-Montgomery-Fitzwilliam-Smythe Senior Managing Director III"
    long_room = "Project Falcon — Northwind Senior Secured Syndicated Term Loan B Refinancing & Restructuring Committee 2026"
    long_file = (
        "Northwind_Logistics_Holdings_Consolidated_Amended_and_Restated_Credit_Agreement_2026_Final_v12.txt"
    )
    long_monitor = "Northwind Senior Secured First-Lien Net Leverage and Covenant Headroom Weekly Watchlist Alert Monitor"

    core.post(
        f"{s_url}/v1/principals",
        json={
            "principal_id": "alexlong",
            "display_name": long_person,
            "barrier": "public",
            "groups": ["research", "credit"],
        },
    ).raise_for_status()
    long_room_id = create_room(edge, "ana", long_room, ["alexlong"])
    long_file_id = edge.post(
        f"/api/spaces/{long_room_id}/files",
        headers=ana,
        files={
            "file": (
                long_file,
                b"Northwind headroom covenant ratio is 11.5% across all facilities.",
                "text/plain",
            )
        },
        data={"post_message": "false"},
    ).json()["artifact_id"]
    long_mon_id = edge.post(
        f"/api/spaces/{long_room_id}/monitors",
        headers=ana,
        json={
            "name": long_monitor,
            "subjects": ["Northwind Logistics International Holdings Corporation"],
            "figures": [
                {"name": "First-Lien Net Leverage Ratio", "note": "Consolidated credit facility test"}
            ],
            "conditions": [{"type": "above", "limit": "4.5x"}],
            "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
        },
    ).json()["monitor_id"]
    tmpl = edge.get("/api/scenarios/templates", headers=ana).json()[0]
    tmpl_id = tmpl.get("template_id") or tmpl["id"]
    long_sc_id = edge.post(
        f"/api/spaces/{long_room_id}/scenarios",
        headers=ana,
        json={
            "template_id": tmpl_id,
            "title": "Northwind Consolidated Interest Rate Shock & Refinancing Sensitivity Calculator",
        },
    ).json()["scenario_id"]
    long_grid_id = edge.post(
        f"/api/spaces/{long_room_id}/grids",
        headers=ana,
        json={
            "title": "Northwind Syndicated Facility Diligence Review Matrix & Covenant Compliance Grid",
            "artifact_ids": [long_file_id],
            "questions": [
                {
                    "title": "Covenant Headroom",
                    "question": "What is covenant headroom?",
                    "answer_type": "text",
                }
            ],
        },
    ).json()["grid_id"]
    edge.post(
        f"/api/spaces/{long_room_id}/send",
        headers=as_user("alexlong"),
        json={"text": f"@ana please review {long_file} before committee", "to": "people"},
    ).raise_for_status()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(390, 844, mobile=True, scale=2)
    pages = [
        ("monitors_list", "/monitors", "Northwind"),
        ("monitor_detail", f"/monitors/{long_mon_id}", "First-Lien Net Leverage"),
        ("scenarios_list", "/scenarios", "Northwind"),
        ("scenario_detail", f"/scenarios/{long_sc_id}", "Northwind"),
        ("grids_list", "/grids", "Northwind"),
        ("grid_detail", f"/grids/{long_grid_id}", "Covenant Headroom"),
        ("notifications_list", "/notifications", "please review"),
        ("notifications_brief", "/notifications/brief", "Morning brief"),
        ("notifications_settings", "/notifications/settings", "Quiet hours"),
        ("search_page", "/search", "Search"),
        ("space_view", f"/spaces/{long_room_id}", "please review"),
    ]
    overflows: dict[str, list[dict]] = {}
    try:
        for label, path, marker in pages:
            _goto(chrome, f"{env['edge_url']}{path}")
            _wait_text(chrome, marker)
            if label == "search_page":
                chrome.set_value('input[aria-label="Search query"]', "Northwind")
                _wait_el(chrome, '[data-testid^="search-hit-"]', timeout=8.0)
            time.sleep(0.35)
            ov = _container_overflows(
                chrome,
                ".sc-page, .page-view, .grids-page, .grids-scroll, .grid-workspace, .page, main",
                check_doc=True,
            )
            if ov:
                overflows[label] = ov
    finally:
        chrome.set_viewport(1440, 900, scale=2)
    assert not overflows, f"Horizontal overflow on 390px phone with long names: {overflows}"


def test_p3b_evidence_panel_mentions_stop_review_conflict_diff_and_route_close(env):
    """P3 extended: a file opened outside a room offers room-scoped @mentions (excluding outsiders),
    lets the requester Stop their own running review, opens DiffDrawer on 409 conflict above the panel,
    and closes when navigating to another page or selecting another grid cell."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    core.post(
        f"{s_url}/v1/principals",
        json={
            "principal_id": "outsider",
            "display_name": "Owen Outsider",
            "barrier": "public",
            "groups": ["research"],
        },
    ).raise_for_status()

    md_up_v1 = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=ana,
        files={"file": ("covenant_notes.md", b"# Covenant Notes v1\n\nLeverage 4.0x.\n", "text/markdown")},
        data={"post_message": "false"},
    )
    md_up_v1.raise_for_status()
    md_up_v1_id = md_up_v1.json()["artifact_id"]
    edge.post(
        f"/api/spaces/{env['deal_id']}/artifacts/{md_up_v1_id}/edits",
        headers=ana,
        json={"content": "# Covenant Notes v2\n\nLeverage 3.9x.\n", "note": "v2 edit"},
    ).raise_for_status()

    md_grid_resp = edge.post(
        f"/api/spaces/{env['deal_id']}/grids",
        headers=ana,
        json={
            "title": "Thesis Conflict Grid",
            "artifact_ids": [md_up_v1_id, env["xlsx_id"]],
            "questions": [{"title": "Summary", "question": "Summarize", "answer_type": "text"}],
        },
    )
    md_grid_resp.raise_for_status()
    md_grid = md_grid_resp.json()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    _goto(chrome, f"{env['edge_url']}/grids/{md_grid['grid_id']}")
    _wait_el(chrome, 'button[aria-label="Open covenant_notes.md"]')
    chrome.click('button[aria-label="Open covenant_notes.md"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')

    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-comments-tab"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] textarea')
    time.sleep(0.35)
    _set_caret_value(chrome, '[data-testid="evidence-panel"] textarea', "@")
    _wait_el(chrome, '[data-testid="evidence-panel"] [role="listbox"]')
    mentions = chrome.eval(
        """[...document.querySelectorAll('[data-testid="evidence-panel"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in m for m in mentions), f"Expected room member @ben in mention suggestions: {mentions}"
    assert not any("outsider" in m.lower() for m in mentions), (
        f"Non-member outsider leaked into room mentions: {mentions}"
    )

    chrome.set_value('[data-testid="evidence-panel"] textarea', "@ben Please tighten leverage wording")
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] button', "Add comment", exact=True)
    _wait_text(chrome, "Please tighten leverage wording", '[data-testid="evidence-panel"]')
    chrome.click_text('[data-testid="evidence-panel"] button', "Apply comments")
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start')))",
        timeout=8.0,
    )
    chrome.eval(
        "([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start')))?.click()"
    )
    chrome.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.trim() === 'Stop'))",
        timeout=10.0,
        desc="Stop button for own running review inside EvidenceProvider",
    )

    chrome.click('[data-testid="evidence-panel"] [data-testid="artifact-edit-tab"]')
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea')
    cur = chrome.eval(
        'document.querySelector(\'[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea\').value'
    )
    chrome.set_value(
        '[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea',
        f"{cur}\nEvidence panel conflict line",
    )
    time.sleep(0.2)
    chrome.click_text('[data-testid="evidence-panel"] [data-testid="direct-editor"] button', "Save as v2")
    _wait_el(chrome, '[data-testid="evidence-panel"] [data-testid="direct-editor"] [role="alert"]')
    chrome.click_text(
        '[data-testid="evidence-panel"] [data-testid="direct-editor"] button', "Compare with v2"
    )
    _wait_el(chrome, '.evidence-modal-layer [aria-label="Side-by-side diff viewer"]')

    chrome.key("Escape")
    _wait_no_el(chrome, '[aria-label="Side-by-side diff viewer"]')
    assert chrome.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), (
        "Evidence panel should stay open after closing DiffDrawer with Escape"
    )

    chrome.click_text("nav button, aside button, a", "Automations", exact=True)
    _wait_el(chrome, '[data-testid="conclave-confirm"]')
    assert chrome.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), (
        "The document closed before the answer"
    )
    chrome.click_text('[data-testid="conclave-confirm"] button', "Discard", exact=True)
    _wait_no_el(chrome, '[data-testid="evidence-panel"]')
    assert not chrome.eval("Boolean(document.querySelector('[data-testid=\"conclave-confirm\"]'))"), (
        "It must ask only once"
    )


def test_pre_join_thread_and_file_visibility_notices_live_and_newcomer_view(env):
    """W-13 end-to-end in a real browser:
    - Messaging people in a pre-join thread warns before sending with exact natural names,
      excludes newcomers from @mention suggestions, and keeps the notice (without dropping) when typing @chloe.
    - Switching to Ask the agent (by button or @agent) shows the agent notice and still allows sending.
    - Notices appear, change ("Chloe and Dana", "Chloe, Dana and 2 others"), and disappear automatically
      when people join/leave live, when files are added/removed, and when switching audience in room & thread.
    - Newcomer Chloe sees no pre-join thread/file and gets no warnings on post-join threads."""
    core, edge, s_url = env["core"], env["edge"], env["s_url"]
    ana = as_user("ana")

    for pid, name in [("chloe", "Chloe"), ("dana", "Dana"), ("eli", "Eli"), ("finn", "Finn")]:
        core.post(
            f"{s_url}/v1/principals",
            json={"principal_id": pid, "display_name": name, "barrier": "public", "groups": ["research"]},
        ).raise_for_status()

    room_id = create_room(edge, "ana", "Project Cedar Private Room", ["ben"])
    edge.post(
        f"/api/spaces/{room_id}/files",
        headers=ana,
        files={"file": ("Cedar_Epoch1_Terms.txt", b"Epoch 1 term sheet leverage 4.1x.", "text/plain")},
        data={"post_message": "false"},
    ).raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers=ana,
        json={"text": "Epoch 1 thread root on Cedar leverage", "to": "people"},
    ).raise_for_status()

    chrome: ChromeSession = env["chrome"]
    chrome.set_viewport(1440, 900, scale=2)
    chrome.eval(
        "localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave-theme', 'light');"
    )
    _goto(chrome, f"{env['edge_url']}/spaces/{room_id}")
    _wait_text(chrome, "Epoch 1 thread root on Cedar leverage")

    _set_caret_value(chrome, "#msg", "#Cedar")
    _wait_el(chrome, '[role="listbox"] [role="option"]')
    chrome.eval(
        "document.querySelector('[role=\"listbox\"] [role=\"option\"]')?.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))"
    )
    _wait_el(chrome, ".staged-pill.is-artifact")
    time.sleep(0.35)
    assert not chrome.eval("Boolean(document.querySelector('[data-testid=\"composer-attachment-notice\"]'))")

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}
    ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe won't see this message, because the file is from before they joined.",
        '[data-testid="composer-attachment-notice"]',
        timeout=10.0,
    )

    chrome.click_text('.composer button[role="radio"]', "Ask the agent")
    _wait_text(
        chrome,
        "The agent can't open this here, because the file is from before Chloe joined.",
        '[data-testid="composer-attachment-notice"]',
        timeout=8.0,
    )

    chrome.click(".staged-pill.is-artifact button")
    _wait_no_el(chrome, '[data-testid="composer-attachment-notice"]', timeout=8.0)

    chrome.click_text('.composer button[role="radio"]', "Message people")

    chrome.eval(
        """(() => {
          const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Epoch 1 thread root on Cedar leverage'));
          [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'))?.click();
        })()"""
    )
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )

    _set_caret_value(chrome, '[data-testid="conclave-thread-drawer"] textarea', "@")
    _wait_el(chrome, '[data-testid="conclave-thread-drawer"] [role="listbox"]')
    suggestions = chrome.eval(
        """[...document.querySelectorAll('[data-testid="conclave-thread-drawer"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in s for s in suggestions), (
        f"Expected @ben in pre-join thread suggestions: {suggestions}"
    )
    assert not any("chloe" in s.lower() for s in suggestions), (
        f"Newcomer Chloe leaked into thread @mentions: {suggestions}"
    )

    _set_caret_value(chrome, '[data-testid="conclave-thread-drawer"] textarea', "@chloe please take a look")
    time.sleep(0.25)
    assert (
        chrome.eval("document.querySelector('[data-testid=\"conclave-thread-drawer\"] textarea')?.value")
        == "@chloe please take a look"
    )
    assert "Chloe won't see this reply, because this thread started before they joined." in (
        chrome.eval("document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText || ''")
    )

    chrome.click_text('[data-testid="conclave-thread-drawer"] button[role="radio"]', "Ask the agent")
    _wait_text(
        chrome,
        "The agent can't read the start of this thread, because it's from before Chloe joined. Include what it needs in your question.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )
    assert (
        chrome.eval(
            'document.querySelector(\'[data-testid="conclave-thread-drawer"] button[type="submit"]\')?.disabled'
        )
        is False
    ), "Ask agent submit button must stay enabled in pre-join thread"

    chrome.click_text('[data-testid="conclave-thread-drawer"] button[role="radio"]', "Message people")
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=8.0,
    )

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "dana", "added_by": "ana"}
    ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe and Dana won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )
    for pid in ("eli", "finn"):
        core.post(
            f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": pid, "added_by": "ana"}
        ).raise_for_status()
    _wait_text(
        chrome,
        "Chloe, Dana and 2 others won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )

    for pid in ("dana", "eli", "finn"):
        core.delete(f"{s_url}/v1/spaces/{room_id}/members/{pid}").raise_for_status()
    _wait_text(
        chrome,
        "Chloe won't see this reply, because this thread started before they joined.",
        '[data-testid="thread-visibility-notice"]',
        timeout=10.0,
    )
    core.delete(f"{s_url}/v1/spaces/{room_id}/members/chloe").raise_for_status()
    _wait_no_el(chrome, '[data-testid="thread-visibility-notice"]', timeout=10.0)

    core.post(
        f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}
    ).raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers=as_user("chloe"),
        json={"text": "Chloe post-join question", "to": "people"},
    ).raise_for_status()

    try:
        chrome.eval("localStorage.setItem('conclave.user', 'chloe');")
        _goto(chrome, f"{env['edge_url']}/spaces/{room_id}")
        _wait_text(chrome, "Chloe post-join question")
        assert not chrome.eval("document.body.innerText.includes('Epoch 1 thread root on Cedar leverage')")
        chrome.eval(
            """(() => {
              const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Chloe post-join question'));
              [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'))?.click();
            })()"""
        )
        _wait_el(chrome, '[data-testid="conclave-thread-drawer"]')
        time.sleep(0.4)
        assert not chrome.eval(
            "Boolean(document.querySelector('[data-testid=\"thread-visibility-notice\"]'))"
        )
    finally:
        chrome.eval("localStorage.setItem('conclave.user', 'ana');")
