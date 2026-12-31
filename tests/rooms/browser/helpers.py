"""End-to-end browser workflow tests against real Postgres, core services, edge-api, and built web app.

Each test exercises real user workflows in headless Chrome and cleans up its servers, browser,
temporary directories, and test database on teardown without disturbing other pytest fixtures.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, HTTPException

from tests.browser_driver import ChromeSession

WEB_DIST = Path(__file__).resolve().parents[3] / "web" / "dist" / "browser"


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


def _wait_text(
    chrome: ChromeSession, text: str, container: str | None = None, *, timeout: float = 12.0
) -> None:
    root = (
        f"document.querySelector({json.dumps(container)})?.innerText"
        if container
        else "document.body.innerText"
    )
    chrome.wait_for(f"Boolean({root}?.includes({json.dumps(text)}))", timeout=timeout, desc=f"text {text!r}")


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
