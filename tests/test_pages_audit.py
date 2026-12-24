"""Headless Chrome tests for `pages` audit findings (A49-A78, A17 web half).

Runs a lightweight in-process FastAPI mock server serving the built `web/dist/browser` bundle
plus controllable `/api/...` and WebSocket endpoints so every UI race, conflict, input,
reconnect, and visibility edge case is deterministic and fast.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
import uvicorn
import websockets.sync.client as ws_sync
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse

WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser"


def _find_chrome() -> str | None:
    for cand in (
        os.environ.get("CHROME_BIN"),
        os.environ.get("CONCLAVE_CHROME_BIN"),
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


class MockAppServer:
    """Controllable mock edge-api + SPA static host for headless Chrome tests."""

    def __init__(self, configure: Callable[[FastAPI], None] | None = None) -> None:
        self.app = FastAPI()
        self.requests: list[dict[str, Any]] = []
        self._register_defaults()
        if configure:
            configure(self.app)
        self._register_spa()
        self.port = _free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self._server = uvicorn.Server(
            uvicorn.Config(self.app, host="127.0.0.1", port=self.port, log_level="error")
        )
        self._thread = threading.Thread(target=self._server.run, daemon=True)
        self._thread.start()
        deadline = time.time() + 10
        while not self._server.started and time.time() < deadline:
            time.sleep(0.02)
        assert self._server.started

    def _register_defaults(self) -> None:
        app = self.app

        @app.get("/api/auth/config")
        def auth_config() -> dict[str, Any]:
            return {"mode": "dev"}

        @app.get("/api/me")
        def me() -> dict[str, Any]:
            return {
                "principal_id": "ana",
                "display_name": "Ana Reyes",
                "email": "ana@example.test",
                "role": "analyst",
                "is_admin": False,
                "active": True,
            }

        @app.get("/api/spaces")
        def spaces() -> list[dict[str, Any]]:
            return [
                {
                    "space_id": "spc_personal",
                    "kind": "personal",
                    "name": "Personal",
                    "member": True,
                    "archived_at": None,
                    "epoch": 1,
                    "unread_count": 0,
                    "mention_count": 0,
                },
                {
                    "space_id": "spc_deal",
                    "kind": "private",
                    "name": "Northwind Credit Desk",
                    "member": True,
                    "archived_at": None,
                    "epoch": 1,
                    "unread_count": 0,
                    "mention_count": 0,
                },
            ]

        @app.get("/api/notifications/unread")
        def unread() -> dict[str, Any]:
            return {
                "unread_notifications": 0,
                "pending_approvals": 0,
                "spaces": {},
            }

        @app.get("/api/inbox")
        def inbox() -> dict[str, Any]:
            return {"approvals": [], "notifications": []}

        @app.get("/api/notifications")
        def notifications() -> dict[str, Any]:
            return {"items": [], "next_cursor": None}

        @app.get("/api/models")
        def models() -> dict[str, Any]:
            return {
                "provider": "mock",
                "default_model": "mock/model",
                "specialist_model": "mock/model",
                "allow_custom": False,
                "models": [{"id": "mock/model", "name": "Mock Model", "group": "Mock", "reasoning": False}],
            }

    def _register_spa(self) -> None:
        @self.app.get("/{full_path:path}")
        def spa(full_path: str) -> Response:
            if full_path.startswith("api/"):
                raise HTTPException(404, f"unmocked api path: /{full_path}")
            candidate = (WEB_DIST / full_path).resolve()
            if full_path and candidate.is_file() and WEB_DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(WEB_DIST / "index.html")

    def stop(self) -> None:
        self._server.should_exit = True
        self._thread.join(timeout=5)


class ChromeSession:
    """Thin persistent CDP controller for headless Chrome."""

    def __init__(self, start_url: str, width: int = 1280, height: int = 900) -> None:
        chrome = _find_chrome()
        if not chrome or not (WEB_DIST / "index.html").exists():
            pytest.skip("Chrome binary or built web/dist/browser not available")
        self.cdp_port = _free_port()
        self.user_dir = tempfile.mkdtemp(prefix="conclave-pages-audit-")
        self.proc = subprocess.Popen(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                f"--remote-debugging-port={self.cdp_port}",
                f"--user-data-dir={self.user_dir}",
                f"--window-size={width},{height}",
                start_url,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        ws_url = None
        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                tabs = httpx.get(f"http://127.0.0.1:{self.cdp_port}/json", timeout=2).json()
                page_tab = next((t for t in tabs if t.get("type") == "page" and t.get("webSocketDebuggerUrl")), None)
                if page_tab:
                    ws_url = page_tab["webSocketDebuggerUrl"]
                    break
            except (httpx.HTTPError, OSError, ValueError):
                time.sleep(0.15)
        assert ws_url, "Chrome CDP did not become ready"
        self.conn = ws_sync.connect(ws_url, open_timeout=5, close_timeout=2, max_size=32 * 1024 * 1024)
        self.conn.__enter__()
        self._seq = 0

    def cdp(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._seq += 1
        sid = self._seq
        self.conn.send(json.dumps({"id": sid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(self.conn.recv(timeout=15))
            if msg.get("id") == sid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error for {method}: {msg['error']}")
                return msg.get("result", {})

    def eval(self, expr: str) -> Any:
        res = self.cdp(
            "Runtime.evaluate",
            {"expression": expr, "returnByValue": True, "awaitPromise": True},
        )
        if "exceptionDetails" in res:
            raise AssertionError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def wait_for(self, predicate_js: str, timeout: float = 10.0) -> Any:
        deadline = time.time() + timeout
        while time.time() < deadline:
            val = self.eval(predicate_js)
            if val:
                return val
            time.sleep(0.1)
        body = self.eval("document.body ? document.body.innerText.slice(0, 600) : '<no body>'")
        href = self.eval("window.location.href")
        raise AssertionError(f"Timed out waiting for: {predicate_js} (url={href}, body={body!r})")

    def sign_in_and_open(self, url: str) -> None:
        self.wait_for("document.readyState === 'complete'")
        self.eval(
            f"""(() => {{
              localStorage.setItem('conclave.user', 'ana');
              localStorage.setItem('conclave.theme', 'light');
              window.location.href = {json.dumps(url)};
              return true;
            }})()"""
        )

    def focus_and_select_all(self, selector: str) -> None:
        ok = self.eval(
            f"""(() => {{
              const el = document.querySelector({json.dumps(selector)});
              if (!el) return false;
              el.focus();
              if (typeof el.select === 'function' && el.type !== 'date') el.select();
              return true;
            }})()"""
        )
        assert ok, f"Element not found: {selector}"

    def press_key(self, key: str, code: str | None = None, text: str | None = None, windows_vk: int = 0) -> None:
        key_down: dict[str, Any] = {"type": "keyDown", "key": key}
        if code:
            key_down["code"] = code
        if windows_vk:
            key_down["windowsVirtualKeyCode"] = windows_vk
            key_down["nativeVirtualKeyCode"] = windows_vk
        if text is not None:
            key_down["text"] = text
            key_down["unmodifiedText"] = text
        self.cdp("Input.dispatchKeyEvent", key_down)
        key_up: dict[str, Any] = {"type": "keyUp", "key": key}
        if code:
            key_up["code"] = code
        if windows_vk:
            key_up["windowsVirtualKeyCode"] = windows_vk
            key_up["nativeVirtualKeyCode"] = windows_vk
        self.cdp("Input.dispatchKeyEvent", key_up)

    def type_text(self, text: str) -> None:
        for ch in text:
            self.cdp("Input.dispatchKeyEvent", {"type": "keyDown", "key": ch, "text": ch, "unmodifiedText": ch})
            self.cdp("Input.dispatchKeyEvent", {"type": "keyUp", "key": ch})

    def clear_input(self, selector: str) -> None:
        self.focus_and_select_all(selector)
        self.press_key("Backspace", code="Backspace", windows_vk=8)

    def close(self) -> None:
        try:
            self.conn.__exit__(None, None, None)
        except Exception:
            pass
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        shutil.rmtree(self.user_dir, ignore_errors=True)


def _sample_scenario_detail() -> dict[str, Any]:
    return {
        "scenario_id": "scn_1",
        "artifact_id": "art_scn_1",
        "series_id": "ser_1",
        "version": 1,
        "parent_scenario_id": None,
        "latest_scenario_id": "scn_1",
        "space_id": "spc_deal",
        "space_name": "Northwind Credit Desk",
        "archived": False,
        "can_edit": True,
        "can_save_export": True,
        "export_save_reason": "",
        "title": "Input Audit Model",
        "description": "Test model for input fields",
        "document": {
            "format": 1,
            "title": "Input Audit Model",
            "periods": {"count": 3, "labels": ["Y1", "Y2", "Y3"]},
            "inputs": [
                {
                    "name": "leverage",
                    "label": "Max Leverage",
                    "type": "multiple",
                    "default": 5,
                    "min": 0,
                    "max": 10,
                    "step": 0.5,
                },
                {
                    "name": "amount",
                    "label": "Facility Size",
                    "type": "currency",
                    "unit": "$m",
                    "default": 100,
                    "min": -1000,
                    "max": 5000,
                    "step": 10,
                },
                {
                    "name": "maturity",
                    "label": "Maturity Date",
                    "type": "date",
                    "default": "2026-06-30",
                    "min": "2020-01-01",
                    "max": "2035-12-31",
                },
                {
                    "name": "ebitda",
                    "label": "Annual EBITDA",
                    "type": "currency",
                    "unit": "$m",
                    "default": [10, 20, 30],
                    "min": -100,
                    "max": 5000,
                    "per_period": True,
                },
            ],
            "formulas": [
                {"name": "doubled", "label": "Doubled Leverage", "formula": "leverage * 2", "format": "multiple"},
                {"name": "total_ebitda", "label": "Total EBITDA", "formula": "sum(ebitda)", "format": "currency", "unit": "$m"},
                {"name": "scaled_amt", "label": "Facility Double", "formula": "amount * 2", "format": "currency", "unit": "$m"},
                {"name": "mat_year", "label": "Maturity Year", "formula": "year(maturity)", "format": "number", "decimals": 0},
            ],
            "outputs": [
                {"name": "doubled", "label": "Doubled Leverage", "format": "multiple"},
                {"name": "total_ebitda", "label": "Total EBITDA", "format": "currency", "unit": "$m"},
                {"name": "scaled_amt", "label": "Facility Double", "format": "currency", "unit": "$m"},
                {"name": "mat_year", "label": "Maturity Year", "format": "number", "decimals": 0},
            ],
            "cases": [],
        },
        "order": [["doubled"], ["total_ebitda"], ["scaled_amt"], ["mat_year"]],
        "per_period": [],
        "results": [],
        "headline": [],
        "working": [],
        "period_rows": [],
        "versions": [
            {
                "scenario_id": "scn_1",
                "series_id": "ser_1",
                "version": 1,
                "parent_scenario_id": None,
                "title": "Input Audit Model",
                "saved_by": "ana",
                "saved_by_name": "Ana Reyes",
                "save_note": "Initial",
                "headline": [],
                "created_at": "2026-12-20T10:00:00Z",
            }
        ],
        "saved_by": "ana",
        "saved_by_name": "Ana Reyes",
        "save_note": "Initial",
        "created_at": "2026-12-20T10:00:00Z",
    }


def test_a49_per_period_inputs_keep_draft_and_decimals():
    """A49: per-period calculator boxes keep typed text ('12.', '-', '', '1,250.5') without dropping '.' or reverting mid-typing."""
    detail = _sample_scenario_detail()

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/scn_1")
        def get_scn() -> dict[str, Any]:
            return detail

        @app.get("/api/spaces/spc_deal/scenarios")
        def list_scn() -> list[dict[str, Any]]:
            return []

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("Boolean(document.querySelector('#sc-pp-ebitda-0'))")

        # 1. Typing "12.5" must keep "12." mid-entry and result in 12.5, NOT 125
        chrome.clear_input("#sc-pp-ebitda-0")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == ""
        chrome.type_text("12.")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12."
        chrome.type_text("5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        # Total EBITDA = 12.5 + 20 + 30 = 62.5
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$62.5m" in out_txt, out_txt

        # 2. Negative sign "-" can be typed and becomes -4.5
        chrome.clear_input("#sc-pp-ebitda-0")
        chrome.type_text("-")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-"
        chrome.type_text("4.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-4.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$45.5m" in out_txt, out_txt

        # 3. Comma-formatted number "1,250.5" stays as typed while editing and updates model
        chrome.clear_input("#sc-pp-ebitda-0")
        chrome.type_text("1,250.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "1,250.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$1,300.5m" in out_txt, out_txt
    finally:
        chrome.close()
        srv.stop()


def test_a50_scalar_inputs_revert_invalid_and_allow_date_typing():
    """A50: typing '12' when max=10 keeps visible reason and reverts to prior value (5, not 1) on blur; dates can be typed."""
    detail = _sample_scenario_detail()

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/scn_1")
        def get_scn() -> dict[str, Any]:
            return detail

        @app.get("/api/spaces/spc_deal/scenarios")
        def list_scn() -> list[dict[str, Any]]:
            return []

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        # 1. Leverage starts at 5 (max 10). Typing "12" must NOT leave 1 on blur and must keep error visible.
        chrome.clear_input("#sc-in-leverage")
        chrome.type_text("12")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "12"
        # Error is visible while editing
        err_while = chrome.eval(
            "document.querySelector('#sc-in-leverage').closest('.sc-input-row').querySelector('[role=\"alert\"]')?.innerText || ''"
        )
        assert "10" in err_while, f"Expected range error while typing '12', got: {err_while!r}"

        # Blur -> reverts to 5 (value before edit), NOT 1, and refusal reason stays visible
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "5"
        doubled_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-doubled\"]').innerText")
        assert "10.00x" in doubled_txt, f"Expected model reverted to 5 (10.00x), got: {doubled_txt!r}"
        err_after = chrome.eval(
            "document.querySelector('#sc-in-leverage').closest('.sc-input-row').querySelector('[role=\"alert\"]')?.innerText || ''"
        )
        assert "10" in err_after, f"Expected refusal reason to remain visible on blur, got: {err_after!r}"

        # 2. Escape restores prior value and clears error
        chrome.clear_input("#sc-in-leverage")
        chrome.type_text("7")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "7"
        chrome.press_key("Escape", code="Escape", windows_vk=27)
        time.sleep(0.1)
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "5"
        doubled_after_esc = chrome.eval("document.querySelector('[data-testid=\"scenario-output-doubled\"]').innerText")
        assert "10.00x" in doubled_after_esc, doubled_after_esc

        # 3. Date box can be typed into without snapping back mid-year
        chrome.eval("document.querySelector('#sc-in-maturity').focus()")
        # Type 09 15 2028 (or YYYY-MM-DD depending on input type)
        input_type = chrome.eval("document.querySelector('#sc-in-maturity').type")
        if input_type == "date":
            # In Chrome date input (en-US mm/dd/yyyy), focus starts at month; ArrowRight moves across segments.
            # Type full date digits directly: month 09, day 15, year 2028.
            chrome.type_text("09152028")
        else:
            chrome.clear_input("#sc-in-maturity")
            chrome.type_text("2028-09-15")
        chrome.eval("document.querySelector('#sc-in-maturity').blur()")
        time.sleep(0.15)
        mat_val = chrome.eval("document.querySelector('#sc-in-maturity').value")
        assert mat_val == "2028-09-15", f"Expected typed date 2028-09-15, got: {mat_val!r}"
        year_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-mat_year\"]').innerText")
        assert "2,028" in year_txt or "2028" in year_txt, year_txt
    finally:
        chrome.close()
        srv.stop()
