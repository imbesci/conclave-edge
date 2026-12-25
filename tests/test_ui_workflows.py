"""End-to-end browser workflow tests against real Postgres, core services, edge-api, and built web app.

Each test exercises real user workflows in headless Chrome and cleans up its servers, browser,
temporary directories, and test database on teardown without disturbing other pytest fixtures.
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import httpx
import psycopg
import pytest
import uvicorn
from fastapi import FastAPI, HTTPException
from openpyxl import Workbook
from websockets.sync.client import connect as ws_connect

WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser"
CHROME_BIN = os.environ.get("CONCLAVE_CHROME_BIN", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
PG_BASE = os.environ.get(
    "CONCLAVE_TEST_PG",
    f"postgresql://postgres@localhost:{os.environ.get('CONCLAVE_TEST_PG_PORT', '5432')}",
).rstrip("/")
TEST_DB = "conclave_ui_workflows_test"
TEST_DB_URL = f"{PG_BASE}/{TEST_DB}"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _start_uvicorn(app: FastAPI, port: int) -> uvicorn.Server:
    cfg = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    srv = uvicorn.Server(cfg)
    t = threading.Thread(target=srv.run, daemon=True)
    t.start()
    deadline = time.time() + 15
    while not srv.started and time.time() < deadline:
        time.sleep(0.05)
    assert srv.started, f"uvicorn on port {port} failed to start"
    return srv


def _start_service_proc(module_app: str, port: int, env_vars: dict[str, str]) -> subprocess.Popen:
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", module_app, "--host", "127.0.0.1", "--port", str(port), "--log-level", "error"],
        env=env_vars,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    deadline = time.time() + 20
    while time.time() < deadline:
        if proc.poll() is not None:
            err = proc.stderr.read().decode(errors="replace") if proc.stderr else ""
            raise RuntimeError(f"{module_app} exited early ({proc.returncode}): {err}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=1) as resp:
                if resp.status == 200:
                    return proc
        except (OSError, urllib.error.URLError):
            time.sleep(0.1)
    proc.terminate()
    err = proc.stderr.read().decode(errors="replace") if proc.stderr else ""
    raise RuntimeError(f"{module_app} on port {port} did not become healthy: {err}")


def _two_sheet_xlsx() -> bytes:
    wb = Workbook()
    ws0 = wb.active
    ws0.title = "Cover"
    ws0["A1"] = "Northwind Model Cover"
    ws0["A2"] = "Prepared for IC"
    ws = wb.create_sheet("Summary")
    ws["A1"] = "Metric"
    ws["E1"] = "Q4"
    ws["A2"] = "Revenue ($m)"
    ws["E2"] = 125
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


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


class _CDP:
    def __init__(self, ws_url: str):
        self.conn = ws_connect(ws_url, max_size=50 * 1024 * 1024)
        self.seq = 0
        self.send("Page.enable")
        self.send("Runtime.enable")

    def close(self) -> None:
        self.conn.close()

    def send(self, method: str, params: dict | None = None) -> dict:
        self.seq += 1
        cid = self.seq
        self.conn.send(json.dumps({"id": cid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self.conn.recv(timeout=60))  # a page showing a question never answers
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method}: {msg['error']}")
                return msg.get("result", {})

    def set_viewport(self, w: int, h: int, mobile: bool = False) -> None:
        self.send(
            "Emulation.setDeviceMetricsOverride",
            {"width": w, "height": h, "deviceScaleFactor": 2, "mobile": mobile},
        )

    def goto(self, url: str) -> None:
        self.send("Page.navigate", {"url": url})
        time.sleep(0.45)

    def eval(self, expr: str):
        res = self.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS error: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def wait_for(self, expr: str, timeout: float = 12.0) -> bool:
        deadline = time.time() + timeout
        while time.time() < deadline:
            with contextlib.suppress(RuntimeError, OSError):
                if self.eval(f"Boolean({expr})"):
                    return True
            time.sleep(0.15)
        return False

    def key(self, key_name: str) -> None:
        self.send("Input.dispatchKeyEvent", {"type": "keyDown", "key": key_name, "code": key_name})
        self.send("Input.dispatchKeyEvent", {"type": "keyUp", "key": key_name, "code": key_name})


@pytest.fixture(scope="module")
def env():
    if not WEB_DIST.is_dir():
        pytest.skip(f"Built web dist missing at {WEB_DIST}")
    if not Path(CHROME_BIN).exists():
        pytest.skip(f"Chrome binary missing at {CHROME_BIN}")

    with psycopg.connect(f"{PG_BASE}/postgres", autocommit=True) as conn:
        conn.execute(f"drop database if exists {TEST_DB} with (force)")
        conn.execute(f"create database {TEST_DB}")

    art_dir = tempfile.mkdtemp(prefix="conclave-ui-wf-art-")
    broker_dir = tempfile.mkdtemp(prefix="conclave-ui-wf-broker-")
    chrome_dir = tempfile.mkdtemp(prefix="conclave-ui-wf-chrome-")
    token = "ui-workflows-secret"

    from conclave_db import apply_migrations
    from session_svc import approval_engine, config_common
    from session_svc import verification as verif_mod

    apply_migrations(TEST_DB_URL)

    p_port, s_port, a_port, e_port = _free_port(), _free_port(), _free_port(), _free_port()
    p_url, s_url, a_url, e_url = (
        f"http://127.0.0.1:{p_port}",
        f"http://127.0.0.1:{s_port}",
        f"http://127.0.0.1:{a_port}",
        f"http://127.0.0.1:{e_port}",
    )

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
        "CONCLAVE_AGENTS_URL": a_url,
    }

    core_hdr = {"Authorization": f"Bearer {token}", "X-Conclave-Service": "core:conclave-core"}
    agent_hdr = {"Authorization": f"Bearer {token}", "X-Conclave-Service": "agents:conclave-agents-worker"}
    procs: list[subprocess.Popen] = []
    agents_srv = _start_uvicorn(_make_fake_agents(s_url, core_hdr), a_port)
    procs.append(_start_service_proc("policy_svc.app:app", p_port, sub_env))
    procs.append(_start_service_proc("session_svc.app:app", s_port, sub_env))
    procs.append(_start_service_proc("edge_api.app:app", e_port, sub_env))

    core = httpx.Client(headers=core_hdr, timeout=30)
    agent_client = httpx.Client(headers=agent_hdr, timeout=30)
    edge = httpx.Client(base_url=e_url, timeout=30)
    ana = {"X-Conclave-User": "ana"}

    chrome_proc = None
    cdp = None
    try:
        for g in ["research", "credit"]:
            core.post(f"{s_url}/v1/groups", json={"group_id": g, "display_name": g}).raise_for_status()
        for pid, name in [("ana", "Ana Reyes"), ("ben", "Ben Okafor")]:
            core.post(
                f"{s_url}/v1/principals",
                json={"principal_id": pid, "display_name": name, "barrier": "public", "groups": ["research", "credit"]},
            ).raise_for_status()
        core.post(
            f"{s_url}/v1/agent-definitions",
            json={"role": "lead", "version": 9, "tools": ["store1.*", "room_files.*", "artifacts.*", "scenarios.*", "sandbox.*", "actions.email_send"]},
        ).raise_for_status()
        core.post(
            f"{s_url}/v1/agent-definitions",
            json={"role": "analyst", "version": 8, "tools": ["sandbox.*", "artifacts.*", "scenarios.*"]},
        ).raise_for_status()

        # Deal space (long name, verification = required)
        deal_id = core.post(
            f"{s_url}/v1/spaces",
            json={
                "kind": "private",
                "name": "Project Falcon — Northwind Senior Secured Credit Facility Restructuring 2026",
                "created_by": "ana",
                "members": ["ben"],
            },
        ).json()["space_id"]
        edge.put(f"/api/spaces/{deal_id}/verification-setting", headers=ana, json={"mode": "required"}).raise_for_status()

        # Off-verification room for thread tests
        off_id = core.post(
            f"{s_url}/v1/spaces",
            json={"kind": "private", "name": "Credit Research Desk", "created_by": "ana", "members": ["ben"]},
        ).json()["space_id"]

        # Upload 2-sheet xlsx & 60-section text file
        xlsx_id = edge.post(
            f"/api/spaces/{deal_id}/files",
            headers=ana,
            files={"file": ("Northwind_Model_2Sheet.xlsx", _two_sheet_xlsx(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
            data={"post_message": "false"},
        ).json()["artifact_id"]
        bigtxt_id = edge.post(
            f"/api/spaces/{deal_id}/files",
            headers=ana,
            files={"file": ("Northwind_Indenture_60sec.txt", _large_60_section_text(), "text/plain")},
            data={"post_message": "false"},
        ).json()["artifact_id"]

        # Real markdown v1 & v2 for DirectEditor 409 conflict compare
        t_md = core.post(f"{s_url}/v1/tasks", json={"space_id": deal_id, "requested_by": "ana", "agent_role": "lead"}).json()["task_id"]
        md_v1_id = agent_client.post(
            f"{s_url}/v1/tasks/{t_md}/artifacts",
            json={"render_mode": "markdown", "title": "Northwind Thesis", "name": "thesis.md", "content": "# Thesis v1\n\nLeverage 4.0x.\n"},
        ).json()["artifact_id"]
        edge.post(
            f"/api/spaces/{deal_id}/artifacts/{md_v1_id}/edits",
            headers=ana,
            json={"content": "# Thesis v2\n\nLeverage 3.9x.\n", "note": "v2 update"},
        ).raise_for_status()
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute("update task set status = 'done' where task_id = %s", (t_md,))

        # Real scenario calculator & monitor in deal room (long space name)
        tmpl = edge.get("/api/scenarios/templates", headers=ana).json()[0]
        tmpl_id = tmpl.get("template_id") or tmpl["id"]
        sc_id = edge.post(f"/api/spaces/{deal_id}/scenarios", headers=ana, json={"template_id": tmpl_id, "title": "Northwind Rate Shock"}).json()["scenario_id"]

        mon_id = edge.post(
            f"/api/spaces/{deal_id}/monitors",
            headers=ana,
            json={
                "name": "Northwind Leverage Monitor",
                "subjects": ["Northwind Logistics"],
                "figures": [{"name": "Net leverage", "note": "x EBITDA"}],
                "conditions": [{"type": "above", "subject": "Northwind Logistics", "figure": "Net leverage", "limit": "4.5x"}],
                "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
            },
        ).json()["monitor_id"]

        # Pending email approval in required deal room (requested by ben, peer stage decidable by ana)
        email_args = {"to": ["ic@client.example"], "subject": "Northwind Q4", "body": "Northwind EBITDA is $85.0m and 2027 capex is $99.5m."}
        email_digest = approval_engine._args_digest(config_common.canonical_tool_args("actions.email_send", email_args))
        t_send = core.post(f"{s_url}/v1/tasks", json={"space_id": deal_id, "requested_by": "ben", "agent_role": "lead"}).json()["task_id"]
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute(
                """insert into approval (approval_id, task_id, approver, tool, args_digest, status, summary, stages, current_stage, expires_at)
                   values ('apr_chk_1', %s, 'ben', 'actions.email_send', %s, 'pending', %s::jsonb, %s::jsonb, 0, now() + interval '2 days')""",
                (t_send, email_digest, json.dumps({"action": "Send email", "args": email_args}), json.dumps([{"role": "peer", "status": "pending"}])),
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
            # Keep t_send status='running' just like a real approval waiting on human decision!
        core.post(
            f"{s_url}/v1/spaces/{deal_id}/messages",
            json={"author": "agent:lead", "kind": "approval", "task_id": t_send, "body": {"approval_id": "apr_chk_1", "tool": "actions.email_send", "approver": "ben", "status": "pending", "summary": {"action": "Send email", "args": email_args}}},
        ).raise_for_status()

        # People chat message in deal room
        edge.post(f"/api/spaces/{deal_id}/send", headers=ana, json={"text": "Quick human teammate note in deal room", "to": "people"}).raise_for_status()

        # Thread in OFF room with checked agent answer + Python task + Scenario artifact
        root_msg_id = edge.post(
            f"/api/spaces/{off_id}/send",
            headers=ana,
            json={"text": "Thread root for review check", "to": "people"},
        ).json()["message"]["message_id"]
        t_thr = core.post(
            f"{s_url}/v1/tasks",
            json={"space_id": off_id, "requested_by": "ana", "agent_role": "analyst", "thread_root_id": root_msg_id, "check_answer": True},
        ).json()["task_id"]
        sc_thr = edge.post(f"/api/spaces/{off_id}/scenarios", headers=ana, json={"template_id": tmpl_id, "title": "Thread Calc", "post_message": False}).json()["scenario_id"]
        core.post(
            f"{s_url}/v1/spaces/{off_id}/messages",
            json={"author": "ana", "kind": "task", "task_id": t_thr, "thread_root_id": root_msg_id, "body": {"text": "Run Python analysis in thread"}},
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
                    "artifacts": [{"artifact_id": sc_thr, "name": "thread-calc.scenario.json", "title": "Thread Calc", "kind": "scenario", "render_mode": "scenario", "version": 1}],
                },
            },
        ).json()["message_id"]
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.execute(
                """insert into content_check
                     (check_id, subject_kind, subject_id, space_id, epoch, label_ids, content_sha256,
                      root_task_id, requested_by, required, status, current, claims_total, claims_passed, finished_at)
                   values ('chk_thr_p', 'message', %s, %s, 1, '{}', %s, %s, 'ana', false, 'done', true, 2, 1, now())""",
                (thr_reply_id, off_id, verif_mod.text_digest(thr_text), t_thr),
            )
            conn.execute(
                """insert into content_claim
                     (check_id, n, start_at, end_at, kind, text, context, verdict, method, evidence, calculations, note)
                   values
                     ('chk_thr_p', 1, 0, 23, 'sentence', 'Thread EBITDA is $85.0m', '', 'supported', 'rule', '[]'::jsonb, '[]'::jsonb, 'ok'),
                     ('chk_thr_p', 2, 24, 55, 'sentence', 'unverified debt is $500.0m.', '', 'unsupported', 'rule', '[]'::jsonb, '[]'::jsonb, 'Not in sources.')"""
            )
            conn.execute("update task set status = 'done' where task_id = %s", (t_thr,))

        # Review Grid with 2-sheet XLSX (Summary!E2) and 60-section TXT (section 55, no page)
        grid = edge.post(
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
        ).json()
        grid_id = grid["grid_id"]
        with psycopg.connect(TEST_DB_URL, autocommit=True) as conn:
            conn.row_factory = psycopg.rows.dict_row
            r_map = {r["artifact_id"]: r["row_id"] for r in conn.execute("select row_id, artifact_id from grid_row where grid_id = %s", (grid_id,)).fetchall()}
            c_map = {c["title"]: c["column_id"] for c in conn.execute("select column_id, title from grid_column where grid_id = %s", (grid_id,)).fetchall()}
            for aid, ctitle, disp, val, ev in [
                (xlsx_id, "Q4 Revenue", "$125m", 125.0, [{"server": "room_files", "object_ref": xlsx_id, "artifact_id": xlsx_id, "sheet": "Summary", "cell": "E2", "quote": "125"}]),
                (bigtxt_id, "Cure Clause", "Capped at $25.0m", "Capped at $25.0m", [{"server": "room_files", "object_ref": bigtxt_id, "artifact_id": bigtxt_id, "quote": "EBITDA Covenant Cure Clause 7.14"}]),
            ]:
                rid, cid = r_map[aid], c_map[ctitle]
                ans_id = f"ga_{rid[-5:]}_{cid[-5:]}"
                conn.execute(
                    """insert into grid_answer (answer_id, grid_id, row_id, column_id, space_id, epoch, label_ids, attempt, kind, question, stated, value, display, confidence, reasons, evidence, created_by)
                       values (%s, %s, %s, %s, %s, 1, '{}', 1, 'agent', %s, true, %s::jsonb, %s, 'high', '{}', %s::jsonb, 'ana')""",
                    (ans_id, grid_id, rid, cid, deal_id, ctitle, json.dumps(val), disp, json.dumps(ev)),
                )
                conn.execute("update grid_cell set state = 'answered', answer_id = %s where row_id = %s and column_id = %s", (ans_id, rid, cid))

        # Launch headless Chrome
        chrome_port = _free_port()
        chrome_proc = subprocess.Popen(
            [
                CHROME_BIN,
                "--headless=new",
                f"--remote-debugging-port={chrome_port}",
                f"--user-data-dir={chrome_dir}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-gpu",
                "--window-size=1440,900",
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        ws_url = None
        for _ in range(60):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{chrome_port}/json") as resp:
                    for t in json.loads(resp.read().decode()):
                        if t.get("type") == "page":
                            ws_url = t["webSocketDebuggerUrl"]
                            break
                if ws_url:
                    break
            except (OSError, urllib.error.URLError, json.JSONDecodeError):
                time.sleep(0.15)
        assert ws_url, "Chrome CDP failed to start"
        cdp = _CDP(ws_url)
        cdp.set_viewport(1440, 900)
        cdp.goto(e_url)
        cdp.eval("localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave-theme', 'light');")

        yield {
            "edge_url": e_url,
            "s_url": s_url,
            "core": core,
            "edge": edge,
            "db_url": TEST_DB_URL,
            "cdp": cdp,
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
        if cdp:
            with contextlib.suppress(OSError, RuntimeError):
                cdp.close()
        if chrome_proc:
            chrome_proc.terminate()
            try:
                chrome_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                chrome_proc.kill()
        agents_srv.should_exit = True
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
        shutil.rmtree(chrome_dir, ignore_errors=True)
        with psycopg.connect(f"{PG_BASE}/postgres", autocommit=True) as conn:
            conn.execute(f"drop database if exists {TEST_DB} with (force)")


def test_p1_thread_drawer_renders_verification_monitor_scenario_and_python_reset(env):
    """P1: Thread composer offers 'Check this answer', yet thread replies drop verification, Monitor this,
    interactive ScenarioCard, and Start fresh Python / Inspect task controls."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['off_id']}")
    assert cdp.wait_for("document.body.innerText.includes('Thread root for review check')")
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('2 replies') || b.textContent?.includes('Reply (2)'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"]')")
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="conclave-thread-drawer"] button')].find(b => b.textContent?.includes('Ask the agent'));
          if (btn) btn.click();
        })()"""
    )
    time.sleep(0.5)
    state = cdp.eval(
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
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/grids/{env['grid_id']}")
    assert cdp.wait_for("document.body.innerText.includes('Summary!E2')")
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Summary!E2'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"]')")
    # Wait for @extend-ai/react-xlsx sheet tab bar ('Cover' & 'Summary') to mount
    assert cdp.wait_for(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          const tabs = [...(p?.querySelectorAll('button, [role="tab"]') || [])].map(b => b.textContent?.trim());
          return tabs.includes('Cover') && tabs.includes('Summary');
        })()""",
        timeout=15,
    )
    time.sleep(0.5)
    tab_state = cdp.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          const findTab = (name) => [...(p?.querySelectorAll('button, [role="tab"]') || [])].find(b => b.textContent?.trim() === name);
          const cover = findTab('Cover');
          const summary = findTab('Summary');
          const info = (el) => el ? {
            ariaSelected: el.getAttribute('aria-selected'),
            cls: el.className,
            bg: getComputedStyle(el).backgroundColor,
            fw: getComputedStyle(el).fontWeight,
            borderBottom: getComputedStyle(el).borderBottomColor,
          } : null;
          return { cover: info(cover), summary: info(summary) };
        })()"""
    )
    cdp.key("Escape")
    # Summary tab should be the active tab, NOT Cover!
    summary_active = (
        tab_state["summary"] is not None
        and tab_state["cover"] is not None
        and (
            tab_state["summary"]["ariaSelected"] == "true"
            or (
                int(tab_state["summary"]["fw"] or 400) > int(tab_state["cover"]["fw"] or 400)
            )
            or (
                tab_state["summary"]["bg"] != tab_state["cover"]["bg"]
                and tab_state["summary"]["bg"] in ("rgb(255, 255, 255)", "rgb(24, 24, 27)")
            )
        )
    )
    assert summary_active, (
        f"Expected Excel viewer to switch to cited 'Summary' sheet at E2, but stayed on 'Cover': {tab_state}"
    )


def test_p2b_extracted_text_tab_finds_cited_quote_past_section_40_without_page_number(env):
    """P2b: Opening source for a cited passage in section 55 (no page number) must jump to & highlight it,
    not stay on sections 1..40."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/grids/{env['grid_id']}")
    assert cdp.wait_for("document.body.innerText.includes('Capped at $25.0m')")
    cdp.eval(
        """(() => {
          const cell = [...document.querySelectorAll('[role="gridcell"]')].find(el => el.textContent?.includes('Capped at $25.0m'));
          if (cell) cell.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"grid-cell-inspector\"] .evidence-link')")
    cdp.eval("document.querySelector('[data-testid=\"grid-cell-inspector\"] .evidence-link')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"]')")
    time.sleep(0.8)
    info = cdp.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          const txt = p?.innerText || '';
          return { hasClause: txt.includes('EBITDA Covenant Cure Clause 7.14'), hasSection1: txt.includes('Section 1:') };
        })()"""
    )
    cdp.key("Escape")
    assert info["hasClause"], f"ExtractedTextTab failed to jump past section 40 to cited passage; info={info}"


def test_p3_evidence_panel_artifact_drawer_preserves_me_for_own_comments_and_closes_on_route_change(env):
    """P3: ArtifactDrawer opened via EvidenceProvider runs outside SpaceContext (me=''), so users cannot
    edit/delete their own comments or @mention teammates."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/grids/{env['grid_id']}")
    assert cdp.wait_for("document.body.innerText.includes('Northwind_Model_2Sheet.xlsx')")
    cdp.eval(
        """(() => {
          const btn = document.querySelector('button[aria-label="Open Northwind_Model_2Sheet.xlsx"]');
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"artifact-comments-tab\"]')")
    cdp.eval("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"artifact-comments-tab\"]')?.click()")
    time.sleep(0.4)
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="evidence-panel"] textarea');
          if (ta) {
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
            set.call(ta, 'Ana review comment inside evidence panel');
            ta.dispatchEvent(new Event('input', {bubbles: true}));
          }
        })()"""
    )
    time.sleep(0.2)
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] button')].find(b => b.textContent?.trim() === 'Add comment');
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"]')?.innerText?.includes('Ana review comment inside evidence panel')")
    btns = cdp.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          return {
            hasEdit: Boolean(p?.querySelector('button[aria-label="Edit comment"]')),
            hasDelete: Boolean(p?.querySelector('button[aria-label="Delete comment"]')),
          };
        })()"""
    )
    cdp.key("Escape")
    assert btns["hasEdit"] and btns["hasDelete"], f"Own comment added in EvidencePanel lacks Edit/Delete buttons (me=''): {btns}"


def test_p4_space_aside_pending_approval_respects_send_check_gate(env):
    """P4: In a verification=required room, SpaceAside renders an enabled Approve button without SendCheckPanel
    right beside the blocked ApprovalCard in the feed."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}")
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-send-check-approval\"]')")
    time.sleep(0.5)
    state = cdp.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const asideApprove = [...(aside?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Approve');
          const asideHasSendCheck = Boolean(aside?.querySelector('[data-testid="conclave-send-check-approval"]'));
          return {
            hasAsideApprove: Boolean(asideApprove),
            asideApproveDisabled: asideApprove ? asideApprove.disabled : null,
            asideHasSendCheck,
          };
        })()"""
    )
    assert state["hasAsideApprove"], "Precondition: pending approval appears in SpaceAside"
    assert state["asideApproveDisabled"] is True or state["asideHasSendCheck"], (
        f"SpaceAside shows enabled Approve button without SendCheckPanel on a blocked required-room email: {state}"
    )


def test_p5_human_chat_message_share_button_must_not_always_404(env):
    """P5: Feed renders a Share button on every human chat message, which always fails with 'unknown message'."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}")
    assert cdp.wait_for("document.body.innerText.includes('Quick human teammate note in deal room')")
    clicked = cdp.eval(
        """(() => {
          const msg = [...document.querySelectorAll('.msg-chat, [id^="msg-"]')].find(el => el.innerText.includes('Quick human teammate note in deal room'));
          const shareBtn = [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.trim() === 'Share');
          if (!shareBtn) return false;
          shareBtn.click();
          return true;
        })()"""
    )
    if not clicked:
        return  # Fixed if Share button is hidden on non-agent chat messages!
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-share-drawer\"]')")
    cdp.eval("document.querySelector('[data-testid=\"conclave-share-drawer\"] button[type=\"submit\"]')?.click()")
    time.sleep(0.6)
    drawer_txt = cdp.eval("document.querySelector('[data-testid=\"conclave-share-drawer\"]')?.innerText || ''")
    assert "unknown message" not in drawer_txt.lower(), (
        f"Share button on human chat message failed with 404 'unknown message': {drawer_txt!r}"
    )


def test_p6_diff_drawer_does_not_render_broken_open_link_for_unsaved_draft(env):
    """P6: DirectEditor 409 conflict 'Compare with v2' renders 'Open Your unsaved version' with artifactId=null."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['md_v1_id']}")
    assert cdp.wait_for("document.querySelector('[data-testid=\"artifact-edit-tab\"]')")
    cdp.eval("document.querySelector('[data-testid=\"artifact-edit-tab\"]')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"direct-editor\"] textarea')")
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="direct-editor"] textarea');
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, ta.value + '\\nConflicting line');
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    time.sleep(0.2)
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="direct-editor"] button')].find(b => b.textContent?.includes('Save as v2'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"direct-editor\"] [role=\"alert\"]')")
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="direct-editor"] button')].find(b => b.textContent?.includes('Compare with v2'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[aria-label=\"Side-by-side diff viewer\"]')")
    has_broken_open = cdp.eval(
        """Boolean([...document.querySelectorAll('[aria-label="Side-by-side diff viewer"] button')].find(b => b.textContent?.includes('Open Your unsaved version')))"""
    )
    assert not has_broken_open, "DiffDrawer rendered 'Open Your unsaved version' button backed by artifactId=null"


def test_p7_mobile_390px_long_room_name_breadcrumb_must_not_overflow_monitors_or_scenarios(env):
    """P7: Long room names in Monitor Detail and Scenario Calculator breadcrumbs overflow a 390px phone container."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(390, 844, mobile=True)
    overflows = {}
    for label, path in [("monitor", f"/monitors/{env['mon_id']}"), ("scenario", f"/scenarios/{env['sc_id']}")]:
        cdp.goto(f"{env['edge_url']}{path}")
        assert cdp.wait_for("document.body.innerText.includes('Project Falcon')")
        time.sleep(0.4)
        ov = cdp.eval(
            """(() => {
              const bad = [];
              for (const el of document.querySelectorAll('.sc-page, .page-view, main')) {
                if (el.scrollWidth > el.clientWidth + 4) {
                  bad.push({cls: el.className || el.tagName, scrollW: el.scrollWidth, clientW: el.clientWidth});
                }
              }
              return bad;
            })()"""
        )
        if ov:
            overflows[label] = ov
    assert not overflows, f"Horizontal overflow on 390px phone with long room name: {overflows}"


def test_p2c_search_hit_and_cross_feature_source_jumps(env):
    """P2 extended: file search link (?q=... past section 40 with no page) lands on the passage,
    and Excel cell links from monitors, calculators, and send-check jump straight to the cited sheet."""
    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)

    # 1. File search jump with ?q= and no page number past section 40
    cdp.goto(
        f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{env['bigtxt_id']}"
        "?q=EBITDA%20Covenant%20Cure%20Clause%207.14"
    )
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"conclave-artifact-drawer\"]')?.innerText?.includes('EBITDA Covenant Cure Clause 7.14')",
        timeout=12,
    ), "Search hit ?q= past section 40 failed to jump to cited passage"

    # 2. Send-check panel Excel cell link (Summary!E2) jumps to Summary tab
    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        ev_json = json.dumps(
            [{"server": "room_files", "object_ref": env["xlsx_id"], "artifact_id": env["xlsx_id"], "sheet": "Summary", "cell": "E2", "quote": "125"}]
        )
        conn.execute("update content_claim set evidence = %s::jsonb where check_id = 'chk_apr_p' and n = 1", (ev_json,))
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}")
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-send-check-approval\"] .evidence-link')")
    cdp.eval("document.querySelector('[data-testid=\"conclave-send-check-approval\"] .evidence-link')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"]')")
    assert cdp.wait_for(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          const tabs = [...(p?.querySelectorAll('button, [role="tab"]') || [])].map(b => b.textContent?.trim());
          return tabs.includes('Cover') && tabs.includes('Summary');
        })()""",
        timeout=15,
    )
    time.sleep(0.5)
    summary_selected = cdp.eval(
        """(() => {
          const p = document.querySelector('[data-testid="evidence-panel"]');
          const findTab = (name) => [...(p?.querySelectorAll('button, [role="tab"]') || [])].find(b => b.textContent?.trim() === name);
          const cover = findTab('Cover');
          const summary = findTab('Summary');
          if (!cover || !summary) return false;
          return summary.getAttribute('aria-selected') === 'true'
            || Number(getComputedStyle(summary).fontWeight || 400) > Number(getComputedStyle(cover).fontWeight || 400)
            || (getComputedStyle(summary).backgroundColor !== getComputedStyle(cover).backgroundColor
                && ['rgb(255, 255, 255)', 'rgb(24, 24, 27)'].includes(getComputedStyle(summary).backgroundColor));
        })()"""
    )
    cdp.key("Escape")
    assert summary_selected, "Send-check EvidenceLink for Summary!E2 did not switch Excel viewer to Summary"


def test_p8_space_aside_dedupes_calculators_and_shows_file_reading_state(env):
    """P8: SpaceAside lists calculators only under Calculators (not duplicated under Files & artifacts)
    and surfaces non-ready text_state badges on uploaded room files."""
    edge: httpx.Client = env["edge"]
    ana = {"X-Conclave-User": "ana"}
    scan_id = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=ana,
        files={"file": ("Scanned_Packet.txt", b"placeholder text", "text/plain")},
        data={"post_message": "false"},
    ).json()["artifact_id"]
    with psycopg.connect(env["db_url"], autocommit=True) as conn:
        conn.execute(
            "update file_text set state = 'no_text', notice = 'Looks like a scan with no selectable text.' where artifact_id = %s",
            (scan_id,),
        )

    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}")
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-aside-files\"]')?.innerText?.includes('Scanned_Packet.txt')")
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-aside-files\"]')?.innerText?.includes('Scan (no text)')")
    state = cdp.eval(
        """(() => {
          const aside = document.querySelector('[data-testid="conclave-aside"]');
          const filesSec = document.querySelector('[data-testid="conclave-aside-files"]');
          return {
            asideHasCalc: Boolean(aside?.innerText.includes('Northwind Rate Shock')),
            filesSecHasCalc: Boolean(filesSec?.innerText.includes('Northwind Rate Shock')),
            filesSecHasScanBadge: Boolean(filesSec?.innerText.includes('Scan (no text)')),
          };
        })()"""
    )
    assert state["asideHasCalc"], "Calculator should appear under Calculators in SpaceAside"
    assert not state["filesSecHasCalc"], f"Calculator must not be duplicated in Files & artifacts: {state}"
    assert state["filesSecHasScanBadge"], f"Non-ready file text_state badge missing in SpaceAside: {state}"


def test_p9_workbook_check_cell_ref_jumps_to_preview_sheet(env):
    """P9: Clicking a formula-check cell tag (Summary!D4) in WorkbookCheckPanel switches to Preview and jumps to Summary."""
    wb = Workbook()
    ws0 = wb.active
    ws0.title = "Cover"
    ws0["A1"] = "Workbook Cover"
    ws = wb.create_sheet("Summary")
    ws["A1"] = "Line item"
    ws["D4"] = "#REF!"
    buf = io.BytesIO()
    wb.save(buf)

    edge: httpx.Client = env["edge"]
    ana = {"X-Conclave-User": "ana"}
    err_xlsx_id = edge.post(
        f"/api/spaces/{env['deal_id']}/files",
        headers=ana,
        files={"file": ("Northwind_Formula_Errors.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"post_message": "false"},
    ).json()["artifact_id"]

    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/spaces/{env['deal_id']}/artifacts/{err_xlsx_id}")
    assert cdp.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"conclave-artifact-drawer\"] button')].find(b => b.textContent?.includes('Formula check')))"
    )
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="conclave-artifact-drawer"] button')].find(b => b.textContent?.includes('Formula check'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "Boolean(document.querySelector('[data-testid=\"conclave-workbook-check\"] button.verif-cell-tag'))",
        timeout=15,
    )
    tag_text = cdp.eval("document.querySelector('[data-testid=\"conclave-workbook-check\"] button.verif-cell-tag')?.textContent?.trim()")
    assert tag_text == "Summary!D4", f"Expected clickable Summary!D4 cell tag, got {tag_text!r}"
    cdp.eval("document.querySelector('[data-testid=\"conclave-workbook-check\"] button.verif-cell-tag')?.click()")
    assert cdp.wait_for(
        """(() => {
          const d = document.querySelector('[data-testid="conclave-artifact-drawer"]');
          const tabs = [...(d?.querySelectorAll('button, [role="tab"]') || [])].map(b => b.textContent?.trim());
          return tabs.includes('Cover') && tabs.includes('Summary');
        })()""",
        timeout=15,
    )
    time.sleep(0.5)
    summary_active = cdp.eval(
        """(() => {
          const d = document.querySelector('[data-testid="conclave-artifact-drawer"]');
          const findTab = (name) => [...(d?.querySelectorAll('button, [role="tab"]') || [])].find(b => b.textContent?.trim() === name);
          const cover = findTab('Cover');
          const summary = findTab('Summary');
          if (!cover || !summary) return false;
          return summary.getAttribute('aria-selected') === 'true'
            || Number(getComputedStyle(summary).fontWeight || 400) > Number(getComputedStyle(cover).fontWeight || 400)
            || (getComputedStyle(summary).backgroundColor !== getComputedStyle(cover).backgroundColor
                && ['rgb(255, 255, 255)', 'rgb(24, 24, 27)'].includes(getComputedStyle(summary).backgroundColor));
        })()"""
    )
    assert summary_active, "Clicking Summary!D4 in Formula check did not switch Excel Preview to Summary sheet"


def test_p7_all_new_pages_at_390px_with_long_names(env):
    """P7 extended: check every new page at 390px with very long room, file, monitor, and person names."""
    core: httpx.Client = env["core"]
    edge: httpx.Client = env["edge"]
    s_url: str = env["s_url"]
    ana = {"X-Conclave-User": "ana"}

    # Add a principal with a very long display name, a very long room name, file name, monitor, calculator, grid, and notification
    long_person = "Alexandria Bartholomew-Montgomery-Fitzwilliam-Smythe Senior Managing Director III"
    long_room = "Project Falcon — Northwind Senior Secured Syndicated Term Loan B Refinancing & Restructuring Committee 2026"
    long_file = "Northwind_Logistics_Holdings_Consolidated_Amended_and_Restated_Credit_Agreement_2026_Final_v12.txt"
    long_monitor = "Northwind Senior Secured First-Lien Net Leverage and Covenant Headroom Weekly Watchlist Alert Monitor"

    core.post(
        f"{s_url}/v1/principals",
        json={"principal_id": "alexlong", "display_name": long_person, "barrier": "public", "groups": ["research", "credit"]},
    ).raise_for_status()
    long_room_id = core.post(
        f"{s_url}/v1/spaces",
        json={"kind": "private", "name": long_room, "created_by": "ana", "members": ["alexlong"]},
    ).json()["space_id"]
    long_file_id = edge.post(
        f"/api/spaces/{long_room_id}/files",
        headers=ana,
        files={"file": (long_file, b"Northwind headroom covenant ratio is 11.5% across all facilities.", "text/plain")},
        data={"post_message": "false"},
    ).json()["artifact_id"]
    long_mon_id = edge.post(
        f"/api/spaces/{long_room_id}/monitors",
        headers=ana,
        json={
            "name": long_monitor,
            "subjects": ["Northwind Logistics International Holdings Corporation"],
            "figures": [{"name": "First-Lien Net Leverage Ratio", "note": "Consolidated credit facility test"}],
            "conditions": [{"type": "above", "limit": "4.5x"}],
            "schedule": {"every": "weekday", "time": "08:00", "timezone": "America/New_York"},
        },
    ).json()["monitor_id"]
    tmpl = edge.get("/api/scenarios/templates", headers=ana).json()[0]
    tmpl_id = tmpl.get("template_id") or tmpl["id"]
    long_sc_id = edge.post(
        f"/api/spaces/{long_room_id}/scenarios",
        headers=ana,
        json={"template_id": tmpl_id, "title": "Northwind Consolidated Interest Rate Shock & Refinancing Sensitivity Calculator"},
    ).json()["scenario_id"]
    long_grid_id = edge.post(
        f"/api/spaces/{long_room_id}/grids",
        headers=ana,
        json={
            "title": "Northwind Syndicated Facility Diligence Review Matrix & Covenant Compliance Grid",
            "artifact_ids": [long_file_id],
            "questions": [{"title": "Covenant Headroom", "question": "What is covenant headroom?", "answer_type": "text"}],
        },
    ).json()["grid_id"]
    # Mention ana from the long-named colleague so Notifications and Morning Brief have long-named content too
    edge.post(
        f"/api/spaces/{long_room_id}/send",
        headers={"X-Conclave-User": "alexlong"},
        json={"text": f"@ana please review {long_file} before committee", "to": "people"},
    ).raise_for_status()

    cdp: _CDP = env["cdp"]
    cdp.set_viewport(390, 844, mobile=True)
    pages = [
        ("monitors_list", "/monitors", "Northwind"),
        ("monitor_detail", f"/monitors/{long_mon_id}", "First-Lien Net Leverage"),
        ("scenarios_list", "/scenarios", "Northwind"),
        ("scenario_detail", f"/scenarios/{long_sc_id}", "Northwind"),
        ("grids_list", "/grids", "Northwind"),
        ("grid_detail", f"/grids/{long_grid_id}", "Covenant Headroom"),
        ("notifications_list", "/notifications", "Notifications"),
        ("notifications_brief", "/notifications/brief", "Morning brief"),
        ("notifications_settings", "/notifications/settings", "Quiet hours"),
        ("search_page", "/search", "Search"),
        ("space_view", f"/spaces/{long_room_id}", "please review"),
    ]
    overflows: dict[str, list[dict]] = {}
    for label, path, marker in pages:
        cdp.goto(f"{env['edge_url']}{path}")
        assert cdp.wait_for(f"document.body.innerText.includes({json.dumps(marker)})", timeout=12), f"Page {label} did not render marker {marker!r}"
        if label == "search_page":
            cdp.eval(
                """(() => {
                  const inp = document.querySelector('input[aria-label="Search query"]');
                  if (inp) {
                    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                    set.call(inp, 'Northwind');
                    inp.dispatchEvent(new Event('input', {bubbles: true}));
                  }
                })()"""
            )
            cdp.wait_for("document.querySelector('[data-testid^=\"search-hit-\"]')", timeout=8)
        time.sleep(0.35)
        ov = cdp.eval(
            """(() => {
              const bad = [];
              const docW = document.documentElement.clientWidth;
              if (document.documentElement.scrollWidth > docW + 4) {
                bad.push({cls: 'html', scrollW: document.documentElement.scrollWidth, clientW: docW});
              }
              for (const el of document.querySelectorAll('.sc-page, .page-view, .grids-page, .grids-scroll, .grid-workspace, .search-page, main')) {
                if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {
                  bad.push({cls: el.className || el.tagName, scrollW: el.scrollWidth, clientW: el.clientWidth});
                }
              }
              return bad;
            })()"""
        )
        if ov:
            overflows[label] = ov
    cdp.set_viewport(1440, 900)
    assert not overflows, f"Horizontal overflow on 390px phone with long names: {overflows}"


def test_p3b_evidence_panel_mentions_stop_review_conflict_diff_and_route_close(env):
    """P3 extended: a file opened outside a room offers room-scoped @mentions (excluding outsiders),
    lets the requester Stop their own running review, opens DiffDrawer on 409 conflict above the panel,
    and closes when navigating to another page or selecting another grid cell."""
    core: httpx.Client = env["core"]
    edge: httpx.Client = env["edge"]
    s_url: str = env["s_url"]
    ana = {"X-Conclave-User": "ana"}

    # Principal outside deal_id — must NOT appear in @mention suggestions for deal_id files
    core.post(
        f"{s_url}/v1/principals",
        json={"principal_id": "outsider", "display_name": "Owen Outsider", "barrier": "public", "groups": ["research"]},
    ).raise_for_status()

    # Upload a markdown file in deal_id and edit it once so v2 exists (triggers 409 conflict when editing v1)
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

    # Create a small review grid in deal_id containing md_up_v1_id (v1) and xlsx_id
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

    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.goto(f"{env['edge_url']}/grids/{md_grid['grid_id']}")
    assert cdp.wait_for("document.querySelector('button[aria-label=\"Open covenant_notes.md\"]')")
    cdp.eval("document.querySelector('button[aria-label=\"Open covenant_notes.md\"]')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"artifact-comments-tab\"]')")

    # 1. Room-scoped @mentions: ben IS suggested, outsider is NOT
    cdp.eval("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"artifact-comments-tab\"]')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] textarea')")
    time.sleep(0.35)
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="evidence-panel"] textarea');
          ta.focus();
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, '@');
          ta.selectionStart = ta.selectionEnd = 1;
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] [role=\"listbox\"]')")
    mentions = cdp.eval(
        """[...document.querySelectorAll('[data-testid="evidence-panel"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in m for m in mentions), f"Expected room member @ben in mention suggestions: {mentions}"
    assert not any("outsider" in m.lower() for m in mentions), f"Non-member outsider leaked into room mentions: {mentions}"

    # 2. Add own comment and start Apply comments -> Stop button must appear for requester (me = ana)
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="evidence-panel"] textarea');
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, '@ben Please tighten leverage wording');
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    time.sleep(0.2)
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] button')].find(b => b.textContent?.trim() === 'Add comment');
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"]')?.innerText?.includes('Please tighten leverage wording')")
    # Open Apply comments modal/drawer and submit
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] button')].find(b => b.textContent?.includes('Apply comments'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start')))",
        timeout=8,
    )
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] button')].find(b => b.textContent?.includes('Run review') || b.textContent?.includes('Apply now') || b.textContent?.includes('Start'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "Boolean([...document.querySelectorAll('[data-testid=\"evidence-panel\"] button')].find(b => b.textContent?.trim() === 'Stop'))",
        timeout=10,
    ), "Stop button missing for own running review inside EvidenceProvider"

    # 3. DirectEditor 409 conflict 'Compare with v2' opens DiffDrawer above evidence-panel
    cdp.eval("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"artifact-edit-tab\"]')?.click()")
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"direct-editor\"] textarea')")
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="evidence-panel"] [data-testid="direct-editor"] textarea');
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, ta.value + '\\nEvidence panel conflict line');
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    time.sleep(0.2)
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] [data-testid="direct-editor"] button')].find(b => b.textContent?.includes('Save as v2'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"evidence-panel\"] [data-testid=\"direct-editor\"] [role=\"alert\"]')")
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="evidence-panel"] [data-testid="direct-editor"] button')].find(b => b.textContent?.includes('Compare with v2'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('.evidence-modal-layer [aria-label=\"Side-by-side diff viewer\"]')")
    # Escape closes DiffDrawer first while keeping evidence-panel open
    cdp.key("Escape")
    assert cdp.wait_for("!document.querySelector('[aria-label=\"Side-by-side diff viewer\"]')")
    assert cdp.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), "Evidence panel should stay open after closing DiffDrawer with Escape"

    # 4. Navigating to another page asks about the text that isn't saved, then closes evidence-panel
    cdp.eval(
        """(() => {
          const nav = [...document.querySelectorAll('nav button, aside button, a')].find(el => el.textContent?.trim() === 'Monitors');
          if (nav) nav.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-confirm\"]')"), "Leaving with unsaved text must ask"
    assert cdp.eval("Boolean(document.querySelector('[data-testid=\"evidence-panel\"]'))"), "The document closed before the answer"
    cdp.eval("[...document.querySelectorAll('[data-testid=\"conclave-confirm\"] button')].find(b => b.textContent === 'Discard').click()")
    assert cdp.wait_for("!document.querySelector('[data-testid=\"evidence-panel\"]')"), "Evidence panel stayed open after navigating to Monitors"
    assert not cdp.eval("Boolean(document.querySelector('[data-testid=\"conclave-confirm\"]'))"), "It must ask only once"


def test_pre_join_thread_and_file_visibility_notices_live_and_newcomer_view(env):
    """W-13 end-to-end in a real browser:
    - Messaging people in a pre-join thread warns before sending with exact natural names,
      excludes newcomers from @mention suggestions, and keeps the notice (without dropping) when typing @chloe.
    - Switching to Ask the agent (by button or @agent) shows the agent notice and still allows sending.
    - Notices appear, change ("Chloe and Dana", "Chloe, Dana and 2 others"), and disappear automatically
      when people join/leave live, when files are added/removed, and when switching audience in room & thread.
    - Newcomer Chloe sees no pre-join thread/file and gets no warnings on post-join threads."""
    core: httpx.Client = env["core"]
    edge: httpx.Client = env["edge"]
    s_url: str = env["s_url"]
    ana = {"X-Conclave-User": "ana"}

    for pid, name in [
        ("chloe", "Chloe"),
        ("dana", "Dana"),
        ("eli", "Eli"),
        ("finn", "Finn"),
    ]:
        core.post(
            f"{s_url}/v1/principals",
            json={"principal_id": pid, "display_name": name, "barrier": "public", "groups": ["research"]},
        ).raise_for_status()

    # Private room starts at epoch 1 with Ana and Ben
    room_id = core.post(
        f"{s_url}/v1/spaces",
        json={"kind": "private", "name": "Project Cedar Private Room", "created_by": "ana", "members": ["ben"]},
    ).json()["space_id"]
    prejoin_file_resp = edge.post(
        f"/api/spaces/{room_id}/files",
        headers=ana,
        files={"file": ("Cedar_Epoch1_Terms.txt", b"Epoch 1 term sheet leverage 4.1x.", "text/plain")},
        data={"post_message": "false"},
    )
    prejoin_file_resp.raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers=ana,
        json={"text": "Epoch 1 thread root on Cedar leverage", "to": "people"},
    ).raise_for_status()

    cdp: _CDP = env["cdp"]
    cdp.set_viewport(1440, 900)
    cdp.eval("localStorage.setItem('conclave.user', 'ana'); localStorage.setItem('conclave-theme', 'light');")
    cdp.goto(f"{env['edge_url']}/spaces/{room_id}")
    assert cdp.wait_for("document.body.innerText.includes('Epoch 1 thread root on Cedar leverage')")

    # 1. Room composer: stage pre-join file before anyone joins -> NO notice yet
    cdp.eval(
        """(() => {
          const ta = document.querySelector('#msg');
          ta.focus();
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, '#Cedar');
          ta.selectionStart = ta.selectionEnd = 6;
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[role=\"listbox\"] [role=\"option\"]')")
    cdp.eval("document.querySelector('[role=\"listbox\"] [role=\"option\"]')?.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))")
    assert cdp.wait_for("document.querySelector('.staged-pill.is-artifact')")
    time.sleep(0.35)
    assert not cdp.eval("Boolean(document.querySelector('[data-testid=\"composer-attachment-notice\"]'))")

    # 2. Chloe joins LIVE while pre-join file is staged -> room composer notice appears by itself!
    core.post(f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}).raise_for_status()
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"composer-attachment-notice\"]')?.innerText?.includes(\"Chloe won't see this message, because the file is from before they joined.\")",
        timeout=10,
    ), "Room composer pre-join file notice did not appear automatically when Chloe joined live"

    # Switch room composer to Ask the agent -> notice switches automatically
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('.composer button[role="radio"]')].find(b => b.textContent?.includes('Ask the agent'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"composer-attachment-notice\"]')?.innerText?.includes(\"The agent can't open this here, because the file is from before Chloe joined.\")",
        timeout=8,
    )

    # Detach the staged file -> notice disappears by itself!
    cdp.eval("document.querySelector('.staged-pill.is-artifact button')?.click()")
    assert cdp.wait_for("!document.querySelector('[data-testid=\"composer-attachment-notice\"]')", timeout=8)

    # Switch room composer back to people mode for clean default
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('.composer button[role="radio"]')].find(b => b.textContent?.includes('Message people'));
          if (btn) btn.click();
        })()"""
    )

    # 3. Open the epoch-1 thread drawer as Ana -> people notice appears immediately
    cdp.eval(
        """(() => {
          const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Epoch 1 thread root on Cedar leverage'));
          const btn = [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"]')")
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"Chloe won't see this reply, because this thread started before they joined.\")",
        timeout=8,
    )

    # 4. @mention suggestions inside pre-join thread offer Ben, NEVER Chloe
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="conclave-thread-drawer"] textarea');
          ta.focus();
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, '@');
          ta.selectionStart = ta.selectionEnd = 1;
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"] [role=\"listbox\"]')")
    suggestions = cdp.eval(
        """[...document.querySelectorAll('[data-testid="conclave-thread-drawer"] [role="listbox"] [role="option"]')].map(el => el.textContent?.trim() || '')"""
    )
    assert any("@ben" in s for s in suggestions), f"Expected @ben in pre-join thread suggestions: {suggestions}"
    assert not any("chloe" in s.lower() for s in suggestions), f"Newcomer Chloe leaked into thread @mentions: {suggestions}"

    # 5. Typing @chloe manually keeps the text intact AND keeps showing the notice
    cdp.eval(
        """(() => {
          const ta = document.querySelector('[data-testid="conclave-thread-drawer"] textarea');
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
          set.call(ta, '@chloe please take a look');
          ta.selectionStart = ta.selectionEnd = ta.value.length;
          ta.dispatchEvent(new Event('input', {bubbles: true}));
        })()"""
    )
    time.sleep(0.25)
    assert cdp.eval("document.querySelector('[data-testid=\"conclave-thread-drawer\"] textarea')?.value") == "@chloe please take a look"
    assert "Chloe won't see this reply, because this thread started before they joined." in (
        cdp.eval("document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText || ''")
    )

    # 6. Switching to Ask the agent in the thread switches notice wording AND still allows sending
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="conclave-thread-drawer"] button[role="radio"]')].find(b => b.textContent?.includes('Ask the agent'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"The agent can't read the start of this thread, because it's from before Chloe joined. Include what it needs in your question.\")",
        timeout=8,
    )
    submit_disabled = cdp.eval("document.querySelector('[data-testid=\"conclave-thread-drawer\"] button[type=\"submit\"]')?.disabled")
    assert submit_disabled is False, "Ask agent submit button must stay enabled in pre-join thread"

    # Switch back to Message people -> notice switches back
    cdp.eval(
        """(() => {
          const btn = [...document.querySelectorAll('[data-testid="conclave-thread-drawer"] button[role="radio"]')].find(b => b.textContent?.includes('Message people'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"Chloe won't see this reply, because this thread started before they joined.\")",
        timeout=8,
    )

    # 7. More newcomers join live -> natural multi-name formatting updates automatically
    core.post(f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "dana", "added_by": "ana"}).raise_for_status()
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"Chloe and Dana won't see this reply, because this thread started before they joined.\")",
        timeout=10,
    )
    core.post(f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "eli", "added_by": "ana"}).raise_for_status()
    core.post(f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "finn", "added_by": "ana"}).raise_for_status()
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"Chloe, Dana and 2 others won't see this reply, because this thread started before they joined.\")",
        timeout=10,
    )

    # 8. Dana, Eli, Finn leave live -> notice narrows back to Chloe; then Chloe leaves -> people notice disappears!
    for pid in ("dana", "eli", "finn"):
        core.delete(f"{s_url}/v1/spaces/{room_id}/members/{pid}").raise_for_status()
    assert cdp.wait_for(
        "document.querySelector('[data-testid=\"thread-visibility-notice\"]')?.innerText?.includes(\"Chloe won't see this reply, because this thread started before they joined.\")",
        timeout=10,
    )
    core.delete(f"{s_url}/v1/spaces/{room_id}/members/chloe").raise_for_status()
    assert cdp.wait_for("!document.querySelector('[data-testid=\"thread-visibility-notice\"]')", timeout=10)

    # 9. Re-add Chloe and check newcomer Chloe's own browser view: sees NO pre-join thread, NO warnings on new threads
    core.post(f"{s_url}/v1/spaces/{room_id}/members", json={"principal_id": "chloe", "added_by": "ana"}).raise_for_status()
    edge.post(
        f"/api/spaces/{room_id}/send",
        headers={"X-Conclave-User": "chloe"},
        json={"text": "Chloe post-join question", "to": "people"},
    ).raise_for_status()

    cdp.eval("localStorage.setItem('conclave.user', 'chloe');")
    cdp.goto(f"{env['edge_url']}/spaces/{room_id}")
    assert cdp.wait_for("document.body.innerText.includes('Chloe post-join question')")
    assert not cdp.eval("document.body.innerText.includes('Epoch 1 thread root on Cedar leverage')")
    cdp.eval(
        """(() => {
          const msg = [...document.querySelectorAll('[id^="msg-"]')].find(el => el.innerText.includes('Chloe post-join question'));
          const btn = [...(msg?.querySelectorAll('button') || [])].find(b => b.textContent?.includes('Reply'));
          if (btn) btn.click();
        })()"""
    )
    assert cdp.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"]')")
    time.sleep(0.4)
    assert not cdp.eval("Boolean(document.querySelector('[data-testid=\"thread-visibility-notice\"]'))")
    # Restore Ana user for any subsequent tests
    cdp.eval("localStorage.setItem('conclave.user', 'ana');")
