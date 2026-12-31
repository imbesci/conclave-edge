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
from collections.abc import Callable
from pathlib import Path
from typing import Any, Self

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket
from fastapi.responses import FileResponse

from tests.browser_driver import ChromeSession
from tests.conftest import Served

WEB_DIST = Path(__file__).resolve().parents[3] / "web" / "dist" / "browser"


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
        from edge_api.web_files import _spa_headers

        @self.app.get("/{full_path:path}")
        def spa(full_path: str, request: Request) -> Response:
            if full_path.startswith("api/"):
                raise HTTPException(404, f"unmocked api path: /{full_path}")
            candidate = (WEB_DIST / full_path).resolve()
            if full_path and candidate.is_file() and WEB_DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(
                WEB_DIST / "index.html", headers=_spa_headers(request.headers.get("host", ""))
            )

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


def _wait_click_text(
    chrome: ChromeSession, text: str, selector: str = "button", *, exact: bool = False
) -> None:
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
            for sub in (
                "artifacts",
                "memories",
                "tasks",
                "channel-bindings",
                "skills",
                "scenarios",
                "grids",
                "monitors",
            )
        ),
    )
    app.add_api_route(
        f"/api/spaces/{space_id}/address",
        _json_getter({"to": "people", "role": None, "hidden_from": [], "attachment_notice": ""}),
        methods=["POST"],
    )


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
                {
                    "name": "doubled",
                    "label": "Doubled Leverage",
                    "formula": "leverage * 2",
                    "format": "multiple",
                },
                {
                    "name": "total_ebitda",
                    "label": "Total EBITDA",
                    "formula": "sum(ebitda)",
                    "format": "currency",
                    "unit": "$m",
                },
                {
                    "name": "scaled_amt",
                    "label": "Facility Double",
                    "formula": "amount * 2",
                    "format": "currency",
                    "unit": "$m",
                },
                {
                    "name": "mat_year",
                    "label": "Maturity Year",
                    "formula": "year(maturity)",
                    "format": "number",
                    "decimals": 0,
                },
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


def _clone_scenario(
    base: dict[str, Any],
    scenario_id: str,
    version: int,
    *,
    cases: list[dict[str, Any]] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    out = copy.deepcopy(base)
    out.update({"scenario_id": scenario_id, "version": version, "latest_scenario_id": scenario_id, **extra})
    if cases is not None:
        out["document"]["cases"] = cases
    return out
