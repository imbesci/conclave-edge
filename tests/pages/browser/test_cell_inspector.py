from __future__ import annotations

import threading
import time
from typing import Any

from fastapi import FastAPI

from tests.browser_driver import ChromeSession
from tests.pages.browser.helpers import MockAppServer, _LiveWsHub, _wait_click_text


def test_cell_inspector_race_and_live_refresh():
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
                {
                    "row_id": rid,
                    "position": pos,
                    "artifact_id": aid,
                    "name": name,
                    "kind": "pdf",
                    "page_count": pages,
                    "text_state": "ready",
                    "cells": {"col_1": cell},
                }
            )
        return out

    def make_cell(
        rid: str, aid: str, name: str, pages: int, ans_id: str, display: str, *, answered: bool = True
    ) -> dict[str, Any]:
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
            return make_cell(
                spec[0],
                spec[2],
                spec[3],
                spec[4],
                spec[5],
                spec[6],
                answered=(row_id != "row_c" or cell_c_done),
            )

        @app.post("/api/grids/grd_1/cells/{row_id}/{column_id}")
        def change_cell(row_id: str, column_id: str) -> dict[str, Any]:
            confirmed_cells.append((row_id, column_id))
            return {"rows": make_rows()}

        hub.register(
            app,
            "/api/spaces/spc_deal/live",
            lambda: {"messages": [], "tasks": [], "approvals": [], "artifacts": []},
        )

    try:
        with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
            chrome.sign_in_dev("ana", url=f"{srv.url}/grids/grd_1", by_storage=True)
            chrome.wait_for("document.querySelectorAll('[role=\"gridcell\"]').length >= 3")

            chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[0].click(); true")
            assert a_entered.wait(timeout=5), "Request for cell A never reached server"
            chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[1].click(); true")
            chrome.wait_for(
                "document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('6.25x (Boreal)')"
            )

            release_a.set()
            time.sleep(0.35)
            inspector_txt = chrome.eval(
                "document.querySelector('[data-testid=\"grid-cell-inspector\"]').innerText"
            )
            assert "6.25x (Boreal)" in inspector_txt, f"Stale A reply overwrote B: {inspector_txt!r}"
            assert "4.50x (Acorn)" not in inspector_txt, f"Stale A reply leaked into B: {inspector_txt!r}"

            _wait_click_text(chrome, "Confirm", '[data-testid="grid-cell-inspector"] button')
            time.sleep(0.2)
            assert confirmed_cells == [("row_b", "col_1")], confirmed_cells

            chrome.eval("document.querySelectorAll('[role=\"gridcell\"]')[2].click(); true")
            chrome.wait_for(
                "document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('Reading this document now')"
            )
            cell_c_done = True
            hub.push({"space_event": {"kind": "grid"}})
            chrome.wait_for(
                "document.querySelector('[data-testid=\"grid-cell-inspector\"]')?.innerText.includes('5.00x (Cedar)')",
                timeout=6.0,
            )
    finally:
        release_a.set()
