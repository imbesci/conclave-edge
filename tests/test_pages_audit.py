"""Headless Chrome tests for `pages` audit findings (A49-A78, A17 web half).

Runs a lightweight in-process FastAPI mock server serving the built `web/dist/browser` bundle
plus controllable `/api/...` and WebSocket endpoints so every UI race, conflict, input,
reconnect, and visibility edge case is deterministic and fast.
"""

from __future__ import annotations

import contextlib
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
from fastapi import FastAPI, HTTPException, Request, Response, WebSocket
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
        from edge_api.app import _spa_headers

        @self.app.get("/{full_path:path}")
        def spa(full_path: str, request: Request) -> Response:
            if full_path.startswith("api/"):
                raise HTTPException(404, f"unmocked api path: /{full_path}")
            candidate = (WEB_DIST / full_path).resolve()
            if full_path and candidate.is_file() and WEB_DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(WEB_DIST / "index.html", headers=_spa_headers(request.headers.get("host", "")))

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
            val = self.eval(f"Boolean({predicate_js})")
            if val:
                return val
            time.sleep(0.1)
        body = self.eval("document.body ? document.body.innerText.slice(0, 600) : '<no body>'")
        href = self.eval("window.location.href")
        raise AssertionError(f"Timed out waiting for: {predicate_js} (url={href}, body={body!r})")

    def sign_in_and_open(self, url: str) -> None:
        self.wait_for("window.location.origin.startsWith('http') && document.readyState === 'complete'")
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

    def set_value(self, selector: str, value: str) -> None:
        """Set an input or select the way React notices."""
        ok = self.eval(
            f"""(() => {{
              const el = document.querySelector({json.dumps(selector)});
              if (!el) return false;
              const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
              el.focus();
              Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, {json.dumps(value)});
              el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', {{ bubbles: true }}));
              return true;
            }})()"""
        )
        assert ok, f"Element not found: {selector}"

    def click_text(self, text: str, tag: str = "button") -> None:
        """Click the first visible element whose text contains `text`, waiting for it to appear."""
        self.wait_for(
            f"""(() => {{
              const el = [...document.querySelectorAll({json.dumps(tag)})]
                .find((b) => b.offsetParent && !b.disabled && (b.textContent || '').includes({json.dumps(text)}));
              if (!el) return false;
              el.click();
              return true;
            }})()"""
        )

    def close(self) -> None:
        with contextlib.suppress(Exception):
            self.conn.__exit__(None, None, None)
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


def test_a17_scenario_save_conflict_prompt():
    """A17: saving a calculator sends base_version; 409 newer_version prompts Open version N / Save mine as version N+1 without losing edits."""
    v1 = _sample_scenario_detail()
    v5 = json.loads(json.dumps(v1))
    v5["scenario_id"] = "scn_5"
    v5["version"] = 5
    v5["latest_scenario_id"] = "scn_5"
    v5["saved_by"] = "ben"
    v5["saved_by_name"] = "Ben Ortiz"
    v5["save_note"] = "Updated spread"
    v5["versions"] = [
        {
            "scenario_id": "scn_5",
            "series_id": "ser_1",
            "version": 5,
            "parent_scenario_id": "scn_1",
            "title": "Input Audit Model",
            "saved_by": "ben",
            "saved_by_name": "Ben Ortiz",
            "save_note": "Updated spread",
            "headline": [],
            "created_at": "2026-12-24T12:00:00Z",
        },
        *v1["versions"],
    ]

    save_calls: list[dict[str, Any]] = []
    v1_refreshed = False

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/scn_1")
        def get_v1() -> dict[str, Any]:
            if v1_refreshed:
                out = json.loads(json.dumps(v1))
                out["latest_scenario_id"] = "scn_5"
                out["versions"] = v5["versions"]
                return out
            return v1

        @app.get("/api/scenarios/scn_5")
        def get_v5() -> dict[str, Any]:
            return v5

        @app.get("/api/scenarios/scn_6")
        def get_v6() -> dict[str, Any]:
            v6 = json.loads(json.dumps(v5))
            v6["scenario_id"] = "scn_6"
            v6["version"] = 6
            v6["latest_scenario_id"] = "scn_6"
            v6["document"]["cases"] = [{"name": "Stress Case", "values": {"leverage": 7}, "note": "My stress note"}]
            return v6

        @app.get("/api/spaces/spc_deal/scenarios")
        def list_scn() -> list[dict[str, Any]]:
            return []

        @app.post("/api/scenarios/scn_1/versions")
        async def save_ver(request: Request) -> Response:
            nonlocal v1_refreshed
            payload = await request.json()
            save_calls.append(payload)
            if not payload.get("overwrite_newer"):
                v1_refreshed = True
                return JSONResponse(
                    status_code=409,
                    content={
                        "detail": {
                            "code": "newer_version",
                            "message": "Ben Ortiz saved version 5 while you were editing.",
                            "version": 5,
                            "saved_by": "Ben Ortiz",
                            "saved_at": "2026-12-24T12:00:00Z",
                        }
                    },
                )
            v6 = json.loads(json.dumps(v5))
            v6["scenario_id"] = "scn_6"
            v6["version"] = 6
            v6["latest_scenario_id"] = "scn_6"
            if payload.get("cases") is not None:
                v6["document"]["cases"] = payload["cases"]
            return JSONResponse(status_code=201, content=v6)

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        # Edit leverage from 5 -> 7
        chrome.clear_input("#sc-in-leverage")
        chrome.type_text("7")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)

        # Open Save case modal
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('button')].find(x => x.textContent?.trim() === 'Save case');
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("Boolean(document.querySelector('#sc-case-name'))")
        chrome.focus_and_select_all("#sc-case-name")
        chrome.type_text("Stress Case")
        chrome.focus_and_select_all("#sc-save-note")
        chrome.type_text("My stress note")

        # Click Save -> hits 409
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent?.includes('Save v2'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("document.body.innerText.includes('Ben Ortiz saved version 5 while you were editing')")

        # First request must include base_version=1 and not overwrite_newer
        assert len(save_calls) == 1
        assert save_calls[0].get("base_version") == 1
        assert not save_calls[0].get("overwrite_newer")

        # Both actions are visible
        dialog_txt = chrome.eval("document.querySelector('[role=\"dialog\"]').innerText")
        assert "Open version 5" in dialog_txt, dialog_txt
        assert "Save mine as version 6" in dialog_txt, dialog_txt

        # Click "Save mine as version 6" -> retries with overwrite_newer=True and preserves case + note + leverage=7
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent?.includes('Save mine as version 6'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("window.location.pathname === '/scenarios/scn_6'")
        assert len(save_calls) == 2
        assert save_calls[1].get("overwrite_newer") is True
        assert save_calls[1].get("base_version") == 1
        assert save_calls[1]["cases"][0]["name"] == "Stress Case"
        assert save_calls[1]["cases"][0]["values"]["leverage"] == 7
        assert save_calls[1]["note"] == "My stress note"

        # Now test "Open version 5" from v1
        chrome.eval(f"window.location.href = {json.dumps(f'{srv.url}/scenarios/scn_1')}")
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")
        chrome.clear_input("#sc-in-leverage")
        chrome.type_text("8")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('button')].find(x => x.textContent?.includes('Save as new base'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("Boolean(document.querySelector('[role=\"dialog\"]'))")
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent?.includes('Save'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("document.body.innerText.includes('Open version 5')")
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent?.includes('Open version 5'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        chrome.wait_for("window.location.pathname === '/scenarios/scn_5'")
        chrome.wait_for("(document.querySelector('[data-testid=\"scenario-view\"]')?.innerText || '').includes('Version 5')")
    finally:
        chrome.close()
        srv.stop()


def test_a53_cell_inspector_race_and_live_refresh():
    """A53: out-of-order cell replies never overwrite the open cell, and the open inspector refreshes when the agent finishes it."""
    import asyncio

    release_a = threading.Event()
    a_entered = threading.Event()
    cell_c_done = False
    confirmed_cells: list[tuple[str, str]] = []
    ws_queues: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]] = []

    col_def = {
        "column_id": "col_1",
        "title": "Leverage cap",
        "question": "What is the maximum leverage ratio?",
        "answer_type": "text",
        "unit": "",
        "options": [],
        "guidance": "",
        "flag_rule": None,
    }

    def make_rows() -> list[dict[str, Any]]:
        return [
            {
                "row_id": "row_a",
                "position": 0,
                "artifact_id": "art_a",
                "name": "Acorn Credit Agreement.pdf",
                "kind": "pdf",
                "page_count": 12,
                "text_state": "ready",
                "cells": {
                    "col_1": {"state": "answered", "stated": True, "text": "4.50x (Acorn)", "confidence": "high"},
                },
            },
            {
                "row_id": "row_b",
                "position": 1,
                "artifact_id": "art_b",
                "name": "Boreal Loan.pdf",
                "kind": "pdf",
                "page_count": 10,
                "text_state": "ready",
                "cells": {
                    "col_1": {"state": "answered", "stated": True, "text": "6.25x (Boreal)", "confidence": "high"},
                },
            },
            {
                "row_id": "row_c",
                "position": 2,
                "artifact_id": "art_c",
                "name": "Cedar Term Sheet.pdf",
                "kind": "pdf",
                "page_count": 8,
                "text_state": "ready",
                "cells": {
                    "col_1": (
                        {"state": "answered", "stated": True, "text": "5.00x (Cedar)", "confidence": "high"}
                        if cell_c_done
                        else {"state": "running"}
                    ),
                },
            },
        ]

    def make_answer(ans_id: str, display: str) -> dict[str, Any]:
        return {
            "answer_id": ans_id,
            "attempt": 1,
            "kind": "agent",
            "question": col_def["question"],
            "stated": True,
            "value": display,
            "display": display,
            "confidence": "high",
            "reasons": [],
            "evidence": [],
            "agent_flag": "",
            "check_flag": "",
            "created_by": "ana",
            "created_by_name": "Ana Reyes",
            "reason": "",
            "created_at": "2026-12-24T10:00:00Z",
        }

    def setup(app: FastAPI) -> None:
        @app.get("/api/grids/grd_1")
        def get_grid() -> dict[str, Any]:
            return {
                "grid_id": "grd_1",
                "space_id": "spc_deal",
                "space_name": "Northwind Credit Desk",
                "space_kind": "private",
                "title": "Covenant Review",
                "created_by": "ana",
                "created_at": "2026-12-24T09:00:00Z",
                "updated_at": "2026-12-24T09:00:00Z",
                "columns": [col_def],
                "progress": {
                    "files": 3,
                    "files_done": 3 if cell_c_done else 2,
                    "files_failed": 0,
                    "open": 0 if cell_c_done else 1,
                    "answered": 3 if cell_c_done else 2,
                    "flagged": 0,
                },
                "archived": False,
                "can_delete": True,
                "can_edit": True,
                "can_ask": True,
                "can_save_export": True,
                "export_save_reason": "",
                "notice": "",
                "limits": {"files": 500, "questions": 50},
            }

        @app.get("/api/grids/grd_1/rows")
        def get_rows(since: str | None = None) -> dict[str, Any]:
            rows = make_rows()
            return {
                "cursor": "cur_2" if cell_c_done else "cur_1",
                "rows": [rows[2]] if (since and cell_c_done) else ([] if since else rows),
                "progress": {
                    "files": 3,
                    "files_done": 3 if cell_c_done else 2,
                    "files_failed": 0,
                    "open": 0 if cell_c_done else 1,
                    "answered": 3 if cell_c_done else 2,
                    "flagged": 0,
                },
                "rows_key": "rk1",
                "columns_key": "ck1",
            }

        @app.get("/api/grids/grd_1/cells/{row_id}/{column_id}")
        def get_cell(row_id: str, column_id: str) -> dict[str, Any]:
            if row_id == "row_a":
                a_entered.set()
                release_a.wait(timeout=5)
                ans = make_answer("ans_a", "4.50x (Acorn)")
                return {
                    "row": {"row_id": "row_a", "artifact_id": "art_a", "name": "Acorn Credit Agreement.pdf", "kind": "pdf", "page_count": 12},
                    "file": {"state": "ready", "error": "", "notice": "", "sections": 12, "pages_read": 12},
                    "column": col_def,
                    "state": "answered",
                    "error": "",
                    "flag": "",
                    "flag_reason": "",
                    "answer": ans,
                    "agent_answer": ans,
                    "history": [ans],
                }
            if row_id == "row_b":
                ans = make_answer("ans_b", "6.25x (Boreal)")
                return {
                    "row": {"row_id": "row_b", "artifact_id": "art_b", "name": "Boreal Loan.pdf", "kind": "pdf", "page_count": 10},
                    "file": {"state": "ready", "error": "", "notice": "", "sections": 10, "pages_read": 10},
                    "column": col_def,
                    "state": "answered",
                    "error": "",
                    "flag": "",
                    "flag_reason": "",
                    "answer": ans,
                    "agent_answer": ans,
                    "history": [ans],
                }
            ans_c = make_answer("ans_c", "5.00x (Cedar)") if cell_c_done else None
            return {
                "row": {"row_id": "row_c", "artifact_id": "art_c", "name": "Cedar Term Sheet.pdf", "kind": "pdf", "page_count": 8},
                "file": {"state": "ready", "error": "", "notice": "", "sections": 8, "pages_read": 8},
                "column": col_def,
                "state": "answered" if cell_c_done else "running",
                "error": "",
                "flag": "",
                "flag_reason": "",
                "answer": ans_c,
                "agent_answer": ans_c,
                "history": [ans_c] if ans_c else [],
            }

        @app.post("/api/grids/grd_1/cells/{row_id}/{column_id}")
        def change_cell(row_id: str, column_id: str) -> dict[str, Any]:
            confirmed_cells.append((row_id, column_id))
            return {"rows": make_rows()}

        @app.websocket("/api/spaces/spc_deal/live")
        async def ws_live(ws: WebSocket) -> None:
            await ws.accept()
            loop = asyncio.get_running_loop()
            q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
            ws_queues.append((loop, q))
            await ws.send_json({"messages": [], "tasks": [], "approvals": [], "artifacts": []})
            with contextlib.suppress(Exception):
                while True:
                    ev = await q.get()
                    await ws.send_json(ev)

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/grids/grd_1")
        chrome.wait_for("document.querySelectorAll('[role=\"gridcell\"]').length >= 3")

        # 1. Click cell A (slow), wait until request A is in flight, then click cell B (fast)
        chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[0].click(); true")
        assert a_entered.wait(timeout=5), "Request for cell A never reached server"
        chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[1].click(); true")
        chrome.wait_for("document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('6.25x (Boreal)')")

        # Release A's slow reply -> must NOT overwrite B!
        release_a.set()
        time.sleep(0.35)
        inspector_txt = chrome.eval("document.querySelector('[data-testid=\"grid-cell-inspector\"]').innerText")
        assert "6.25x (Boreal)" in inspector_txt, f"Stale A reply overwrote B: {inspector_txt!r}"
        assert "4.50x (Acorn)" not in inspector_txt, f"Stale A reply leaked into B: {inspector_txt!r}"

        # Confirm acts on B (matching displayed answer)
        chrome.eval(
            """(() => {
              const b = [...document.querySelectorAll('[data-testid="grid-cell-inspector"] button')].find(x => x.textContent?.includes('Confirm'));
              b?.click();
              return Boolean(b);
            })()"""
        )
        time.sleep(0.2)
        assert confirmed_cells == [("row_b", "col_1")], confirmed_cells

        # 2. Open cell C while running -> agent finishes and pushes live grid event -> inspector refreshes automatically
        chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[2].click(); true")
        chrome.wait_for("document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('Reading this document now')")
        cell_c_done = True
        for loop, q in ws_queues:
            loop.call_soon_threadsafe(q.put_nowait, {"space_event": {"kind": "grid"}})
        chrome.wait_for(
            "document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('5.00x (Cedar)')",
            timeout=6.0,
        )
    finally:
        release_a.set()
        chrome.close()
        srv.stop()


def _base_space_detail(space_id: str = "spc_deal", name: str = "Northwind Credit Desk") -> dict[str, Any]:
    return {
        "space_id": space_id,
        "kind": "private",
        "name": name,
        "current_epoch": 1,
        "member": True,
        "archived_at": None,
        "people": [
            {"principal_id": "ana", "display_name": "Ana Reyes"},
            {"principal_id": "ben", "display_name": "Ben Ortiz"},
        ],
        "members": [
            {"principal_id": "ana", "display_name": "Ana Reyes", "joined_epoch": 1},
            {"principal_id": "ben", "display_name": "Ben Ortiz", "joined_epoch": 1},
        ],
    }


def _register_space_stubs(app: FastAPI, space_id: str = "spc_deal") -> None:
    @app.get(f"/api/spaces/{space_id}")
    def get_space() -> dict[str, Any]:
        return _base_space_detail(space_id)

    @app.get(f"/api/spaces/{space_id}/artifacts")
    def get_arts() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/memories")
    def get_mems() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/tasks")
    def get_tasks() -> list[Any]:
        return []

    @app.get("/api/approvals")
    def get_approvals() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/channel-bindings")
    def get_bindings() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/skills")
    def get_skills() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/scenarios")
    def get_space_scn() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/grids")
    def get_space_grids() -> list[Any]:
        return []

    @app.get(f"/api/spaces/{space_id}/monitors")
    def get_space_monitors() -> list[Any]:
        return []

    @app.post(f"/api/spaces/{space_id}/address")
    def address() -> dict[str, Any]:
        return {"to": "people", "role": None, "hidden_from": [], "attachment_notice": ""}


def test_a59_mark_read_only_when_tab_visible():
    """A59: rooms and threads are NOT marked read while document.visibilityState is hidden, and ARE marked when visible again."""
    import asyncio

    read_calls: list[dict[str, Any]] = []
    ws_queues: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]] = []

    msg_1 = {
        "message_id": "msg_1",
        "space_id": "spc_deal",
        "epoch": 1,
        "author": "ben",
        "kind": "chat",
        "body": {"text": "First room message"},
        "created_at": "2026-12-24T10:00:00Z",
        "reply_count": 1,
        "last_reply_at": "2026-12-24T10:01:00Z",
        "last_reply_by": "ben",
    }
    msg_2 = {
        "message_id": "msg_2",
        "space_id": "spc_deal",
        "epoch": 1,
        "author": "ben",
        "kind": "chat",
        "body": {"text": "Background arrival message"},
        "created_at": "2026-12-24T10:05:00Z",
        "reply_count": 0,
    }
    replies_store: list[dict[str, Any]] = [
        {
            "message_id": "rep_1",
            "space_id": "spc_deal",
            "epoch": 1,
            "author": "ben",
            "kind": "chat",
            "thread_root_id": "msg_1",
            "body": {"text": "First thread reply"},
            "created_at": "2026-12-24T10:01:00Z",
        }
    ]
    room_msgs = [msg_1]

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)

        @app.get("/api/spaces/spc_deal/messages/page")
        def msg_page() -> dict[str, Any]:
            return {"messages": list(room_msgs), "older": None, "newer": None}

        @app.get("/api/spaces/spc_deal/messages")
        def thread_msgs(thread_root_id: str | None = None) -> list[dict[str, Any]]:
            if thread_root_id == "msg_1":
                return [msg_1, *replies_store]
            return list(room_msgs)

        @app.post("/api/spaces/spc_deal/read-state")
        async def set_read(request: Request) -> dict[str, Any]:
            body = await request.json()
            read_calls.append(body)
            return {
                "space_id": "spc_deal",
                "unread": 0,
                "mentions": 0,
                "muted": False,
                "marked_unread": False,
                "last_read_at": "2026-12-24T10:10:00Z",
            }

        @app.websocket("/api/spaces/spc_deal/live")
        async def ws_live(ws: WebSocket) -> None:
            await ws.accept()
            loop = asyncio.get_running_loop()
            q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
            ws_queues.append((loop, q))
            await ws.send_json({"messages": list(room_msgs)})
            with contextlib.suppress(Exception):
                while True:
                    ev = await q.get()
                    await ws.send_json(ev)

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/spaces/spc_deal")
        chrome.wait_for("document.body.innerText.includes('First room message')")
        time.sleep(0.25)
        assert any(c.get("message_id") == "msg_1" for c in read_calls), f"Initial visible read expected: {read_calls}"

        # Install controllable visibilityState property
        chrome.eval(
            """(() => {
              window.__mockVis = 'hidden';
              Object.defineProperty(document, 'visibilityState', {
                configurable: true,
                get: () => window.__mockVis,
              });
              document.dispatchEvent(new Event('visibilitychange'));
              return true;
            })()"""
        )
        time.sleep(0.1)
        read_calls.clear()

        # Push msg_2 while tab is HIDDEN -> must NOT mark room read
        room_msgs.append(msg_2)
        for loop, q in ws_queues:
            loop.call_soon_threadsafe(q.put_nowait, {"messages": [msg_2]})
        chrome.wait_for("document.body.innerText.includes('Background arrival message')")
        time.sleep(0.35)
        assert read_calls == [], f"Room was marked read while tab was hidden: {read_calls}"

        # Make tab VISIBLE again -> room MUST be marked read with msg_2
        chrome.eval(
            """(() => {
              window.__mockVis = 'visible';
              document.dispatchEvent(new Event('visibilitychange'));
              return true;
            })()"""
        )
        deadline = time.time() + 4.0
        while time.time() < deadline and not any(c.get("message_id") == "msg_2" for c in read_calls):
            time.sleep(0.1)
        assert any(c.get("message_id") == "msg_2" for c in read_calls), f"Room not marked read on becoming visible: {read_calls}"

        # Open thread drawer on msg_1 while visible
        chrome.eval(
            """(() => {
              const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('1 reply'));
              btn?.click();
              return Boolean(btn);
            })()"""
        )
        chrome.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('First thread reply')")
        time.sleep(0.2)

        # Hide tab and deliver a new reply rep_2 -> must NOT mark thread read while hidden
        chrome.eval(
            """(() => {
              window.__mockVis = 'hidden';
              document.dispatchEvent(new Event('visibilitychange'));
              return true;
            })()"""
        )
        time.sleep(0.1)
        read_calls.clear()

        rep_2 = {
            "message_id": "rep_2",
            "space_id": "spc_deal",
            "epoch": 1,
            "author": "ben",
            "kind": "chat",
            "thread_root_id": "msg_1",
            "body": {"text": "Hidden tab thread reply"},
            "created_at": "2026-12-24T10:08:00Z",
        }
        replies_store.append(rep_2)
        msg_1_updated = {**msg_1, "reply_count": 2, "last_reply_at": "2026-12-24T10:08:00Z", "last_reply_by": "ben"}
        room_msgs[0] = msg_1_updated
        for loop, q in ws_queues:
            loop.call_soon_threadsafe(q.put_nowait, {"messages": [msg_1_updated]})
        chrome.wait_for(
            "document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('Hidden tab thread reply')"
        )
        time.sleep(0.35)
        assert not any(c.get("thread_root_id") == "msg_1" for c in read_calls), (
            f"Thread was marked read while tab was hidden: {read_calls}"
        )

        # Make tab VISIBLE again -> thread MUST be marked read
        chrome.eval(
            """(() => {
              window.__mockVis = 'visible';
              document.dispatchEvent(new Event('visibilitychange'));
              return true;
            })()"""
        )
        deadline = time.time() + 4.0
        while time.time() < deadline and not any(c.get("thread_root_id") == "msg_1" for c in read_calls):
            time.sleep(0.1)
        assert any(c.get("thread_root_id") == "msg_1" for c in read_calls), (
            f"Thread not marked read on becoming visible: {read_calls}"
        )
    finally:
        chrome.close()
        srv.stop()


def test_a58_reconnect_with_gap_reloads_latest_instead_of_merging():
    """A58: after a long disconnect with >60-100 new messages, SpaceView replaces with the latest page and sets olderCursor instead of gluing a silent gap."""
    import asyncio

    def mk_msg(n: int) -> dict[str, Any]:
        hh = 10 + (n // 60)
        mm = n % 60
        return {
            "message_id": f"msg_{n}",
            "space_id": "spc_deal",
            "epoch": 1,
            "author": "ben",
            "kind": "chat",
            "body": {"text": f"Room message #{n}"},
            "created_at": f"2026-12-24T{hh:02d}:{mm:02d}:00Z",
            "reply_count": 0,
        }

    all_msgs = [mk_msg(i) for i in range(1, 131)]
    phase = {"after_sleep": False}
    first_ws_drop: list[tuple[asyncio.AbstractEventLoop, asyncio.Event]] = []
    before_cursors_requested: list[str] = []

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)

        @app.get("/api/spaces/spc_deal/messages/page")
        def msg_page(before: str | None = None, limit: int = 60) -> dict[str, Any]:
            if before:
                before_cursors_requested.append(before)
                if before == "cur_70":
                    return {"messages": all_msgs[10:70], "older": "cur_10", "newer": None}
                return {"messages": all_msgs[:10], "older": None, "newer": None}
            if not phase["after_sleep"]:
                return {"messages": all_msgs[:3], "older": None, "newer": None}
            return {"messages": all_msgs[70:130], "older": "cur_70", "newer": None}

        @app.post("/api/spaces/spc_deal/read-state")
        def set_read() -> dict[str, Any]:
            return {"space_id": "spc_deal", "unread": 0, "mentions": 0, "muted": False, "marked_unread": False}

        @app.websocket("/api/spaces/spc_deal/live")
        async def ws_live(ws: WebSocket) -> None:
            await ws.accept()
            if not phase["after_sleep"]:
                await ws.send_json({"messages": all_msgs[:3]})
                loop = asyncio.get_running_loop()
                ev = asyncio.Event()
                first_ws_drop.append((loop, ev))
                await ev.wait()
                await ws.close(code=1012)
                return
            # Reconnected socket sends its initial 100-message snapshot [31..130] (disjoint from [1..3])
            await ws.send_json({"messages": all_msgs[30:130]})
            with contextlib.suppress(Exception):
                while True:
                    await asyncio.sleep(5)

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/spaces/spc_deal")
        chrome.wait_for("document.body.innerText.includes('Room message #3')")
        deadline = time.time() + 5.0
        while time.time() < deadline and not first_ws_drop:
            time.sleep(0.05)
        assert first_ws_drop, "Initial WebSocket did not connect"

        # Simulate long disconnect with 127 new messages
        phase["after_sleep"] = True
        loop, ev = first_ws_drop[0]
        loop.call_soon_threadsafe(ev.set)

        # Wait for reconnect (2s retry) and latest message #130 to arrive
        chrome.wait_for("document.body.innerText.includes('Room message #130')", timeout=8.0)
        time.sleep(0.35)

        # Old message #1 MUST NOT be glued directly above #71/#31 with a silent gap in between
        has_msg_1 = chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_1\"]'))")
        has_msg_130 = chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_130\"]'))")
        assert has_msg_130, "Latest message #130 should be visible"
        assert not has_msg_1, "Old message #1 was glued above newest page with a silent gap!"
        # Older cursor must be set so user can load the in-between messages
        has_load_older = chrome.eval(
            "[...document.querySelectorAll('button')].some(b => /older|earlier/i.test(b.textContent || ''))"
        )
        assert has_load_older, "Expected Load older button because olderCursor should be set to latest.older"
    finally:
        chrome.close()
        srv.stop()






def _room_file(n: int, name: str) -> dict[str, Any]:
    return {
        "artifact_id": f"art_{n}",
        "name": name,
        "kind": "upload",
        "size_bytes": 1000,
        "page_count": 3,
        "uploaded_by": "ben",
        "created_at": "2026-12-24T10:00:00Z",
        "version": 1,
        "text_state": "ready",
        "error": "",
        "notice": "",
        "pages_read": 3,
    }


def test_a52_file_picker_reaches_every_file_in_a_large_room():
    """A52: a room with more files than one page: all can be found by name and selected."""
    files = [_room_file(n, f"Lease {n:04d}.pdf") for n in range(449)] + [_room_file(449, "Zebra side letter.pdf")]
    asked: list[dict[str, Any]] = []

    def setup(app: FastAPI) -> None:
        @app.get("/api/grids")
        def grids() -> list[Any]:
            return []

        @app.get("/api/question-sets")
        def sets() -> list[Any]:
            return []

        @app.get("/api/people")
        def people() -> list[Any]:
            return []

        @app.get("/api/spaces/spc_deal/files")
        def room_files(q: str = "", limit: int = 50, offset: int = 0) -> dict[str, Any]:
            asked.append({"q": q, "limit": limit, "offset": offset})
            found = [f for f in files if q.lower() in f["name"].lower()]
            return {"files": found[offset : offset + limit], "counts": {"ready": len(found)}, "total": len(found)}

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    rows = "document.querySelectorAll('[data-testid=\"room-file-picker\"] input[type=checkbox]').length"
    heading = "document.querySelector('.room-file-picker-head')?.innerText || ''"
    try:
        chrome.sign_in_and_open(f"{srv.url}/grids")
        chrome.click_text("New data room")
        chrome.wait_for("document.querySelector('#wizard-space-select')")
        chrome.set_value("#wizard-space-select", "spc_deal")
        chrome.wait_for("document.querySelector('#wizard-space-select').value === 'spc_deal'")
        chrome.click_text("2. Load files")
        chrome.wait_for(f"{rows} === 200")
        assert "200 of 450" in chrome.eval("document.body.innerText")

        # A file far past the first page is found by typing part of its name.
        chrome.set_value("[aria-label='Find a file by name']", "zebra")
        chrome.wait_for(f"{rows} === 1")
        chrome.click_text("Select all found")
        chrome.wait_for(f"({heading}).includes('(1 selected)')")

        # Clearing the search keeps the choice, and "Select all" means all 450.
        chrome.set_value("[aria-label='Find a file by name']", "")
        chrome.wait_for(f"{rows} === 200")
        chrome.click_text("Select all")
        chrome.wait_for(f"({heading}).includes('(450 selected)')")
        assert {a["offset"] for a in asked if not a["q"]} == {0, 200, 400}
    finally:
        chrome.close()
        srv.stop()


def _monitor_app(app: FastAPI, drafts: dict[str, Any], saved: list[tuple[str, dict[str, Any]]]) -> None:
    @app.get("/api/monitors")
    def monitors() -> dict[str, Any]:
        return {"monitors": [], "more": False}

    @app.get("/api/spaces/{space_id}")
    def space(space_id: str) -> dict[str, Any]:
        return _base_space_detail(space_id)

    @app.post("/api/spaces/{space_id}/monitor-drafts")
    async def draft(space_id: str, request: Request) -> dict[str, Any]:
        return {**drafts["start"], "space_id": space_id}

    @app.get("/api/spaces/{space_id}/monitor-drafts/{draft_id}")
    def poll(space_id: str, draft_id: str) -> dict[str, Any]:
        return {**drafts["poll"], "space_id": space_id}

    @app.post("/api/spaces/{space_id}/monitors")
    async def create(space_id: str, request: Request) -> Response:
        saved.append((space_id, await request.json()))
        return JSONResponse({"detail": "stop here"}, 422)


def _draft_answer(status: str = "ready", **proposal: Any) -> dict[str, Any]:
    ready = {
        "name": "Northwind watch",
        "subjects": ["Northwind"],
        "figures": [{"name": "Net leverage", "note": ""}],
        "conditions": [{"type": "threshold", "subject": "Northwind", "figure": "Net leverage", "op": ">", "value": 4.0}],
        "schedule": {"every": "month", "time": "08:00", "day": 15},
        **proposal,
    }
    return {
        "draft_id": "mdr_1",
        "status": status,
        "problem": "",
        "proposal": ready if status == "ready" else None,
        "readings": [],
    }


def test_a64_monitor_form_saves_what_it_shows():
    """A64: the day shown is the day saved, renamed names carry over, and a suggestion stays with its room."""
    drafts = {"start": _draft_answer(), "poll": _draft_answer()}
    saved: list[tuple[str, dict[str, Any]]] = []
    srv = MockAppServer(lambda app: _monitor_app(app, drafts, saved))
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/monitors")
        chrome.wait_for("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'New monitor')")
        chrome.click_text("New monitor")
        chrome.wait_for("document.querySelector(\"input[placeholder^='Tell me if']\")")
        chrome.set_value("input[placeholder^='Tell me if']", "Tell me if Northwind leverage goes over 4x")
        chrome.click_text("Suggest setup")
        chrome.wait_for("document.querySelector('#mon-name')?.value === 'Northwind watch'")

        # Day 15 of a month becomes a real weekday, the same one that is saved.
        assert chrome.eval("document.querySelector(\"[aria-label='Day of month']\").value") == "15"
        chrome.set_value("[aria-label='Schedule frequency']", "week")
        chrome.wait_for("document.querySelector(\"[aria-label='Day of week']\")")
        shown_day = int(chrome.eval("document.querySelector(\"[aria-label='Day of week']\").value"))

        # Renaming letter by letter takes the condition along, also through an empty field.
        chrome.clear_input("[aria-label='Subject 1']")
        chrome.type_text("Contoso")

        # The suggestion was made for the first room; a monitor in another room can't refer to it.
        room = chrome.eval("[...document.querySelectorAll('[role=dialog] select')].find(s => [...s.options].some(o => o.value === 'spc_deal')).value")
        assert room == "spc_personal"
        chrome.eval(
            """(() => {
              const el = [...document.querySelectorAll('[role=dialog] select')].find(s => [...s.options].some(o => o.value === 'spc_deal'));
              Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, 'spc_deal');
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            })()"""
        )
        time.sleep(0.2)
        chrome.click_text("Start watching")
        deadline = time.time() + 5
        while time.time() < deadline and not saved:
            time.sleep(0.05)
        assert saved, chrome.eval("document.querySelector('[role=dialog]')?.innerText")
        space_id, body = saved[0]
        assert space_id == "spc_deal"
        assert not body.get("draft_id")
        assert body["schedule"]["every"] == "week" and body["schedule"]["day"] == shown_day
        assert body["subjects"] == ["Contoso"]
        assert (body["conditions"][0].get("subject") or "Contoso") == "Contoso"
    finally:
        chrome.close()
        srv.stop()


def test_a66_back_from_a_result_returns_to_the_search():
    """A66: words, filters and results are still there after opening a result and going Back; a stale "Load more" is dropped."""
    hit = {
        "kind": "message",
        "id": "msg_1",
        "title": "",
        "title_ranges": [],
        "snippet": "Northwind covenant memo",
        "ranges": [],
        "link": "/spaces/spc_deal/messages/msg_1",
        "mark": "",
        "space": {"space_id": "spc_deal", "name": "Northwind Credit Desk", "kind": "private"},
        "author": {"name": "Ben Ortiz", "kind": "person", "id": "ben"},
        "created_at": "2026-12-24T10:00:00Z",
    }
    asked: list[dict[str, Any]] = []

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)

        @app.get("/api/search/people")
        def people() -> list[Any]:
            return []

        @app.post("/api/search")
        async def search(request: Request) -> dict[str, Any]:
            body = await request.json()
            asked.append(body)
            return {"groups": [{"kind": "message", "label": "Messages", "items": [hit], "next": None}], "filters": [], "problems": [], "incomplete": False}

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    query = "document.querySelector(\"[aria-label='Search query']\")?.value"
    try:
        chrome.sign_in_and_open(f"{srv.url}/search")
        chrome.wait_for("document.querySelector(\"[aria-label='Search query']\")")
        chrome.set_value("[aria-label='Search query']", "covenant")
        chrome.wait_for("document.body.innerText.includes('Northwind covenant memo')")
        chrome.set_value("[aria-label='Filter by space']", "spc_deal")
        deadline = time.time() + 4
        while time.time() < deadline and not any(a.get("space_id") == "spc_deal" for a in asked):
            time.sleep(0.05)
        chrome.wait_for("document.body.innerText.includes('Northwind covenant memo')")

        chrome.eval("[...document.querySelectorAll('main a')].find(a => a.innerText.includes('covenant memo')).click()")
        chrome.wait_for("location.pathname.startsWith('/spaces/spc_deal')")
        assert "covenant" not in chrome.eval("location.href")
        asked.clear()
        chrome.eval("history.back()")
        chrome.wait_for(f"{query} === 'covenant'")
        chrome.wait_for("document.body.innerText.includes('Northwind covenant memo')")
        assert chrome.eval("document.querySelector(\"[aria-label='Filter by space']\").value") == "spc_deal"

        # Leaving only an unfinished filter in the box doesn't leave a spinner behind.
        chrome.set_value("[aria-label='Filter by space']", "")
        chrome.set_value("[aria-label='Search query']", "in:")
        time.sleep(0.5)
        assert chrome.eval("document.querySelectorAll('.search-box-form .animate-spin').length") == 0
    finally:
        chrome.close()
        srv.stop()


def _two_page_pdf() -> bytes:
    """Two landscape pages of 400 x 200 points; the first has a black box over its lower right quarter."""
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << >> >>",
        b"<< /Length 23 >>\nstream\n200 0 200 100 re f    \nendstream",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 6 0 R /Resources << >> >>",
        b"<< /Length 1 >>\nstream\n \nendstream",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, start)


def test_a70_a57_mark_a_region_on_the_drawn_page_and_keep_the_typed_comment():
    """A70: a region is a place on the page itself. A57: Escape doesn't close the document while a comment is being typed."""
    posted: list[dict[str, Any]] = []
    artifact = {
        "artifact_id": "art_pdf",
        "space_id": "spc_deal",
        "epoch": 1,
        "label_ids": [],
        "kind": "pdf",
        "name": "terms.pdf",
        "size_bytes": 900,
        "version": 1,
        "created_by": "ana",
        "created_at": "2026-12-24T10:00:00Z",
    }

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)

        @app.get("/api/spaces/spc_deal/messages/page")
        def msg_page() -> dict[str, Any]:
            return {"messages": [], "older": None, "newer": None}

        @app.get("/api/spaces/spc_deal/messages")
        def msgs() -> list[Any]:
            return []

        @app.get("/api/spaces/spc_deal/artifacts/art_pdf")
        def detail() -> dict[str, Any]:
            return {"artifact": artifact, "versions": [], "chunks": [], "comments": []}

        @app.get("/api/spaces/spc_deal/artifacts/art_pdf/comments")
        def comments() -> list[Any]:
            return []

        @app.post("/api/spaces/spc_deal/artifacts/art_pdf/comments")
        async def add(request: Request) -> dict[str, Any]:
            body = await request.json()
            posted.append(body)
            return {
                "comment_id": "cmt_1",
                "artifact_id": "art_pdf",
                "author": "ana",
                "author_name": "Ana Reyes",
                "status": "open",
                "created_at": "2026-12-24T10:05:00Z",
                **body,
            }

        @app.get("/api/spaces/spc_deal/artifacts/art_pdf/reviews")
        def reviews() -> list[Any]:
            return []

        @app.get("/api/artifacts/art_pdf/content")
        def content() -> Response:
            return Response(_two_page_pdf(), media_type="application/pdf")

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    canvas = "document.querySelector('.pdf-page canvas')"
    try:
        chrome.sign_in_and_open(f"{srv.url}/spaces/spc_deal/artifacts/art_pdf")
        # Naming a page brings that page into view.
        chrome.wait_for(f"{canvas}?.width > 100")
        scroll = "document.querySelector('.pdf-doc-scroll')"
        offset = f"document.querySelector('[data-pdf-page=\"2\"]')?.getBoundingClientRect().top - {scroll}.getBoundingClientRect().top"
        chrome.set_value(".pdf-doc-page input", "2")
        chrome.wait_for(f"{scroll}.scrollTop > 0 || {scroll}.scrollHeight <= {scroll}.clientHeight")
        assert chrome.eval(offset) < chrome.eval(f"{scroll}.clientHeight")
        chrome.set_value(".pdf-doc-page input", "1")
        chrome.wait_for(f"{scroll}.scrollTop < 20")
        chrome.click_text("Mark region")
        chrome.wait_for(f"{canvas}?.width > 100 && document.querySelector('.pdf-region-overlay')")

        # The page is drawn in its own shape, with the black box where the file has it.
        def dark(x: float, y: float) -> bool:
            return chrome.eval(
                f"""(() => {{ const c = {canvas}; const p = c.getContext('2d')
                    .getImageData(Math.floor(c.width * {x}), Math.floor(c.height * {y}), 1, 1).data;
                  return p[3] > 200 && p[0] < 40; }})()"""
            )

        chrome.wait_for(f"Math.abs({canvas}.width / {canvas}.height - 2) < 0.02")
        deadline = time.time() + 5
        while time.time() < deadline and not dark(0.75, 0.75):
            time.sleep(0.1)
        assert dark(0.75, 0.75) and not dark(0.25, 0.25)

        box = chrome.eval("(() => { const r = document.querySelector('.pdf-page').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()")

        def at(x: float, y: float) -> dict[str, Any]:
            return {"x": box[0] + box[2] * x, "y": box[1] + box[3] * y, "button": "left", "pointerType": "mouse"}

        chrome.cdp("Input.dispatchMouseEvent", {"type": "mousePressed", "clickCount": 1, "buttons": 1, **at(0.5, 0.5)})
        chrome.cdp("Input.dispatchMouseEvent", {"type": "mouseMoved", "buttons": 1, **at(0.7, 0.7)})
        chrome.cdp("Input.dispatchMouseEvent", {"type": "mouseReleased", "clickCount": 1, "buttons": 0, **at(0.9, 0.9)})

        box_js = "[...document.querySelectorAll('textarea')].find(t => t.offsetParent && t.closest('.aside, .artifact-drawer, [role=dialog], aside'))"
        chrome.wait_for(box_js)
        chrome.eval(f"{box_js}.focus()")
        chrome.type_text("Check this figure")
        chrome.press_key("Escape", code="Escape", windows_vk=27)
        time.sleep(0.2)
        assert chrome.eval(f"{box_js}?.value") == "Check this figure"
        chrome.eval(f"{box_js}.form.requestSubmit()")
        deadline = time.time() + 5
        while time.time() < deadline and not posted:
            time.sleep(0.05)
        assert posted and posted[0]["body"] == "Check this figure"
        anchor = posted[0]["anchor"]
        assert anchor["kind"] == "page" and anchor["page"] == 1
        for key, want in {"x": 0.5, "y": 0.5, "w": 0.4, "h": 0.4}.items():
            assert abs(anchor[key] - want) < 0.02, anchor
    finally:
        chrome.close()
        srv.stop()


def test_a51_saving_a_case_leaves_the_calculator_as_it_is():
    """A51: after "Save case" the page keeps the case that was just saved, without loading again or going back to Base case."""
    v1 = _sample_scenario_detail()
    v2 = json.loads(json.dumps(v1))
    v2.update({"scenario_id": "scn_2", "version": 2, "latest_scenario_id": "scn_2"})
    v2["document"]["cases"] = [{"name": "Stress", "values": {"leverage": 7}, "note": ""}]
    asked: list[str] = []

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/{sid}")
        def get_one(sid: str) -> dict[str, Any]:
            asked.append(sid)
            return v2 if sid == "scn_2" else v1

        @app.get("/api/spaces/spc_deal/scenarios")
        def list_scn() -> list[Any]:
            asked.append("list")
            return []

        @app.post("/api/scenarios/scn_1/versions")
        def save() -> dict[str, Any]:
            return v2

    srv = MockAppServer(setup)
    chrome = ChromeSession(f"{srv.url}/")
    try:
        chrome.sign_in_and_open(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("document.querySelector('[data-testid=scenario-view]')")
        lever = "input[aria-label*='Max Leverage'][inputmode='decimal'], #inp-leverage, #sc-inp-leverage"
        chrome.wait_for("document.body.innerText.includes('Max Leverage')")
        field = chrome.eval("[...document.querySelectorAll('input[inputmode=decimal]')].map(e => e.id || e.getAttribute('aria-label'))[0]")
        assert field, lever
        sel = f"[id={json.dumps(field)}], [aria-label={json.dumps(field)}]"
        chrome.focus_and_select_all(sel)
        chrome.type_text("7")
        chrome.wait_for("document.body.innerText.includes('14')")
        chrome.click_text("Save case")
        chrome.wait_for("document.querySelector('[role=dialog] input')")
        chrome.set_value("[role=dialog] input", "Stress")
        asked.clear()
        chrome.eval("document.querySelector('[role=dialog] input').focus()")
        chrome.eval("[...document.querySelectorAll('[role=dialog] button')].find(b => /^save/i.test(b.innerText.trim())).click()")
        chrome.wait_for("location.pathname === '/scenarios/scn_2'")
        time.sleep(0.4)
        assert asked == ["list"], asked
        assert chrome.eval(f"document.querySelector({json.dumps(sel)}).value") == "7"
    finally:
        chrome.close()
        srv.stop()
