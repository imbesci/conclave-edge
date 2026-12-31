from __future__ import annotations

import json
import os
import time
from pathlib import Path

from tests.browser_driver import ChromeSession, require_chrome
from tests.conftest import Served
from tests.documents.reviews.helpers import FIXTURES, _make_inline
from tests.helpers import as_user, create_room


def test_send_people_vs_agent_and_thread_deep_link(client, stack):
    room = create_room(client, "ana", "Team Chat", ["ben"])
    runs_before = len(stack["agents_seen"]["runs"])

    res_people = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "Ben, did you check the Q4 debt schedule?", "to": "people"},
        headers=as_user("ana"),
    )
    assert res_people.status_code == 201 and res_people.json()["to"] == "people"
    assert len(stack["agents_seen"]["runs"]) == runs_before
    root_msg = res_people.json()["message"]
    assert root_msg["author"] == "ana"
    assert root_msg["kind"] == "chat"
    assert root_msg["body"]["text"] == "Ben, did you check the Q4 debt schedule?"
    assert root_msg.get("created_at")
    assert root_msg.get("thread_root_id") is None
    root_id = root_msg["message_id"]

    res_mention = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "@analyst run the leverage sensitivity", "to": "people", "thread_root_id": root_id},
        headers=as_user("ben"),
    )
    assert (
        res_mention.status_code == 201
        and res_mention.json()["to"] == "agent"
        and res_mention.json()["role"] == "analyst"
    )
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    assert stack["agents_seen"]["runs"][-1]["thread_root_id"] == root_id

    rep = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "Looks good to me.", "to": "people", "thread_root_id": root_id},
        headers=as_user("ana"),
    )
    assert rep.status_code == 201 and rep.json()["to"] == "people"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    rep_msg = rep.json()["message"]
    assert rep_msg["author"] == "ana" and rep_msg["kind"] == "chat"
    assert rep_msg["body"]["text"] == "Looks good to me."
    assert rep_msg.get("created_at") and rep_msg["thread_root_id"] == root_id
    reply_id = rep_msg["message_id"]
    fetched = client.get(f"/api/spaces/{room}/messages/{reply_id}", headers=as_user("ben"))
    assert fetched.status_code == 200 and fetched.json()["thread_root_id"] == root_id

    import httpx
    from edge_api.clients.services import Upstream
    from edge_api.deps import svc

    orig_core = svc.core
    for exc_factory in (lambda: Upstream(503, "busy"), lambda: httpx.ReadTimeout("slow")):
        post_calls = 0

        async def _flaky_core(method: str, path: str, _make_exc=exc_factory, **kw):
            nonlocal post_calls
            if method == "POST" and path.endswith("/messages"):
                post_calls += 1
                return await orig_core(method, path, **kw)
            if method == "GET" and "/messages/msg_" in path:
                raise _make_exc()
            return await orig_core(method, path, **kw)

        svc.core = _flaky_core
        try:
            fb = client.post(
                f"/api/spaces/{room}/send",
                json={"text": "Fallback check", "to": "people", "thread_root_id": root_id},
                headers=as_user("ana"),
            )
        finally:
            svc.core = orig_core
        assert fb.status_code == 201 and post_calls == 1
        fb_msg = fb.json()["message"]
        assert fb_msg["author"] == "ana" and fb_msg["kind"] == "chat"
        assert fb_msg["body"]["text"] == "Fallback check"
        assert fb_msg["thread_root_id"] == root_id and fb_msg["task_id"] is None and fb_msg.get("created_at")

    personal_res = client.post(
        "/api/spaces/personal_ana/send",
        json={"text": "Draft a quick summary", "to": "people"},
        headers=as_user("ana"),
    )
    assert personal_res.status_code == 201 and personal_res.json()["to"] == "agent"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 2

    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")
    ).raise_for_status()
    assert client.get(f"/api/spaces/{room}/messages/{reply_id}", headers=as_user("chloe")).status_code == 404
    assert (
        client.get(
            f"/api/spaces/{room}/messages", params={"thread_root_id": root_id}, headers=as_user("chloe")
        ).status_code
        == 404
    )

    with client.websocket_connect(f"/api/spaces/{room}/live?as=ana") as ws_ana:
        _ = ws_ana.receive_json()
        with client.websocket_connect(f"/api/spaces/{room}/live?as=ben") as ws_ben:
            _ = ws_ben.receive_json()
            ws_ben.send_json({"type": "typing", "typing": True, "thread_root_id": root_id})
            saw_thread_typing = False
            for _ in range(15):
                frame = ws_ana.receive_json()
                typers = frame.get("typing") or []
                if any(t.get("principal_id") == "ben" and t.get("thread_root_id") == root_id for t in typers):
                    saw_thread_typing = True
                    break
            assert saw_thread_typing

        ws_ana.send_json({"type": "ping"})
        assert any(ws_ana.receive_json().get("pong") for _ in range(15))


def test_chrome_co_review_threads_audience_and_editors(client, stack):
    """Headless Chrome E2E of co-review: default-to-people composer, live thread drawer, Markdown/Chart direct editors,
    anchored comments, and Word tracked changes in light, dark, and 390px phone layouts."""
    from edge_api.app import app as edge_app

    require_chrome()

    shots_dir = Path(os.environ["REVIEW_SHOTS_DIR"]) if os.environ.get("REVIEW_SHOTS_DIR") else None

    room = create_room(client, "ana", "Q4 Credit Committee", ["ben"])
    md_id = _make_inline(
        stack["session"],
        room,
        "ana",
        "# Q4 Credit Memo\n\nLeverage at close was 4.2x on $215M EBITDA.\n\nInterest coverage remains tight.\n",
        "markdown",
        "Q4 Credit Memo",
    )
    chart_spec = {
        "type": "bar",
        "title": "Net Leverage Trend",
        "subtitle": "FY24-FY26 base case",
        "xKey": "year",
        "yLabel": "Leverage (x)",
        "valueSuffix": "x",
        "series": [{"key": "lev", "label": "Net leverage", "color": "#2563eb"}],
        "data": [{"year": "FY24", "lev": 4.2}, {"year": "FY25", "lev": 3.9}, {"year": "FY26", "lev": 3.5}],
    }
    ch_id = _make_inline(stack["session"], room, "ana", json.dumps(chart_spec), "chart", "Net Leverage Trend")
    tracked_bytes = (FIXTURES / "tool-memo-tracked.docx").read_bytes()
    doc_id = client.post(
        f"/api/spaces/{room}/files",
        files={
            "file": (
                "committee-memo.docx",
                tracked_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
        headers=as_user("ana"),
    ).json()["artifact_id"]

    with (
        Served(edge_app, "edge-review-chrome") as edge_srv,
        ChromeSession(f"{edge_srv.url}/spaces/{room}", width=1360, height=860) as chrome,
    ):
        chrome.sign_in_dev("ana")

        chrome.wait_for(
            "(document.querySelector('[data-testid=\"composer-audience-hint\"]')?.textContent || '').includes(\"agent won't answer\")"
        )

        runs_before = len(stack["agents_seen"]["runs"])
        chrome.set_value(
            '[data-testid="conclave-composer"] textarea#msg', "Ben, please double check leverage."
        )
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('Ben, please double check leverage.')"
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before

        chrome.wait_for(
            "[...document.querySelectorAll('.msg-chat button')].some(el => (el.textContent || '').includes('Reply'))"
        )
        chrome.click_text(".msg-chat button", "Reply")
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"conclave-thread-drawer\"]'))")
        chrome.set_value(
            '[data-testid="conclave-thread-drawer"] textarea.thread-composer-input',
            "Confirmed 4.2x from Q4 schedule.",
        )
        chrome.click('[data-testid="conclave-thread-drawer"] form button[type="submit"]')
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"conclave-thread-drawer\"]')?.innerText || \"\").includes('Confirmed 4.2x from Q4 schedule.')"
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before
        chrome.screenshot(shots_dir / "01-room-people-and-thread-light.png" if shots_dir else None)

        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{md_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"artifact-edit-tab\"]'))", desc="markdown edit tab"
        )
        chrome.click('[data-testid="artifact-edit-tab"]')
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"direct-editor\"] textarea'))",
            desc="direct-editor textarea",
        )
        chrome.set_value(
            '[data-testid="direct-editor"] textarea',
            "# Q4 Credit Memo\n\nLeverage at close was 4.4x on $215M EBITDA.\n\nInterest coverage remains tight.\n",
        )
        chrome.screenshot(shots_dir / "02-markdown-direct-editor-light.png" if shots_dir else None)
        chrome.click_text('[data-testid="direct-editor"] button', "Save as v")
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"conclave-artifact-drawer\"] .artifact-head')?.innerText || \"\").includes('v2')",
            desc="v2 in artifact-head",
        )
        assert "v2" in (
            chrome.eval(
                'document.querySelector(\'[data-testid="conclave-artifact-drawer"] .artifact-head\')?.innerText || ""'
            )
            or ""
        )

        chrome.click('[data-testid="artifact-comments-tab"]')
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"review-comments-panel\"]'))")
        chrome.set_value(
            '[data-testid="review-comments-panel"] textarea.review-textarea', "Tighten coverage note @ben"
        )
        chrome.click('[data-testid="review-comments-panel"] form button[type="submit"]')
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"review-comments-panel\"]')?.innerText || \"\").includes('Tighten coverage note')"
        )
        assert chrome.eval("Boolean(document.querySelector('[data-testid=\"apply-comments-toggle\"]'))")
        chrome.click('[data-testid="apply-comments-toggle"]')
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"apply-comments-box\"]'))")
        chrome.screenshot(shots_dir / "02b-comments-and-apply-light.png" if shots_dir else None)

        chrome.click('button[aria-label="Toggle theme"]')
        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{ch_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"artifact-edit-tab\"]'))", desc="chart edit tab"
        )
        chrome.click('[data-testid="artifact-edit-tab"]')
        chrome.wait_for(
            "Boolean(document.querySelector('[data-testid=\"direct-editor\"] table'))",
            desc="chart editor table",
        )
        chrome.screenshot(shots_dir / "03-chart-editor-dark.png" if shots_dir else None)

        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{doc_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"artifact-tracked-tab\"]'))")
        chrome.click('[data-testid="artifact-tracked-tab"]')
        chrome.wait_for("Boolean(document.querySelector('[data-testid=\"tracked-changes-panel\"]'))")
        chrome.screenshot(shots_dir / "04-docx-tracked-changes-dark.png" if shots_dir else None)

        chrome.click('button[aria-label="Toggle theme"]')
        chrome.click('button[aria-label="Close artifact drawer"]')
        chrome.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.25)
        overflow = chrome.overflow_px()
        assert overflow <= 4, f"Mobile horizontal overflow: {overflow}px"
        chrome.screenshot(shots_dir / "05-mobile-390px-light.png" if shots_dir else None)
