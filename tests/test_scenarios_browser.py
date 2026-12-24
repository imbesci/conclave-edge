"""Headless Chrome end-to-end and layout verification for Scenario Calculators (light, dark, and 390px phone)."""

from __future__ import annotations

import base64
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

import httpx
import pytest
import websockets.sync.client as ws_sync
from session_svc import scenario_templates

from .conftest import Served


def _find_chrome() -> str | None:
    for cand in (
        os.environ.get("CHROME_BIN"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome"),
        shutil.which("chromium"),
    ):
        if cand and Path(cand).exists():
            return cand
    return None


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _cdp(ws_url: str, method: str, params: dict | None = None) -> dict:
    with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=32 * 1024 * 1024) as conn:
        conn.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(conn.recv(timeout=15))
            if msg.get("id") == 1:
                return msg.get("result", {})


def _eval(ws_url: str, expr: str):
    res = _cdp(ws_url, "Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
    return res.get("result", {}).get("value")


def _wait_for(ws_url: str, predicate_js: str, timeout: float = 12.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        val = _eval(ws_url, predicate_js)
        if val:
            return val
        time.sleep(0.15)
    body_txt = _eval(ws_url, "document.body ? document.body.innerText.slice(0, 600) : '<no body>'")
    href = _eval(ws_url, "window.location.href")
    raise AssertionError(f"Timed out waiting for: {predicate_js} (url={href}, body={body_txt!r})")


def _screenshot(ws_url: str, path: Path, *, width: int, height: int, scroll_y: int = 0) -> None:
    """Keep one CDP session open across viewport emulation, scroll, and capture so Chrome preserves metrics."""
    with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=32 * 1024 * 1024) as conn:
        seq = 0

        def send(method: str, params: dict | None = None) -> dict:
            nonlocal seq
            seq += 1
            conn.send(json.dumps({"id": seq, "method": method, "params": params or {}}))
            while True:
                msg = json.loads(conn.recv(timeout=15))
                if msg.get("id") == seq:
                    return msg.get("result", {})

        send(
            "Emulation.setDeviceMetricsOverride",
            {"width": width, "height": height, "deviceScaleFactor": 2, "mobile": width <= 430},
        )
        if scroll_y:
            send(
                "Runtime.evaluate",
                {
                    "expression": f"(() => {{ const p = document.querySelector('.sc-page'); if (p) p.scrollTop = {scroll_y}; }})()",
                    "returnByValue": True,
                },
            )
        time.sleep(0.35)
        res = send("Page.captureScreenshot", {"format": "png"})
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(base64.b64decode(res["data"]))


def _check_mobile_overflow_and_capture(ws_url: str, path: Path | None) -> int:
    """Emulate a 390x844 phone within one CDP session, assert overflow, and optionally screenshot."""
    with ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=32 * 1024 * 1024) as conn:
        seq = 0

        def send(method: str, params: dict | None = None) -> dict:
            nonlocal seq
            seq += 1
            conn.send(json.dumps({"id": seq, "method": method, "params": params or {}}))
            while True:
                msg = json.loads(conn.recv(timeout=15))
                if msg.get("id") == seq:
                    return msg.get("result", {})

        send(
            "Emulation.setDeviceMetricsOverride",
            {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True},
        )
        time.sleep(0.35)
        ev = send(
            "Runtime.evaluate",
            {
                "expression": "document.documentElement.scrollWidth - window.innerWidth",
                "returnByValue": True,
            },
        )
        overflow = int(ev.get("result", {}).get("value") or 0)
        if path:
            res = send("Page.captureScreenshot", {"format": "png"})
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(base64.b64decode(res["data"]))
        return overflow


def test_scenarios_ui_in_headless_chrome(stack):
    """Verify chat card, instant sliders, saving a case, templates directory, permission-lost state, and 390px layout."""
    from edge_api.app import app as edge_app

    chrome = _find_chrome()
    web_dist = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser" / "index.html"
    if not chrome or not web_dist.exists():
        pytest.skip("Chrome binary or built web/dist/browser not available")

    core, sess = stack["core"], stack["session"]
    # Seed a room + an agent-authored scenario with a real citation + chat message with scenario card
    room = core.post(
        f"{sess}/v1/spaces",
        json={"kind": "private", "name": "Northwind Credit Desk", "created_by": "ana", "members": ["ben"]},
    ).json()
    space_id = room["space_id"]
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "lead", "version": 12, "tools": ["scenarios.*", "store1.*", "artifacts.*"]},
    ).raise_for_status()
    tid = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": space_id, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    lbl_credit = core.post(
        f"{stack['policy']}/v1/labels:intern", json={"all_of": ["credit"], "any_of": []}
    ).json()["label_id"]
    core.post(
        f"{sess}/v1/tasks/{tid}/reads",
        json={
            "server": "store1",
            "items": [
                {
                    "label_id": lbl_credit,
                    "object_ref": "exp-northwind",
                    "evidence": {"kind": "sql_row", "title": "Northwind Logistics", "fields": {"ebitda": "85m", "debt": "340m"}},
                }
            ],
        },
    ).raise_for_status()

    tpl = scenario_templates.get_template("rate-shock")
    doc = tpl["document"]
    doc["title"] = "Northwind Rate Shock"
    doc["inputs"][0]["source"] = {"server": "store1", "object_ref": "exp-northwind", "quote": "85m"}
    sc = core.post(f"{sess}/v1/tasks/{tid}/scenarios", json={"document": doc}).json()
    sc_id = sc["scenario_id"]
    core.post(
        f"{sess}/v1/tasks/{tid}/deliver",
        json={"body": {"text": "Built an interactive rate shock calculator for Northwind.", "artifacts": [sc_id]}},
    ).raise_for_status()

    edge_srv = Served(edge_app, "edge-scenarios-chrome")
    cdp_port = _free_port()
    user_dir = tempfile.mkdtemp(prefix="conclave-sc-chrome-")
    shot_dir_env = os.environ.get("SCENARIO_SCREENSHOT_DIR")
    shot_dir = Path(shot_dir_env) if shot_dir_env else None

    proc = subprocess.Popen(
        [
            chrome,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--remote-debugging-port={cdp_port}",
            f"--user-data-dir={user_dir}",
            "--window-size=1280,900",
            f"{edge_srv.url}/",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                tabs = httpx.get(f"http://127.0.0.1:{cdp_port}/json", timeout=2).json()
                page_tab = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page_tab:
                    ws_url = page_tab["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.2)
        assert ws_url, "Chrome CDP did not become ready"

        # Wait until the SPA boots to the sign-in screen before writing localStorage on the origin
        _wait_for(ws_url, "Boolean(document.querySelector('[data-testid=\"conclave-sign-in\"]'))")

        # Sign in as Ana in dev mode via localStorage and open the room
        _eval(
            ws_url,
            f"""(() => {{
              localStorage.setItem('conclave.user', 'ana');
              localStorage.setItem('conclave.theme', 'light');
              window.location.href = {json.dumps(f"{edge_srv.url}/spaces/{space_id}")};
              return true;
            }})()""",
        )

        # 1. Room shows Scenario Chat Card with headline outputs + Open calculator button, AND Calculators in aside
        _wait_for(ws_url, "Boolean(document.querySelector('[data-testid=\"scenario-chat-card\"]'))")
        card_text = _eval(ws_url, "document.querySelector('[data-testid=\"scenario-chat-card\"]').innerText")
        assert "Northwind Rate Shock" in card_text and "Open calculator" in card_text
        if shot_dir:
            _screenshot(ws_url, shot_dir / "room-card-light.png", width=1280, height=900)

        # 2. Click "Open calculator" -> navigates to /scenarios/:id
        _eval(
            ws_url,
            """(() => {
              const btns = [...document.querySelectorAll('[data-testid="scenario-chat-card"] button')];
              const openBtn = btns.find(b => b.textContent?.includes('Open calculator'));
              openBtn?.click();
              return Boolean(openBtn);
            })()""",
        )
        _wait_for(ws_url, "Boolean(document.querySelector('[data-testid=\"scenario-view\"]'))")
        assert _eval(ws_url, "window.location.pathname").startswith("/scenarios/")

        # Capture desktop light screenshots (top + lower chart/sensitivity/working area)
        if shot_dir:
            _screenshot(ws_url, shot_dir / "scenario-desktop-light.png", width=1280, height=900)
            _screenshot(ws_url, shot_dir / "scenario-desktop-lower.png", width=1280, height=900, scroll_y=720)

        # 3. Drag/update rate_shock slider -> interest_cover KPI changes INSTANTLY
        before_cover = _eval(ws_url, "document.querySelector('[data-testid=\"scenario-output-interest_cover\"]').innerText")
        _eval(
            ws_url,
            """(() => {
              const el = document.querySelector('#sc-in-rate_shock');
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
              el.focus();
              setter.call(el, '300');
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.blur();
              return true;
            })()""",
        )
        time.sleep(0.2)
        after_cover = _eval(ws_url, "document.querySelector('[data-testid=\"scenario-output-interest_cover\"]').innerText")
        assert before_cover != after_cover, (before_cover, after_cover)
        # Personal unsaved banner appears
        page_text = _eval(ws_url, "document.querySelector('[data-testid=\"scenario-view\"]').innerText")
        assert "private to your screen until you save" in page_text

        # Check plain-word working and sources tabs
        assert "EBITDA" in _eval(ws_url, "document.querySelector('[data-testid=\"scenario-working\"]').innerText")
        _eval(
            ws_url,
            """(() => {
              const tab = [...document.querySelectorAll('[role="tab"]')].find(t => t.textContent?.includes('Sources'));
              tab?.click();
              return Boolean(tab);
            })()""",
        )
        _wait_for(ws_url, "Boolean(document.querySelector('[data-testid=\"scenario-sources\"]'))")
        src_text = _eval(ws_url, "document.querySelector('[data-testid=\"scenario-sources\"]').innerText")
        assert "exp-northwind" in src_text and "Assumption" in src_text

        # 4. Save named case -> creates v2
        _eval(
            ws_url,
            """(() => {
              const b = [...document.querySelectorAll('button')].find(x => x.textContent?.trim() === 'Save case');
              b?.click();
              return Boolean(b);
            })()""",
        )
        _wait_for(ws_url, "Boolean(document.querySelector('#sc-case-name'))")
        _eval(
            ws_url,
            """(() => {
              const el = document.querySelector('#sc-case-name');
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
              setter.call(el, 'Committee +300 bps');
              el.dispatchEvent(new Event('input', { bubbles: true }));
              const saveBtn = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent?.includes('Save v2'));
              saveBtn?.click();
              return Boolean(saveBtn);
            })()""",
        )
        _wait_for(ws_url, "document.querySelector('[data-testid=\"scenario-view\"]')?.innerText.includes('Committee +300 bps')")

        # 5. Dark mode desktop screenshot
        _eval(
            ws_url,
            """(() => {
              document.documentElement.classList.add('dark');
              localStorage.setItem('conclave.theme', 'dark');
              return true;
            })()""",
        )
        if shot_dir:
            _screenshot(ws_url, shot_dir / "scenario-desktop-dark.png", width=1280, height=900)

        # 6. Mobile 390px layout check: no horizontal document overflow!
        _eval(
            ws_url,
            """(() => {
              document.documentElement.classList.remove('dark');
              localStorage.setItem('conclave.theme', 'light');
              return true;
            })()""",
        )
        overflow = _check_mobile_overflow_and_capture(
            ws_url, (shot_dir / "scenario-mobile-390.png") if shot_dir else None
        )
        assert overflow <= 2, f"Horizontal overflow at 390px: {overflow}px"

        # 7. Calculators directory (/scenarios) shows 4 templates and our calculator
        _eval(
            ws_url,
            f"window.location.href = {json.dumps(f'{edge_srv.url}/scenarios')}",
        )
        _wait_for(
            ws_url,
            "document.querySelector('[data-testid=\"scenarios-directory\"]')?.dataset.loading === 'false'",
        )
        dir_text = _eval(ws_url, "document.querySelector('[data-testid=\"scenarios-directory\"]').innerText")
        assert "Rate shock on interest cover" in dir_text
        assert "Exit multiple and IRR for a buyout" in dir_text
        assert "Covenant headroom" in dir_text
        assert "Bond price and duration" in dir_text
        assert "Northwind Rate Shock" in dir_text
        if shot_dir:
            _screenshot(ws_url, shot_dir / "scenarios-dir-light.png", width=1280, height=900)

        # 8. Permission-lost state: sign in as Chloe (non-member) and visit scenario directly -> clean plain-English error
        _eval(
            ws_url,
            f"""(() => {{
              localStorage.setItem('conclave.user', 'chloe');
              window.location.href = {json.dumps(f"{edge_srv.url}/scenarios/{sc_id}")};
              return true;
            }})()""",
        )
        _wait_for(ws_url, "document.body.innerText.includes('Calculator unavailable')")
        denied_text = _eval(ws_url, "document.body.innerText")
        assert "Calculator unavailable" in denied_text
        for forbidden in ("epoch", "label_id", "FIDES"):
            assert forbidden.lower() not in denied_text.lower()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(user_dir, ignore_errors=True)
