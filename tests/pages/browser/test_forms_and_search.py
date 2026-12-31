from __future__ import annotations

import time
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

from tests.browser_driver import ChromeSession
from tests.pages.browser.helpers import (
    MockAppServer,
    _base_space_detail,
    _clear_input,
    _mount_empty_gets,
    _register_space_stubs,
    _type_text,
    _wait_click_text,
)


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


def test_file_picker_reaches_every_file_in_a_large_room():
    """A52: a room with more files than one page: all can be found by name and selected."""
    files = [_room_file(n, f"Lease {n:04d}.pdf") for n in range(449)] + [
        _room_file(449, "Zebra side letter.pdf")
    ]
    asked: list[dict[str, Any]] = []

    def setup(app: FastAPI) -> None:
        _mount_empty_gets(app, "/api/grids", "/api/question-sets", "/api/people")

        @app.get("/api/spaces/spc_deal/files")
        def room_files(q: str = "", limit: int = 50, offset: int = 0) -> dict[str, Any]:
            asked.append({"q": q, "limit": limit, "offset": offset})
            found = [f for f in files if q.lower() in f["name"].lower()]
            return {
                "files": found[offset : offset + limit],
                "counts": {"ready": len(found)},
                "total": len(found),
            }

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

        chrome.set_value("[aria-label='Find a file by name']", "zebra")
        chrome.wait_for(f"{rows} === 1")
        _wait_click_text(chrome, "Select all found")
        chrome.wait_for(f"({heading}).includes('(1 selected)')")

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
        "conditions": [
            {"type": "threshold", "subject": "Northwind", "figure": "Net leverage", "op": ">", "value": 4.0}
        ],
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


def test_monitor_form_saves_what_it_shows():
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

        assert chrome.eval("document.querySelector(\"[aria-label='Day of month']\").value") == "15"
        chrome.set_value("[aria-label='Schedule frequency']", "week")
        chrome.wait_for("Boolean(document.querySelector(\"[aria-label='Day of week']\"))")
        shown_day = int(chrome.eval("document.querySelector(\"[aria-label='Day of week']\").value"))

        _clear_input(chrome, "[aria-label='Subject 1']")
        _type_text(chrome, "Contoso")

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


def test_back_from_a_result_returns_to_the_search():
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

        chrome.set_value("[aria-label='Filter by space']", "")
        chrome.set_value("[aria-label='Search query']", "in:")
        time.sleep(0.5)
        assert chrome.eval("document.querySelectorAll('.search-box-form .animate-spin').length") == 0
