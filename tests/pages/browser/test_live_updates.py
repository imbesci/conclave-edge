from __future__ import annotations

import asyncio
import contextlib
import json
import time
from typing import Any

from fastapi import FastAPI, Request, WebSocket

from tests.browser_driver import ChromeSession
from tests.pages.browser.helpers import MockAppServer, _LiveWsHub, _register_space_stubs, _wait_click_text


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


def test_mark_read_only_when_tab_visible():
    """A59: rooms and threads are NOT marked read while document.visibilityState is hidden, and ARE marked when visible again."""
    read_calls: list[dict[str, Any]] = []
    hub = _LiveWsHub()

    msg_1 = _chat_msg(
        "msg_1",
        "First room message",
        "2026-12-24T10:00:00Z",
        reply_count=1,
        last_reply_at="2026-12-24T10:01:00Z",
        last_reply_by="ben",
    )
    msg_2 = _chat_msg("msg_2", "Background arrival message", "2026-12-24T10:05:00Z")
    replies_store = [_chat_msg("rep_1", "First thread reply", "2026-12-24T10:01:00Z", thread_root_id="msg_1")]
    room_msgs = [msg_1]

    def setup(app: FastAPI) -> None:
        _register_space_stubs(app)
        app.add_api_route(
            "/api/spaces/spc_deal/messages/page",
            lambda: {"messages": list(room_msgs), "older": None, "newer": None},
            methods=["GET"],
        )

        @app.get("/api/spaces/spc_deal/messages")
        def thread_msgs(thread_root_id: str | None = None) -> list[dict[str, Any]]:
            return [msg_1, *replies_store] if thread_root_id == "msg_1" else list(room_msgs)

        @app.post("/api/spaces/spc_deal/read-state")
        async def set_read(request: Request) -> dict[str, Any]:
            read_calls.append(await request.json())
            return {
                "space_id": "spc_deal",
                "unread": 0,
                "mentions": 0,
                "muted": False,
                "marked_unread": False,
                "last_read_at": "2026-12-24T10:10:00Z",
            }

        hub.register(app, "/api/spaces/spc_deal/live", lambda: {"messages": list(room_msgs)})

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal", by_storage=True)
        chrome.wait_for("document.body.innerText.includes('First room message')")
        time.sleep(0.25)
        assert any(c.get("message_id") == "msg_1" for c in read_calls), (
            f"Initial visible read expected: {read_calls}"
        )

        _set_visibility(chrome, "hidden", install=True)
        time.sleep(0.1)
        read_calls.clear()
        room_msgs.append(msg_2)
        hub.push({"messages": [msg_2]})
        chrome.wait_for("document.body.innerText.includes('Background arrival message')")
        time.sleep(0.35)
        assert read_calls == [], f"Room was marked read while tab was hidden: {read_calls}"

        _set_visibility(chrome, "visible")
        ChromeSession.wait_until(
            lambda: any(c.get("message_id") == "msg_2" for c in read_calls),
            timeout=4.0,
            msg=lambda: f"Room not marked read on becoming visible: {read_calls}",
        )

        _wait_click_text(chrome, "1 reply")
        chrome.wait_for(
            "document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('First thread reply')"
        )
        time.sleep(0.2)
        _set_visibility(chrome, "hidden")
        time.sleep(0.1)
        read_calls.clear()

        rep_2 = _chat_msg("rep_2", "Hidden tab thread reply", "2026-12-24T10:08:00Z", thread_root_id="msg_1")
        replies_store.append(rep_2)
        msg_1_updated = {
            **msg_1,
            "reply_count": 2,
            "last_reply_at": "2026-12-24T10:08:00Z",
            "last_reply_by": "ben",
        }
        room_msgs[0] = msg_1_updated
        hub.push({"messages": [msg_1_updated]})
        chrome.wait_for(
            "document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText.includes('Hidden tab thread reply')"
        )
        time.sleep(0.35)
        assert not any(c.get("thread_root_id") == "msg_1" for c in read_calls), (
            f"Thread was marked read while tab was hidden: {read_calls}"
        )

        _set_visibility(chrome, "visible")
        ChromeSession.wait_until(
            lambda: any(c.get("thread_root_id") == "msg_1" for c in read_calls),
            timeout=4.0,
            msg=lambda: f"Thread not marked read on becoming visible: {read_calls}",
        )


def test_reconnect_with_gap_reloads_latest_instead_of_merging():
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
            lambda: {
                "space_id": "spc_deal",
                "unread": 0,
                "mentions": 0,
                "muted": False,
                "marked_unread": False,
            },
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
            await ws.send_json({"messages": all_msgs[30:130]})
            with contextlib.suppress(Exception):
                while True:
                    await asyncio.sleep(5)

    with MockAppServer(setup) as srv, ChromeSession(f"{srv.url}/") as chrome:
        chrome.sign_in_dev("ana", url=f"{srv.url}/spaces/spc_deal", by_storage=True)
        chrome.wait_for("document.body.innerText.includes('Room message #3')")
        ChromeSession.wait_until(
            lambda: bool(first_ws_drop), timeout=5.0, interval=0.05, msg="Initial WebSocket did not connect"
        )

        phase["after_sleep"] = True
        loop, ev = first_ws_drop[0]
        loop.call_soon_threadsafe(ev.set)

        chrome.wait_for("document.body.innerText.includes('Room message #130')", timeout=8.0)
        time.sleep(0.35)

        assert chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_130\"]'))"), (
            "Latest message #130 should be visible"
        )
        assert not chrome.eval("Boolean(document.querySelector('[data-message-id=\"msg_1\"]'))"), (
            "Old message #1 was glued above newest page with a silent gap!"
        )
        assert chrome.eval(
            "[...document.querySelectorAll('button')].some(b => /older|earlier/i.test(b.textContent || ''))"
        ), "Expected Load older button because olderCursor should be set to latest.older"
