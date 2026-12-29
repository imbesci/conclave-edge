"""Headless Chrome tests for `pages` audit findings (A49-A78, A17 web half).

Runs a lightweight in-process FastAPI mock server serving the built `web/dist/browser` bundle
plus controllable `/api/...` and WebSocket endpoints so every UI race, conflict, input,
reconnect, and visibility edge case is deterministic and fast.
"""

from __future__ import annotations

import asyncio
import contextlib
import copy
import json
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, Self

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket
from fastapi.responses import FileResponse, JSONResponse

from tests.browser_driver import ChromeSession
from tests.conftest import Served

WEB_DIST = Path(__file__).resolve().parents[1] / "web" / "dist" / "browser"

_DEFAULT_GETS: dict[str, Any] = {
    "/api/auth/config": {"mode": "dev"},
    "/api/me": {
        "principal_id": "ana",
        "display_name": "Ana Reyes",
        "email": "ana@example.test",
        "role": "analyst",
        "is_admin": False,
        "active": True,
    },
    "/api/spaces": [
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
    ],
    "/api/notifications/unread": {"unread_notifications": 0, "pending_approvals": 0, "spaces": {}},
    "/api/inbox": {"approvals": [], "notifications": []},
    "/api/notifications": {"items": [], "next_cursor": None},
    "/api/models": {
        "provider": "mock",
        "default_model": "mock/model",
        "specialist_model": "mock/model",
        "models": [{"id": "mock/model", "name": "Mock Model", "group": "Mock", "reasoning": False}],
    },
}


def _empty_list() -> list[Any]:
    return []


def _json_getter(payload: Any) -> Callable[[], Any]:
    def _get() -> Any:
        return copy.deepcopy(payload)

    return _get


def _mount_empty_gets(app: FastAPI, *paths: str) -> None:
    for path in paths:
        app.add_api_route(path, _empty_list, methods=["GET"], name=path)


class MockAppServer:
    """Controllable mock edge-api + SPA static host for headless Chrome tests."""

    def __init__(self, configure: Callable[[FastAPI], None] | None = None) -> None:
        self.app = FastAPI()
        for path, payload in _DEFAULT_GETS.items():
            self.app.add_api_route(path, _json_getter(payload), methods=["GET"], name=path)
        if configure:
            configure(self.app)
        self._register_spa()
        self._served = Served(self.app, "pages-audit-mock")
        self.url = self._served.url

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
        self._served.stop()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.stop()


class _LiveWsHub:
    """Simple broadcast hub for `/api/spaces/{id}/live` WebSocket mocks."""

    def __init__(self) -> None:
        self._queues: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]] = []

    def register(self, app: FastAPI, path: str, initial: Callable[[], dict[str, Any]]) -> None:
        @app.websocket(path)
        async def ws_live(ws: WebSocket) -> None:
            await ws.accept()
            loop = asyncio.get_running_loop()
            q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
            self._queues.append((loop, q))
            await ws.send_json(initial())
            with contextlib.suppress(Exception):
                while True:
                    await ws.send_json(await q.get())

    def push(self, event: dict[str, Any]) -> None:
        for loop, q in self._queues:
            loop.call_soon_threadsafe(q.put_nowait, event)


# ---------------------------------------------------------------- Browser interaction helpers


def _focus_select(chrome: ChromeSession, selector: str) -> None:
    ok = chrome.eval(
        f"""(() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return false;
          el.focus();
          if (typeof el.select === 'function' && el.type !== 'date') el.select();
          return true;
        }})()"""
    )
    assert ok, f"Element not found: {selector}"


def _type_text(chrome: ChromeSession, text: str) -> None:
    for ch in text:
        chrome.cdp("Input.dispatchKeyEvent", {"type": "keyDown", "key": ch, "text": ch, "unmodifiedText": ch})
        chrome.cdp("Input.dispatchKeyEvent", {"type": "keyUp", "key": ch})


def _clear_input(chrome: ChromeSession, selector: str) -> None:
    _focus_select(chrome, selector)
    chrome.key("Backspace")


def _wait_click_text(chrome: ChromeSession, text: str, selector: str = "button", *, exact: bool = False) -> None:
    """Wait for a visible enabled element matching `selector` and `text`, then click it."""
    match = "(b.textContent || '').trim() === t" if exact else "(b.textContent || '').includes(t)"
    chrome.wait_for(
        f"""(() => {{
          const t = {json.dumps(text)};
          const el = [...document.querySelectorAll({json.dumps(selector)})]
            .find((b) => b.offsetParent && !b.disabled && {match});
          if (!el) return false;
          el.click();
          return true;
        }})()""",
        desc=f"clickable {selector!r} matching {text!r}",
    )


def _set_visibility(chrome: ChromeSession, state: str, *, install: bool = False) -> None:
    define = (
        "Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__mockVis });"
        if install
        else ""
    )
    chrome.eval(
        f"""(() => {{
          window.__mockVis = {json.dumps(state)};
          {define}
          document.dispatchEvent(new Event('visibilitychange'));
          return true;
        }})()"""
    )


# ---------------------------------------------------------------- Shared mock fixture builders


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
    app.add_api_route(f"/api/spaces/{space_id}", _json_getter(_base_space_detail(space_id)), methods=["GET"])
    _mount_empty_gets(
        app,
        "/api/approvals",
        *(
            f"/api/spaces/{space_id}/{sub}"
            for sub in ("artifacts", "memories", "tasks", "channel-bindings", "skills", "scenarios", "grids", "monitors")
        ),
    )
    app.add_api_route(
        f"/api/spaces/{space_id}/address",
        _json_getter({"to": "people", "role": None, "hidden_from": [], "attachment_notice": ""}),
        methods=["POST"],
    )


def _chat_msg(mid: str, text: str, created_at: str, **extra: Any) -> dict[str, Any]:
    return {
        "message_id": mid,
        "space_id": "spc_deal",
        "epoch": 1,
        "author": "ben",
        "kind": "chat",
        "body": {"text": text},
        "created_at": created_at,
        "reply_count": 0,
        **extra,
    }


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
                {"name": "leverage", "label": "Max Leverage", "type": "multiple", "default": 5, "min": 0, "max": 10, "step": 0.5},
                {"name": "amount", "label": "Facility Size", "type": "currency", "unit": "$m", "default": 100, "min": -1000, "max": 5000, "step": 10},
                {"name": "maturity", "label": "Maturity Date", "type": "date", "default": "2026-06-30", "min": "2020-01-01", "max": "2035-12-31"},
                {"name": "ebitda", "label": "Annual EBITDA", "type": "currency", "unit": "$m", "default": [10, 20, 30], "min": -100, "max": 5000, "per_period": True},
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


def _clone_scenario(base: dict[str, Any], scenario_id: str, version: int, *, cases: list[dict[str, Any]] | None = None, **extra: Any) -> dict[str, Any]:
    out = copy.deepcopy(base)
    out.update({"scenario_id": scenario_id, "version": version, "latest_scenario_id": scenario_id, **extra})
    if cases is not None:
        out["document"]["cases"] = cases
    return out


def _setup_single_scenario(detail: dict[str, Any]) -> Callable[[FastAPI], None]:
    def setup(app: FastAPI) -> None:
        app.add_api_route("/api/scenarios/scn_1", _json_getter(detail), methods=["GET"])
        _mount_empty_gets(app, "/api/spaces/spc_deal/scenarios")

    return setup


# ---------------------------------------------------------------- Tests


def test_a49_per_period_inputs_keep_draft_and_decimals():
    """A49: per-period calculator boxes keep typed text ('12.', '-', '', '1,250.5') without dropping '.' or reverting mid-typing."""
    with MockAppServer(_setup_single_scenario(_sample_scenario_detail())) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-pp-ebitda-0'))")

        # 1. Typing "12.5" must keep "12." mid-entry and result in 12.5, NOT 125
        _clear_input(chrome, "#sc-pp-ebitda-0")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == ""
        _type_text(chrome, "12.")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12."
        _type_text(chrome, "5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "12.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$62.5m" in out_txt, out_txt

        # 2. Negative sign "-" can be typed and becomes -4.5
        _clear_input(chrome, "#sc-pp-ebitda-0")
        _type_text(chrome, "-")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-"
        _type_text(chrome, "4.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "-4.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$45.5m" in out_txt, out_txt

        # 3. Comma-formatted number "1,250.5" stays as typed while editing and updates model
        _clear_input(chrome, "#sc-pp-ebitda-0")
        _type_text(chrome, "1,250.5")
        assert chrome.eval("document.querySelector('#sc-pp-ebitda-0').value") == "1,250.5"
        chrome.eval("document.querySelector('#sc-pp-ebitda-0').blur()")
        time.sleep(0.1)
        out_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-total_ebitda\"]').innerText")
        assert "$1,300.5m" in out_txt, out_txt


def test_a50_scalar_inputs_revert_invalid_and_allow_date_typing():
    """A50: typing '12' when max=10 keeps visible reason and reverts to prior value (5, not 1) on blur; dates can be typed."""
    with MockAppServer(_setup_single_scenario(_sample_scenario_detail())) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        # 1. Leverage starts at 5 (max 10). Typing "12" must NOT leave 1 on blur and must keep error visible.
        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "12")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "12"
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
        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "7")
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "7"
        chrome.key("Escape")
        time.sleep(0.1)
        assert chrome.eval("document.querySelector('#sc-in-leverage').value") == "5"
        doubled_after_esc = chrome.eval("document.querySelector('[data-testid=\"scenario-output-doubled\"]').innerText")
        assert "10.00x" in doubled_after_esc, doubled_after_esc

        # 3. Date box can be typed into without snapping back mid-year
        chrome.eval("document.querySelector('#sc-in-maturity').focus()")
        if chrome.eval("document.querySelector('#sc-in-maturity').type") == "date":
            _type_text(chrome, "09152028")
        else:
            _clear_input(chrome, "#sc-in-maturity")
            _type_text(chrome, "2028-09-15")
        chrome.eval("document.querySelector('#sc-in-maturity').blur()")
        time.sleep(0.15)
        mat_val = chrome.eval("document.querySelector('#sc-in-maturity').value")
        assert mat_val == "2028-09-15", f"Expected typed date 2028-09-15, got: {mat_val!r}"
        year_txt = chrome.eval("document.querySelector('[data-testid=\"scenario-output-mat_year\"]').innerText")
        assert "2,028" in year_txt or "2028" in year_txt, year_txt


def test_a17_scenario_save_conflict_prompt():
    """A17: saving a calculator sends base_version; 409 newer_version prompts Open version N / Save mine as version N+1 without losing edits."""
    v1 = _sample_scenario_detail()
    v5 = _clone_scenario(
        v1,
        "scn_5",
        5,
        saved_by="ben",
        saved_by_name="Ben Ortiz",
        save_note="Updated spread",
        versions=[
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
        ],
    )
    v6_default = _clone_scenario(
        v5, "scn_6", 6, cases=[{"name": "Stress Case", "values": {"leverage": 7}, "note": "My stress note"}]
    )

    save_calls: list[dict[str, Any]] = []
    v1_refreshed = False

    def setup(app: FastAPI) -> None:
        @app.get("/api/scenarios/{sid}")
        def get_scn(sid: str) -> dict[str, Any]:
            if sid == "scn_5":
                return v5
            if sid == "scn_6":
                return v6_default
            if v1_refreshed:
                return {**copy.deepcopy(v1), "latest_scenario_id": "scn_5", "versions": v5["versions"]}
            return v1

        _mount_empty_gets(app, "/api/spaces/spc_deal/scenarios")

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
            v6 = _clone_scenario(v5, "scn_6", 6, cases=payload.get("cases"))
            return JSONResponse(status_code=201, content=v6)

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")

        # Edit leverage from 5 -> 7
        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "7")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)

        # Open Save case modal & submit -> hits 409
        _wait_click_text(chrome, "Save case", exact=True)
        chrome.wait_for("Boolean(document.querySelector('#sc-case-name'))")
        _focus_select(chrome, "#sc-case-name")
        _type_text(chrome, "Stress Case")
        _focus_select(chrome, "#sc-save-note")
        _type_text(chrome, "My stress note")
        _wait_click_text(chrome, "Save v2", '[role="dialog"] button')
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
        _wait_click_text(chrome, "Save mine as version 6", '[role="dialog"] button')
        chrome.wait_for("window.location.pathname === '/scenarios/scn_6'")
        assert len(save_calls) == 2
        assert save_calls[1].get("overwrite_newer") is True
        assert save_calls[1].get("base_version") == 1
        assert save_calls[1]["cases"][0]["name"] == "Stress Case"
        assert save_calls[1]["cases"][0]["values"]["leverage"] == 7
        assert save_calls[1]["note"] == "My stress note"

        # Now test "Open version 5" from v1
        chrome.goto(f"{srv.url}/scenarios/scn_1")
        chrome.wait_for("Boolean(document.querySelector('#sc-in-leverage'))")
        _clear_input(chrome, "#sc-in-leverage")
        _type_text(chrome, "8")
        chrome.eval("document.querySelector('#sc-in-leverage').blur()")
        time.sleep(0.1)
        _wait_click_text(chrome, "Save as new base")
        chrome.wait_for("Boolean(document.querySelector('[role=\"dialog\"]'))")
        _wait_click_text(chrome, "Save", '[role="dialog"] button')
        chrome.wait_for("document.body.innerText.includes('Open version 5')")
        _wait_click_text(chrome, "Open version 5", '[role="dialog"] button')
        chrome.wait_for("window.location.pathname === '/scenarios/scn_5'")
        chrome.wait_for("(document.querySelector('[data-testid=\"scenario-view\"]')?.innerText || '').includes('Version 5')")


def test_a53_cell_inspector_race_and_live_refresh():
    """A53: out-of-order cell replies never overwrite the open cell, and the open inspector refreshes when the agent finishes it."""
    release_a = threading.Event()
    a_entered = threading.Event()
    cell_c_done = False
    confirmed_cells: list[tuple[str, str]] = []
    hub = _LiveWsHub()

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
    row_specs = [
        ("row_a", 0, "art_a", "Acorn Credit Agreement.pdf", 12, "ans_a", "4.50x (Acorn)"),
        ("row_b", 1, "art_b", "Boreal Loan.pdf", 10, "ans_b", "6.25x (Boreal)"),
        ("row_c", 2, "art_c", "Cedar Term Sheet.pdf", 8, "ans_c", "5.00x (Cedar)"),
    ]

    def progress() -> dict[str, int]:
        return {
            "files": 3,
            "files_done": 3 if cell_c_done else 2,
            "files_failed": 0,
            "open": 0 if cell_c_done else 1,
            "answered": 3 if cell_c_done else 2,
            "flagged": 0,
        }

    def make_rows() -> list[dict[str, Any]]:
        out = []
        for rid, pos, aid, name, pages, _ans_id, display in row_specs:
            cell = (
                {"state": "running"}
                if rid == "row_c" and not cell_c_done
                else {"state": "answered", "stated": True, "text": display, "confidence": "high"}
            )
            out.append(
                {"row_id": rid, "position": pos, "artifact_id": aid, "name": name, "kind": "pdf", "page_count": pages, "text_state": "ready", "cells": {"col_1": cell}}
            )
        return out

    def make_cell(rid: str, aid: str, name: str, pages: int, ans_id: str, display: str, *, answered: bool = True) -> dict[str, Any]:
        ans = (
            {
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
            if answered
            else None
        )
        return {
            "row": {"row_id": rid, "artifact_id": aid, "name": name, "kind": "pdf", "page_count": pages},
            "file": {"state": "ready", "error": "", "notice": "", "sections": pages, "pages_read": pages},
            "column": col_def,
            "state": "answered" if answered else "running",
            "error": "",
            "flag": "",
            "flag_reason": "",
            "answer": ans,
            "agent_answer": ans,
            "history": [ans] if ans else [],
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
                "progress": progress(),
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
                "progress": progress(),
                "rows_key": "rk1",
                "columns_key": "ck1",
            }

        @app.get("/api/grids/grd_1/cells/{row_id}/{column_id}")
        def get_cell(row_id: str, column_id: str) -> dict[str, Any]:
            if row_id == "row_a":
                a_entered.set()
                release_a.wait(timeout=5)
            spec = next(s for s in row_specs if s[0] == row_id)
            return make_cell(spec[0], spec[2], spec[3], spec[4], spec[5], spec[6], answered=(row_id != "row_c" or cell_c_done))

        @app.post("/api/grids/grd_1/cells/{row_id}/{column_id}")
        def change_cell(row_id: str, column_id: str) -> dict[str, Any]:
            confirmed_cells.append((row_id, column_id))
            return {"rows": make_rows()}

        hub.register(app, "/api/spaces/spc_deal/live", lambda: {"messages": [], "tasks": [], "approvals": [], "artifacts": []})

    try:
        with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
            chrome.sign_in_dev("ana", url=f"{srv.url}/grids/grd_1", by_storage=True)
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
            _wait_click_text(chrome, "Confirm", '[data-testid="grid-cell-inspector"] button')
            time.sleep(0.2)
            assert confirmed_cells == [("row_b", "col_1")], confirmed_cells

            # 2. Open cell C while running -> agent finishes and pushes live grid event -> inspector refreshes automatically
            chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[2].click(); true")
            chrome.wait_for("document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('Reading this document now')")
            cell_c_done = True
            hub.push({"space_event": {"kind": "grid"}})
            chrome.wait_for(
                "document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('5.00x (Cedar)')",
                timeout=6.0,
            )
    finally:
        release_a.set()


def test_a59_mark_read_only_when_tab_visible():
    """A59: rooms and threads are NOT marked read while document.visibilityState is hidden, and ARE marked when visible again."""
    read_calls: list[dict[str, Any]] = []
    hub = _LiveWsHub()

    msg_1 = _chat_msg(
        "msg_1", "First room message", "2026-12-24T10:00:00Z", reply_count=1, last_reply_at="2026-12-24T10:01:00Z", last_reply_by="ben"
    )
    msg_2 = _chat_msg("msg_2", "Background arrival message", "2026-12-24T10:05:00Z")
    replies_store = [_chat_msg("rep_1", "First thread reply", "2026-12-24T10:01:00Z", thread_root_id="msg_1")]
    room_msgs = [msg_1]

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)
        app.add_api_route("/api/spaces/spc_deal/messages/page", lambda: {"messages": list(room_msgs), "older": None, "newer": None}, methods=["GET"])

        @app.get("/api/spaces/spc_deal/messages")
        def thread_msgs(thread_root_id: str | None = None) -> list[dict[str, Any]]:
            return [msg_1, *replies_store] if thread_root_id == "msg_1" else list(room_msgs)

        @app.post("/api/spaces/spc_deal/read-state")
        async def set_read(request: Request) -> dict[str, Any]:
            read_calls.append(await request.json())
            return {"space_id": "spc_deal", "unread": 0, "mentions": 0, "muted": False, "marked_unread": False, "last_read_at": "2026-12-24T10:10:00Z"}

        hub.register(app, "/api/spaces/spc_deal/live", lambda: {"messages": list(room_msgs)})

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal", by_storage=True)
        chrome.wait_for("document.body.innerText.includes('First room message')")
        time.sleep(0.25)
        assert any(c.get("message_id") == "msg_1" for c in read_calls), f"Initial visible read expected: {read_calls}"

        # Hide tab and push msg_2 -> must NOT mark room read
        _set_visibility(chrome, "hidden", install=True)
        time.sleep(0.1)
        read_calls.clear()
        room_msgs.append(msg_2)
        hub.push({"messages": [msg_2]})
        chrome.wait_for("document.body.innerText.includes('Background arrival message')")
        time.sleep(0.35)
        assert read_calls == [], f"Room was marked read while tab was hidden: {read_calls}"

        # Make tab VISIBLE again -> room MUST be marked read with msg_2
        _set_visibility(chrome, "visible")
        ChromeSession.wait_until(
            lambda: any(c.get("message_id") == "msg_2" for c in read_calls),
            timeout=4.0,
            msg=lambda: f"Room not marked read on becoming visible: {read_calls}",
        )

        # Open thread drawer on msg_1 while visible, then hide tab and deliver rep_2
        _wait_click_text(chrome, "1 reply")
        chrome.wait_for("document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('First thread reply')")
        time.sleep(0.2)
        _set_visibility(chrome, "hidden")
        time.sleep(0.1)
        read_calls.clear()

        rep_2 = _chat_msg("rep_2", "Hidden tab thread reply", "2026-12-24T10:08:00Z", thread_root_id="msg_1")
        replies_store.append(rep_2)
        msg_1_updated = {**msg_1, "reply_count": 2, "last_reply_at": "2026-12-24T10:08:00Z", "last_reply_by": "ben"}
        room_msgs[0] = msg_1_updated
        hub.push({"messages": [msg_1_updated]})
        chrome.wait_for(
            "document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('Hidden tab thread reply')"
        )
        time.sleep(0.35)
        assert not any(c.get("thread_root_id") == "msg_1" for c in read_calls), (
            f"Thread was marked read while tab was hidden: {read_calls}"
        )

        # Make tab VISIBLE again -> thread MUST be marked read
        _set_visibility(chrome, "visible")
        ChromeSession.wait_until(
            lambda: any(c.get("thread_root_id") == "msg_1" for c in read_calls),
            timeout=4.0,
            msg=lambda: f"Thread not marked read on becoming visible: {read_calls}",
        )


def test_a58_reconnect_with_gap_reloads_latest_instead_of_merging():
    """A58: after a long disconnect with >60-100 new messages, SpaceView replaces with the latest page and sets olderCursor instead of gluing a silent gap."""
    all_msgs = [
        _chat_msg(f"msg_{i}", f"Room message #{i}", f"2026-12-24T{10 + i // 60:02d}:{i % 60:02d}:00Z")
        for i in range(1, 131)
    ]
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

        app.add_api_route(
            "/api/spaces/spc_deal/read-state",
            lambda: {"space_id": "spc_deal", "unread": 0, "mentions": 0, "muted": False, "marked_unread": False},
            methods=["POST"],
        )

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

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal", by_storage=True)
        chrome.wait_for("document.body.innerText.includes('Room message #3')")
        ChromeSession.wait_until(lambda: bool(first_ws_drop), timeout=5.0, interval=0.05, msg="Initial WebSocket did not connect")

        # Simulate long disconnect with 127 new messages
        phase["after_sleep"] = True
        loop, ev = first_ws_drop[0]
        loop.call_soon_threadsafe(ev.set)

        # Wait for reconnect (2s retry) and latest message #130 to arrive
        chrome.wait_for("document.body.innerText.includes('Room message #130')", timeout=8.0)
        time.sleep(0.35)

        # Old message #1 MUST NOT be glued directly above #71/#31 with a silent gap in between
        assert chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_130\"]'))"), "Latest message #130 should be visible"
        assert not chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_1\"]'))"), (
            "Old message #1 was glued above newest page with a silent gap!"
        )
        assert chrome.eval(
            "[...document.querySelectorAll('button')].some(b => /older|earlier/i.test(b.textContent || ''))"
        ), "Expected Load older button because olderCursor should be set to latest.older"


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
        _mount_empty_gets(app, "/api/grids", "/api/question-sets", "/api/people")

        @app.get("/api/spaces/spc_deal/files")
        def room_files(q: str = "", limit: int = 50, offset: int = 0) -> dict[str, Any]:
            asked.append({"q": q, "limit": limit, "offset": offset})
            found = [f for f in files if q.lower() in f["name"].lower()]
            return {"files": found[offset : offset + limit], "counts": {"ready": len(found)}, "total": len(found)}

    rows = "document.querySelectorAll('[data-testid=\"room-file-picker\"] input[type=checkbox]').length"
    heading = "document.querySelector('.room-file-picker-head')?.innerText || ''"
    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/grids", by_storage=True)
        _wait_click_text(chrome, "New data room")
        chrome.wait_for("Boolean(document.querySelector('#wizard-space-select'))")
        chrome.set_value("#wizard-space-select", "spc_deal")
        chrome.wait_for("document.querySelector('#wizard-space-select').value === 'spc_deal'")
        _wait_click_text(chrome, "2. Load files")
        chrome.wait_for(f"{rows} === 200")
        assert "200 of 450" in chrome.eval("document.body.innerText")

        # A file far past the first page is found by typing part of its name.
        chrome.set_value("[aria-label='Find a file by name']", "zebra")
        chrome.wait_for(f"{rows} === 1")
        _wait_click_text(chrome, "Select all found")
        chrome.wait_for(f"({heading}).includes('(1 selected)')")

        # Clearing the search keeps the choice, and "Select all" means all 450.
        chrome.set_value("[aria-label='Find a file by name']", "")
        chrome.wait_for(f"{rows} === 200")
        _wait_click_text(chrome, "Select all")
        chrome.wait_for(f"({heading}).includes('(450 selected)')")
        assert {a["offset"] for a in asked if not a["q"]} == {0, 200, 400}


def _draft_answer(status: str = "ready", **proposal: Any) -> dict[str, Any]:
    ready = {
        "name": "Northwind watch",
        "subjects": ["Northwind"],
        "figures": [{"name": "Net leverage", "note": ""}],
        "conditions": [{"type": "threshold", "subject": "Northwind", "figure": "Net leverage", "op": ">", "value": 4.0}],
        "schedule": {"every": "month", "time": "08:00", "day": 15},
        **proposal,
    }
    return {"draft_id": "mdr_1", "status": status, "problem": "", "proposal": ready if status == "ready" else None, "readings": []}


def test_a64_monitor_form_saves_what_it_shows():
    """A64: the day shown is the day saved, renamed names carry over, and a suggestion stays with its room."""
    drafts = {"start": _draft_answer(), "poll": _draft_answer()}
    saved: list[tuple[str, dict[str, Any]]] = []

    def setup(app: FastAPI) -> None:
        app.add_api_route("/api/monitors", lambda: {"monitors": [], "more": False}, methods=["GET"])
        app.add_api_route("/api/spaces/{space_id}", _base_space_detail, methods=["GET"])

        @app.post("/api/spaces/{space_id}/monitor-drafts")
        async def draft(space_id: str) -> dict[str, Any]:
            return {**drafts["start"], "space_id": space_id}

        @app.get("/api/spaces/{space_id}/monitor-drafts/{draft_id}")
        def poll(space_id: str, draft_id: str) -> dict[str, Any]:
            return {**drafts["poll"], "space_id": space_id}

        @app.post("/api/spaces/{space_id}/monitors")
        async def create(space_id: str, request: Request) -> Response:
            saved.append((space_id, await request.json()))
            return JSONResponse({"detail": "stop here"}, 422)

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/monitors", by_storage=True)
        _wait_click_text(chrome, "New monitor", exact=True)
        chrome.wait_for("Boolean(document.querySelector(\"input[placeholder^='Tell me if']\"))")
        chrome.set_value("input[placeholder^='Tell me if']", "Tell me if Northwind leverage goes over 4x")
        _wait_click_text(chrome, "Suggest setup")
        chrome.wait_for("document.querySelector('#mon-name')?.value === 'Northwind watch'")

        # Day 15 of a month becomes a real weekday, the same one that is saved.
        assert chrome.eval("document.querySelector(\"[aria-label='Day of month']\").value") == "15"
        chrome.set_value("[aria-label='Schedule frequency']", "week")
        chrome.wait_for("Boolean(document.querySelector(\"[aria-label='Day of week']\"))")
        shown_day = int(chrome.eval("document.querySelector(\"[aria-label='Day of week']\").value"))

        # Renaming letter by letter takes the condition along, also through an empty field.
        _clear_input(chrome, "[aria-label='Subject 1']")
        _type_text(chrome, "Contoso")

        # The suggestion was made for the first room; a monitor in another room can't refer to it.
        room = chrome.eval(
            "[...document.querySelectorAll('[role=dialog] select')].find(s => [...s.options].some(o => o.value === 'spc_deal')).value"
        )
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
        _wait_click_text(chrome, "Start watching")
        ChromeSession.wait_until(
            lambda: bool(saved),
            timeout=5.0,
            interval=0.05,
            msg=lambda: str(chrome.eval("document.querySelector('[role=dialog]')?.innerText")),
        )
        space_id, body = saved[0]
        assert space_id == "spc_deal"
        assert not body.get("draft_id")
        assert body["schedule"]["every"] == "week" and body["schedule"]["day"] == shown_day
        assert body["subjects"] == ["Contoso"]
        assert (body["conditions"][0].get("subject") or "Contoso") == "Contoso"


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
        _mount_empty_gets(app, "/api/search/people")

        @app.post("/api/search")
        async def search(request: Request) -> dict[str, Any]:
            asked.append(await request.json())
            return {
                "groups": [{"kind": "message", "label": "Messages", "items": [hit], "next": None}],
                "filters": [],
                "problems": [],
                "incomplete": False,
            }

    query = "document.querySelector(\"[aria-label='Search query']\")?.value"
    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/search", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector(\"[aria-label='Search query']\"))")
        chrome.set_value("[aria-label='Search query']", "covenant")
        chrome.wait_for("document.body.innerText.includes('Northwind covenant memo')")
        chrome.set_value("[aria-label='Filter by space']", "spc_deal")
        ChromeSession.wait_until(
            lambda: any(a.get("space_id") == "spc_deal" for a in asked),
            timeout=4.0,
            interval=0.05,
            msg="space filter search request",
        )
        chrome.wait_for("document.body.innerText.includes('Northwind covenant memo')")

        chrome.click_text("main a", "covenant memo")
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
        app.add_api_route(
            "/api/spaces/spc_deal/messages/page",
            _json_getter({"messages": [], "older": None, "newer": None}),
            methods=["GET"],
        )
        _mount_empty_gets(
            app,
            "/api/spaces/spc_deal/messages",
            "/api/spaces/spc_deal/artifacts/art_pdf/comments",
            "/api/spaces/spc_deal/artifacts/art_pdf/reviews",
        )
        app.add_api_route(
            "/api/spaces/spc_deal/artifacts/art_pdf",
            _json_getter({"artifact": artifact, "versions": [], "chunks": [], "comments": []}),
            methods=["GET"],
        )
        app.add_api_route("/api/artifacts/art_pdf/content", lambda: Response(_two_page_pdf(), media_type="application/pdf"), methods=["GET"])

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

    canvas = "document.querySelector('.pdf-page canvas')"
    scroll = "document.querySelector('.pdf-doc-scroll')"
    offset = f"document.querySelector('[data-pdf-page=\"2\"]')?.getBoundingClientRect().top - {scroll}.getBoundingClientRect().top"
    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal/artifacts/art_pdf", by_storage=True)
        # Naming a page brings that page into view.
        chrome.wait_for(f"{canvas}?.width > 100")
        chrome.set_value(".pdf-doc-page input", "2")
        chrome.wait_for(f"{scroll}.scrollTop > 0 || {scroll}.scrollHeight <= {scroll}.clientHeight")
        assert chrome.eval(offset) < chrome.eval(f"{scroll}.clientHeight")
        chrome.set_value(".pdf-doc-page input", "1")
        chrome.wait_for(f"{scroll}.scrollTop < 20")
        # Turning marking on leaves the page where it is, also while the button changes: a drag may have begun by then.
        chrome.eval(
            """(() => { window.pageTops = new Set(); const look = () => {
                 window.pageTops.add(document.querySelector('.pdf-page')?.getBoundingClientRect().top); requestAnimationFrame(look); };
               look(); return true; })()"""
        )
        width = "document.querySelector('button[aria-label*=\"ark region\"]').offsetWidth"
        before = chrome.eval(width)
        _wait_click_text(chrome, "Mark region")
        time.sleep(0.4)
        assert chrome.eval(width) == before
        assert chrome.eval("window.pageTops.size") == 1, chrome.eval("[...window.pageTops]")
        chrome.wait_for(f"{canvas}?.width > 100 && Boolean(document.querySelector('.pdf-region-overlay'))")

        # The page is drawn in its own shape, with the black box where the file has it.
        def dark(x: float, y: float) -> bool:
            return bool(
                chrome.eval(
                    f"""(() => {{ const c = {canvas}; const p = c.getContext('2d')
                        .getImageData(Math.floor(c.width * {x}), Math.floor(c.height * {y}), 1, 1).data;
                      return p[3] > 200 && p[0] < 40; }})()"""
                )
            )

        chrome.wait_for(f"Math.abs({canvas}.width / {canvas}.height - 2) < 0.02")
        ChromeSession.wait_until(lambda: dark(0.75, 0.75), timeout=5.0, msg="rendered black box on PDF canvas")
        assert dark(0.75, 0.75) and not dark(0.25, 0.25)

        box = chrome.eval("(() => { const r = document.querySelector('.pdf-page').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()")
        chrome.drag(box[0] + box[2] * 0.5, box[1] + box[3] * 0.5, box[0] + box[2] * 0.9, box[1] + box[3] * 0.9)

        box_js = "[...document.querySelectorAll('textarea')].find(t => t.offsetParent && t.closest('.aside, .artifact-drawer, [role=dialog], aside'))"
        chrome.wait_for(f"Boolean({box_js})")
        chrome.eval(f"{box_js}.focus()")
        _type_text(chrome, "Check this figure")
        chrome.key("Escape")
        time.sleep(0.2)
        assert chrome.eval(f"{box_js}?.value") == "Check this figure"
        chrome.eval(f"{box_js}.form.requestSubmit()")
        ChromeSession.wait_until(lambda: bool(posted), timeout=5.0, interval=0.05, msg="region comment POST")
        assert posted and posted[0]["body"] == "Check this figure"
        anchor = posted[0]["anchor"]
        assert anchor["kind"] == "page" and anchor["page"] == 1
        for key, want in {"x": 0.5, "y": 0.5, "w": 0.4, "h": 0.4}.items():
            assert abs(anchor[key] - want) < 0.02, anchor


def test_a51_saving_a_case_leaves_the_calculator_as_it_is():
    """A51: after "Save case" the page keeps the case that was just saved, without loading again or going back to Base case."""
    v1 = _sample_scenario_detail()
    v2 = _clone_scenario(v1, "scn_2", 2, cases=[{"name": "Stress", "values": {"leverage": 7}, "note": ""}])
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

        app.add_api_route("/api/scenarios/scn_1/versions", lambda: v2, methods=["POST"])

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/scenarios/scn_1", by_storage=True)
        chrome.wait_for("Boolean(document.querySelector('[data-testid=scenario-view]'))")
        lever = "input[aria-label*='Max Leverage'][inputmode='decimal'], #inp-leverage, #sc-inp-leverage"
        chrome.wait_for("document.body.innerText.includes('Max Leverage')")
        field = chrome.eval("[...document.querySelectorAll('input[inputmode=decimal]')].map(e => e.id || e.getAttribute('aria-label'))[0]")
        assert field, lever
        sel = f"[id={json.dumps(field)}], [aria-label={json.dumps(field)}]"
        _focus_select(chrome, sel)
        _type_text(chrome, "7")
        chrome.wait_for("document.body.innerText.includes('14')")
        _wait_click_text(chrome, "Save case")
        chrome.wait_for("Boolean(document.querySelector('[role=dialog] input'))")
        chrome.set_value("[role=dialog] input", "Stress")
        asked.clear()
        chrome.eval("document.querySelector('[role=dialog] input').focus()")
        chrome.eval("[...document.querySelectorAll('[role=dialog] button')].find(b => /^save/i.test(b.innerText.trim())).click()")
        chrome.wait_for("location.pathname === '/scenarios/scn_2'")
        time.sleep(0.4)
        assert asked == ["list"], asked
        assert chrome.eval(f"document.querySelector({json.dumps(sel)}).value") == "7"
