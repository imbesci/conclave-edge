"""A real core on local ports, a fake agents API, and the edge app under test."""

from __future__ import annotations

import copy
import os
import re
import socket
import sys
import tempfile
import threading
import time
from typing import Self

import httpx
import psycopg
import pytest
import uvicorn
from fastapi import FastAPI, HTTPException

from tests.clean_database import CleanDatabase

BASE = os.environ.get("CONCLAVE_TEST_PG", "postgresql://postgres@localhost:5432")
DB = os.environ.get("CONCLAVE_TEST_DB", "conclave_edge_test_core")
assert re.fullmatch(r"conclave_edge_test[a-z0-9_]*", DB), (
    f"CONCLAVE_TEST_DB must start with conclave_edge_test: {DB!r}"
)
TOKEN = "test-token"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


_ACTIVE_SERVERS: list[Served] = []


class Served:
    def __init__(self, app, name: str, *, session_scoped: bool = False) -> None:
        self.port = _free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=self.port, log_level="warning")
        )
        self._stopped = False
        self.thread = threading.Thread(target=self.server.run, name=name, daemon=True)
        self.thread.start()
        while not self.server.started:
            time.sleep(0.02)
        if not session_scoped:
            _ACTIVE_SERVERS.append(self)

    def stop(self, timeout: float = 5.0) -> None:
        if self._stopped:
            return
        self._stopped = True
        self.server.should_exit = True
        self.thread.join(timeout=timeout)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_exc) -> None:
        self.stop()


@pytest.fixture(autouse=True)
def _stop_test_servers():
    """Ensure any uvicorn test server started inside a test (and its background workers) stops before the next test."""
    yield
    while _ACTIVE_SERVERS:
        _ACTIVE_SERVERS.pop().stop()


def fake_agents(session_url: str) -> tuple[FastAPI, dict]:
    app = FastAPI()
    seen: dict = {
        "runs": [],
        "routed": [],
        "answered": [],
        "deaf": False,
        "cancelled": [],
        "activity": {},
        "steers": [],
        "steer_records": [],
        "schedules": {},
        "triggered_schedules": [],
        "progress": {},
        "widget_answer": lambda args: {"rows": []},
    }
    headers = {"Authorization": f"Bearer {TOKEN}", "X-Conclave-Service": "agents"}

    @app.post("/v1/widgets/refresh")
    def refresh_widgets(body: dict) -> dict:
        started = httpx.post(f"{session_url}/v1/widget-reads", json=body, headers=headers)
        if started.status_code >= 300:
            raise HTTPException(started.status_code, started.json()["detail"])
        task, reads = started.json()["task_id"], started.json()["reads"]
        results = [{"key": r["key"], **seen["widget_answer"](r["args"])} for r in reads]
        if task:
            httpx.post(
                f"{session_url}/v1/widget-reads/{task}/done", json={"results": results}, headers=headers
            ).raise_for_status()
        preview = next((r for r in results if r["key"] == "preview"), None)
        return {"read": len(reads), **({"preview": preview} if preview else {})}

    @app.get("/v1/models")
    def list_models() -> dict:
        return {
            "provider": "openrouter",
            "default_model": "anthropic/claude-sonnet-4.5",
            "specialist_model": "anthropic/claude-sonnet-4.5",
            "models": [
                {
                    "id": "anthropic/claude-opus-4.6",
                    "name": "Claude Opus 4.6",
                    "group": "Anthropic",
                    "reasoning": True,
                    "thinking_levels": ["off", "low", "medium", "high", "max"],
                },
                {
                    "id": "anthropic/claude-sonnet-4.5",
                    "name": "Claude Sonnet 4.5",
                    "group": "Anthropic",
                    "reasoning": True,
                    "thinking_levels": ["off", "minimal", "low", "medium", "high"],
                },
                {
                    "id": "openai/gpt-5.4",
                    "name": "GPT-5.4",
                    "group": "OpenAI",
                    "reasoning": True,
                    "thinking_levels": ["off", "low", "medium", "high", "xhigh"],
                },
                {
                    "id": "openai/gpt-4.1",
                    "name": "GPT-4.1",
                    "group": "OpenAI",
                    "reasoning": False,
                    "thinking_levels": ["off"],
                },
            ],
        }

    @app.post("/v1/runs", status_code=201)
    def runs(body: dict) -> dict:
        r = httpx.post(
            f"{session_url}/v1/tasks",
            headers=headers,
            json={
                "space_id": body["space_id"],
                "requested_by": body["requested_by"],
                "agent_role": body["role"],
                **({"thread_root_id": body["thread_root_id"]} if body.get("thread_root_id") else {}),
                **{k: body[k] for k in ("source_artifact_ids", "source_taint_label_ids") if body.get(k)},
                **({"check_answer": True} if body.get("check_answer") else {}),
                **({"can_ask": True} if body.get("can_ask") else {}),
            },
        )
        if r.status_code >= 400:
            try:
                detail = r.json().get("detail", r.text)
            except ValueError:
                detail = r.text
            raise HTTPException(r.status_code, detail)
        seen["runs"].append(body)
        return {
            "task_id": r.json()["task_id"],
            "workflow_id": f"conclave-task-{r.json()['task_id']}",
            "epoch": r.json()["epoch"],
        }

    @app.get("/v1/runs/{task_id}")
    def state(task_id: str) -> dict:
        return {
            "phase": "running",
            "activations": 1,
            "pendingApprovals": 0,
            "steps": [],
            "steers": [],
            **seen["progress"],
        }

    @app.post("/v1/runs/{task_id}/steer", status_code=202)
    def steer(task_id: str, body: dict) -> dict:
        steer_id = f"st_fake_{len(seen['steers']) + 1}"
        rec = {
            "steerId": steer_id,
            "rootTaskId": task_id,
            "author": str(body.get("author") or ""),
            "text": str(body.get("text") or ""),
            "applied": False,
        }
        seen["steers"].append((task_id, body))
        seen["steer_records"].append(rec)
        return {"steered": True, "steer": rec}

    @app.post("/v1/runs/{task_id}/cancel", status_code=202)
    def cancel(task_id: str) -> dict:
        if seen["deaf"]:
            raise HTTPException(500, "Temporal is away")
        seen["cancelled"].append(task_id)
        return {"cancelling": True, "told": True}

    @app.post("/v1/runs/activity")
    def activity(body: dict) -> dict:
        if seen["deaf"]:
            raise HTTPException(500, "the database is away")
        return {"runs": {t: seen["activity"].get(t, {"held": False, "steps": 0}) for t in body["task_ids"]}}

    @app.post("/v1/approvals/{approval_id}/decided", status_code=202)
    def decided(approval_id: str) -> dict:
        seen["routed"].append(approval_id)
        return {"routed": True}

    @app.post("/v1/questions/{question_id}/answered", status_code=202)
    def answered(question_id: str) -> dict:
        seen["answered"].append(question_id)
        if seen["deaf"]:
            raise HTTPException(503, "away")
        return {"routed": True}

    @app.post("/v1/schedules/sync")
    def sync_schedule(body: dict) -> dict:
        div = body.get("division_id")
        sid = (
            f"conclave-playbook:div:{div}:{body['slug']}"
            if div
            else f"conclave-playbook:global:{body['slug']}"
        )
        if not (body.get("schedule_cron") or "").strip():
            seen["schedules"].pop(sid, None)
            return {"synced": None}
        st = {
            "schedule_id": sid,
            "playbook_id": body["playbook_id"],
            "paused": not bool(body.get("schedule_enabled")),
            "next_run_at": "2026-12-21T12:00:00Z",
            "last_run_at": None,
            "num_actions": 0,
            "running_actions": 0,
        }
        seen["schedules"][sid] = st
        return {"synced": st}

    @app.get("/v1/schedules")
    def list_schedules(ids: str | None = None) -> list[dict]:
        vals = list(seen["schedules"].values())
        if ids:
            wanted = {x.strip() for x in ids.split(",") if x.strip()}
            return [v for v in vals if v["schedule_id"] in wanted]
        return vals

    @app.post("/v1/schedules/{schedule_id}/trigger", status_code=202)
    def trigger_schedule(schedule_id: str) -> dict:
        seen["triggered_schedules"].append(schedule_id)
        return {"triggered": True, "schedule_id": schedule_id}

    @app.post("/v1/playbooks/{playbook_id}/run", status_code=201)
    def run_playbook(playbook_id: str, body: dict) -> dict:
        r = httpx.post(
            f"{session_url}/v1/playbooks/{playbook_id}/trigger",
            headers=headers,
            json={
                "trigger_kind": "manual",
                "triggered_by": body["requested_by"],
                "space_id": body.get("space_id"),
                "input": body.get("input", ""),
            },
        )
        r.raise_for_status()
        tr = r.json()
        seen["runs"].append(tr)
        return {
            "run_id": tr["run_id"],
            "task_id": tr["task_id"],
            "workflow_id": f"conclave-task-{tr['task_id']}",
            "epoch": tr["epoch"],
        }

    return app, seen


@pytest.fixture(scope="session")
def _services(tmp_path_factory):
    with psycopg.connect(f"{BASE}/postgres", autocommit=True) as conn:
        conn.execute(f"drop database if exists {DB} with (force)")
        conn.execute(f"create database {DB}")
    artifact_dir = tmp_path_factory.mktemp("edge-artifacts")
    os.environ.update(
        CONCLAVE_APP_DB_URL=f"{BASE}/{DB}",
        CONCLAVE_SERVICE_AUTH="static",
        CONCLAVE_SERVICE_TOKEN=TOKEN,
        CONCLAVE_BROKER_KEY_FILE=os.path.join(tempfile.mkdtemp(), "broker.pem"),
        CONCLAVE_ARTIFACT_BASE=f"file://{artifact_dir}",
        CONCLAVE_EDGE_AUTH="dev",
        CONCLAVE_EDGE_DEV_AUTH_OK="1",
        CONCLAVE_LIVE_INTERVAL="0.1",
    )
    from conclave_db import apply_migrations

    apply_migrations(f"{BASE}/{DB}")
    from policy_svc.app import app as policy_app
    from session_svc.app import app as session_app

    session = Served(session_app, "session", session_scoped=True)
    policy = Served(policy_app, "policy", session_scoped=True)
    agents_app, seen = fake_agents(session.url)
    agents = Served(agents_app, "agents", session_scoped=True)
    os.environ.update(
        CONCLAVE_SESSION_URL=session.url, CONCLAVE_POLICY_URL=policy.url, CONCLAVE_AGENTS_URL=agents.url
    )
    if "edge_api.deps" in sys.modules:
        svc = sys.modules["edge_api.deps"].svc
        svc.session, svc.policy, svc.agents = session.url, policy.url, agents.url

    core = httpx.Client(
        headers={"Authorization": f"Bearer {TOKEN}", "X-Conclave-Service": "tests"}, timeout=30
    )
    for g in ["research", "credit", "deal-falcon", "wealth-clients", "equities"]:
        core.post(
            f"{session.url}/v1/groups",
            json={"group_id": g, "display_name": g, "allow_release": g != "deal-falcon"},
        ).raise_for_status()
    for pid, name, groups in [
        ("ana", "Ana Reyes", ["research", "credit", "deal-falcon"]),
        ("ben", "Ben Okafor", ["research", "credit", "wealth-clients"]),
        ("chloe", "Chloe Park", ["research", "equities"]),
    ]:
        core.post(
            f"{session.url}/v1/principals",
            json={"principal_id": pid, "display_name": name, "barrier": "public", "groups": groups},
        ).raise_for_status()
    core.post(
        f"{session.url}/v1/principals",
        json={
            "principal_id": "dana",
            "display_name": "Dana Wu",
            "barrier": "private",
            "groups": ["research", "credit", "deal-falcon"],
        },
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/principals",
        json={
            "principal_id": "elena",
            "display_name": "Elena Novak",
            "barrier": "public",
            "is_compliance": True,
            "groups": ["research"],
        },
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/principals",
        json={
            "principal_id": "frank",
            "display_name": "Frank Lin",
            "barrier": "public",
            "groups": ["research"],
        },
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/divisions",
        json={
            "division_id": "credit",
            "display_name": "Credit Division",
            "group_ids": ["research", "credit"],
        },
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/roles", json={"principal_id": "frank", "role": "platform_admin", "scope_id": "*"}
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/roles",
        json={"principal_id": "ana", "role": "division_admin", "scope_id": "credit"},
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/roles", json={"principal_id": "elena", "role": "compliance_admin", "scope_id": "*"}
    ).raise_for_status()
    for sid, name, adm, by, div in [
        ("div-credit", "Credit Division", [["credit"]], "ana", "credit"),
        ("div-eq", "Equities Division", [["equities"]], "chloe", None),
    ]:
        core.post(
            f"{session.url}/v1/spaces",
            json={
                "kind": "division",
                "name": name,
                "created_by": by,
                "space_id": sid,
                "admission": adm,
                "division_id": div,
            },
        ).raise_for_status()
    core.post(
        f"{session.url}/v1/agent-definitions",
        json={
            "role": "lead",
            "version": 1,
            "tools": [
                "widgets.*",
                "store1.*",
                "room_files.*",
                "skills.load",
                "artifacts.*",
                "sandbox.*",
                "actions.email_send",
            ],
        },
    ).raise_for_status()
    core.post(
        f"{session.url}/v1/agent-definitions",
        json={
            "role": "analyst",
            "version": 1,
            "tools": ["sandbox.*", "artifacts.*", "store1.export", "docs.export"],
        },
    ).raise_for_status()
    try:
        running = {"session": session.url, "policy": policy.url, "core": core, "agents_seen": seen}
        yield running, CleanDatabase(f"{BASE}/{DB}"), copy.deepcopy(seen)
    finally:
        core.close()
        for srv in (agents, policy, session):
            srv.stop()
        from session_svc.live.hub.live_hub import hub

        hub.stop()


@pytest.fixture(scope="module")
def stack(_services):
    """The running services. Every test file starts with only the people, rooms and roles set up above."""
    running, database, nothing_seen = _services
    database.restore()
    running["agents_seen"].clear()
    running["agents_seen"].update(copy.deepcopy(nothing_seen))
    return running


@pytest.fixture(scope="module")
def client(stack):
    from edge_api.app import app
    from fastapi.testclient import TestClient

    return TestClient(app)
