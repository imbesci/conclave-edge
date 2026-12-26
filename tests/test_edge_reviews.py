"""Edge co-review routes: comments, apply worker (Word/Excel/PPTX/Markdown), tracked changes, direct edits, threads & routing."""

from __future__ import annotations

import asyncio
import io
import json
import os
import time
from pathlib import Path

import docx
import httpx
import openpyxl
from edge_api import docx_review as dr

from .browser_driver import ChromeSession, require_chrome
from .conftest import TOKEN, Served
from .helpers import as_user, create_room

FIXTURES = Path(__file__).parent / "fixtures" / "office"
CORE_HEADERS = {"Authorization": f"Bearer {TOKEN}", "X-Conclave-Service": "agents"}


def _answer_review(session_url: str, review_id: str, comments: list[dict]) -> None:
    claimed = httpx.post(f"{session_url}/v1/launches/claim", headers=CORE_HEADERS, json={"limit": 20}).json()
    for c in claimed:
        t = httpx.get(f"{session_url}/v1/tasks/{c['task_id']}", headers=CORE_HEADERS).json()
        if t.get("purpose_ref") == review_id:
            r = httpx.post(
                f"{session_url}/v1/tasks/{c['task_id']}/result",
                headers=CORE_HEADERS,
                json={"result": {"comments": comments}},
            )
            r.raise_for_status()
            return
    raise AssertionError(f"launch for review {review_id} not found")


def _make_inline(session_url: str, room: str, actor: str, content: str, kind: str, title: str) -> str:
    # Create an inline artifact via an agent task or direct upload; using task artifact endpoint tests the real path
    t = httpx.post(
        f"{session_url}/v1/tasks",
        headers=CORE_HEADERS,
        json={"space_id": room, "requested_by": actor, "agent_role": "lead"},
    ).json()["task_id"]
    r = httpx.post(
        f"{session_url}/v1/tasks/{t}/artifacts",
        headers=CORE_HEADERS,
        json={"title": title, "render_mode": kind, "content": content},
    )
    r.raise_for_status()
    httpx.post(f"{session_url}/v1/tasks/{t}/status", headers=CORE_HEADERS, json={"status": "done"}).raise_for_status()
    return r.json()["artifact_id"]


def test_docx_comments_apply_tracked_changes_and_settle_e2e(client, stack):
    room = create_room(client, "ana", "DOCX Review", ["ben"])

    # Upload a Word document
    doc_bytes = (FIXTURES / "tool-memo.docx").read_bytes()
    up = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("memo.docx", doc_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        headers=as_user("ana"),
    )
    assert up.status_code == 201, up.text
    art_id = up.json()["artifact_id"]

    # List blocks via edge
    blocks = client.get(f"/api/spaces/{room}/artifacts/{art_id}/blocks", headers=as_user("ana")).json()["blocks"]
    target = next(b for b in blocks if "4.2x" in b["text"])

    # Add anchored comment with long quote + reply + edit + delete
    c1 = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Update leverage to 4.8x @ben", "anchor": {"kind": "paragraph", "ref": target["ref"], "quote": target["text"]}},
        headers=as_user("ana"),
    )
    assert c1.status_code == 201, c1.text
    cid1 = c1.json()["comment_id"]

    rep = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Confirmed from Q4 model.", "reply_to": cid1},
        headers=as_user("ben"),
    )
    assert rep.status_code == 201, rep.text

    # Edit own comment; someone else gets 403
    assert (
        client.patch(
            f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
            json={"body": "nope"},
            headers=as_user("ben"),
        ).status_code
        == 403
    )
    patched = client.patch(
        f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
        json={"body": "Update leverage to 4.8x per Q4 model @ben"},
        headers=as_user("ana"),
    )
    assert patched.status_code == 200 and patched.json()["edited_at"]

    # Outsider gets 404
    assert client.get(f"/api/spaces/{room}/artifacts/{art_id}/comments", headers=as_user("chloe")).status_code == 404

    # Apply comment -> core enqueues background run -> agent returns exact edit -> edge worker writes tracked changes!
    rv = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/reviews",
        json={"comment_ids": [cid1], "instruction": "Apply cleanly", "role": "lead"},
        headers=as_user("ana"),
    )
    assert rv.status_code == 201, rv.text
    rid = rv.json()["review_id"]
    _answer_review(
        stack["session"],
        rid,
        [{"comment": 1, "edits": [{"ref": target["ref"], "old": "4.2x", "new": "4.8x"}]}],
    )
    from edge_api.review_worker import drain_reviews_once

    processed = asyncio.run(drain_reviews_once())
    assert processed >= 1

    done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ben")).json()
    assert done["status"] == "done" and done["new_version"] == 2, done
    v2_id = done["new_artifact_id"]

    # Tracked changes are listed on v2
    tc = client.get(f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes", headers=as_user("ben")).json()["changes"]
    assert len(tc) >= 1 and any("4.8x" in c["after"] for c in tc), tc

    # Accept all tracked changes -> creates v3 cleanly without remaining tracked changes
    settled = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "accept", "remove_comments": True},
        headers=as_user("ben"),
    )
    assert settled.status_code == 201, settled.text
    v3_id = settled.json()["artifact"]["artifact_id"]
    assert settled.json()["artifact"]["version"] == 3
    assert client.get(f"/api/spaces/{room}/artifacts/{v3_id}/tracked-changes", headers=as_user("ana")).json()["changes"] == []

    # Settling v2 again with only_if_latest=True fails with 409 newer_version!
    stale = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "reject", "only_if_latest": True},
        headers=as_user("ana"),
    )
    assert stale.status_code == 409 and stale.json()["detail"]["error"] == "newer_version"

    # Downloaded v3 parses cleanly in python-docx and contains 4.8x
    raw_v3 = client.get(f"/api/artifacts/{v3_id}", headers=as_user("ana")).content
    parsed = docx.Document(io.BytesIO(raw_v3))
    full_text = "\n".join(p.text for p in parsed.paragraphs)
    assert "4.8x" in full_text and dr.list_changes(raw_v3) == []


def test_xlsx_and_pptx_apply_comments_through_worker(client, stack):
    room = create_room(client, "ana", "Office Review", ["ben"])

    # Excel workbook
    xlsx_bytes = (FIXTURES / "tool-model.xlsx").read_bytes()
    x_id = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("model.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=as_user("ana"),
    ).json()["artifact_id"]
    x_blocks = client.get(f"/api/spaces/{room}/artifacts/{x_id}/blocks", headers=as_user("ana")).json()["blocks"]
    num_cell = next(b for b in x_blocks if b["text"] == "25")
    sheet_name, cell_ref = num_cell["ref"].split("!")
    xc = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/comments",
        json={"body": "Change to 30", "anchor": {"kind": "cell", "sheet": sheet_name, "range": cell_ref, "quote": "25"}},
        headers=as_user("ben"),
    ).json()["comment_id"]
    x_rid = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/reviews",
        json={"comment_ids": [xc]},
        headers=as_user("ana"),
    ).json()["review_id"]
    from edge_api.review_worker import drain_reviews_once

    _answer_review(stack["session"], x_rid, [{"comment": 1, "edits": [{"ref": num_cell["ref"], "old": "25", "new": "30"}]}])
    asyncio.run(drain_reviews_once())
    x_done = client.get(f"/api/spaces/{room}/reviews/{x_rid}", headers=as_user("ana")).json()
    assert x_done["status"] == "done"
    wb = openpyxl.load_workbook(io.BytesIO(client.get(f"/api/artifacts/{x_done['new_artifact_id']}", headers=as_user("ana")).content))
    assert wb[sheet_name][cell_ref].value == 30

    # PowerPoint deck
    pptx_bytes = (FIXTURES / "tool-deck.pptx").read_bytes()
    p_id = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("deck.pptx", pptx_bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation")},
        headers=as_user("ana"),
    ).json()["artifact_id"]
    p_blocks = client.get(f"/api/spaces/{room}/artifacts/{p_id}/blocks", headers=as_user("ana")).json()["blocks"]
    p_first = p_blocks[0]
    pc = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/comments",
        json={"body": "Update heading", "anchor": {"kind": "slide", "slide": 1, "quote": p_first["text"][:40]}},
        headers=as_user("ben"),
    ).json()["comment_id"]
    p_rid = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/reviews",
        json={"comment_ids": [pc]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(
        stack["session"],
        p_rid,
        [{"comment": 1, "edits": [{"ref": p_first["ref"], "old": p_first["text"], "new": "Revised Q4 Deck"}]}],
    )
    asyncio.run(drain_reviews_once())
    p_done = client.get(f"/api/spaces/{room}/reviews/{p_rid}", headers=as_user("ana")).json()
    assert p_done["status"] == "done" and p_done["new_version"] == 2


def test_direct_edits_compare_and_conflict_detection(client, stack):
    room = create_room(client, "ana", "Direct Edit", ["ben"])

    # Inline markdown artifact
    md_id = _make_inline(stack["session"], room, "ana", "# Memo\n\nLeverage is 4.2x.\n", "markdown", "Memo")
    v2 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.5x.\n", "note": "Ben update"},
        headers=as_user("ben"),
    )
    assert v2.status_code == 201 and v2.json()["version"] == 2
    v2_id = v2.json()["artifact_id"]

    # Ana saves against v1 -> 409 newer_version
    conflict = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_user("ana"),
    )
    assert conflict.status_code == 409 and conflict.json()["detail"]["artifact_id"] == v2_id

    # Ana compares her unsaved draft against v2, then overwrites cleanly
    cmp = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/compare",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_user("ana"),
    )
    assert cmp.status_code == 200 and cmp.json()["identical"] is False
    v3 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n", "overwrite": True},
        headers=as_user("ana"),
    )
    assert v3.status_code == 201 and v3.json()["version"] == 3

    # Inline chart artifact validation
    chart_spec = {
        "type": "bar",
        "title": "Leverage",
        "xKey": "year",
        "series": [{"key": "lev", "label": "Net leverage"}],
        "data": [{"year": "FY24", "lev": 4.2}],
    }
    ch_id = _make_inline(stack["session"], room, "ana", json.dumps(chart_spec), "chart", "Leverage")
    bad_chart = client.post(
        f"/api/spaces/{room}/artifacts/{ch_id}/edits",
        json={"content": json.dumps({**chart_spec, "data": [{"year": "FY24", "lev": "bad"}]})},
        headers=as_user("ana"),
    )
    assert bad_chart.status_code == 400
    good_chart = client.post(
        f"/api/spaces/{room}/artifacts/{ch_id}/edits",
        json={"content": json.dumps({**chart_spec, "title": "Updated Leverage"})},
        headers=as_user("ana"),
    )
    assert good_chart.status_code == 201 and good_chart.json()["version"] == 2

    # Stored uploaded markdown file direct edit
    up_md = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("notes.md", b"# Notes\n\nInitial line.\n", "text/markdown")},
        headers=as_user("ana"),
    ).json()["artifact_id"]
    ed_md = client.post(
        f"/api/spaces/{room}/artifacts/{up_md}/edits",
        json={"content": "# Notes\n\nEdited line.\n", "note": "Direct edit"},
        headers=as_user("ben"),
    )
    assert ed_md.status_code == 201 and ed_md.json()["version"] == 2
    assert b"Edited line." in client.get(f"/api/artifacts/{ed_md.json()['artifact_id']}", headers=as_user("ana")).content


def test_send_people_vs_agent_and_thread_deep_link(client, stack):
    room = create_room(client, "ana", "Team Chat", ["ben"])
    runs_before = len(stack["agents_seen"]["runs"])

    # Message to people NEVER starts an agent run and returns a full Message object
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

    # Mentioning @analyst while in people mode starts @analyst in the thread
    res_mention = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "@analyst run the leverage sensitivity", "to": "people", "thread_root_id": root_id},
        headers=as_user("ben"),
    )
    assert res_mention.status_code == 201 and res_mention.json()["to"] == "agent" and res_mention.json()["role"] == "analyst"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    assert stack["agents_seen"]["runs"][-1]["thread_root_id"] == root_id

    # Reply to people in thread -> no new run, full Message returned with thread_root_id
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

    # Fallback on read-back GET failure (Upstream and httpx.ReadTimeout) still returns 201 with complete Message & 1 POST
    import httpx
    from edge_api.clients import Upstream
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

        svc.core = _flaky_core  # type: ignore[method-assign]
        try:
            fb = client.post(
                f"/api/spaces/{room}/send",
                json={"text": "Fallback check", "to": "people", "thread_root_id": root_id},
                headers=as_user("ana"),
            )
        finally:
            svc.core = orig_core  # type: ignore[method-assign]
        assert fb.status_code == 201 and post_calls == 1
        fb_msg = fb.json()["message"]
        assert fb_msg["author"] == "ana" and fb_msg["kind"] == "chat"
        assert fb_msg["body"]["text"] == "Fallback check"
        assert fb_msg["thread_root_id"] == root_id and fb_msg["task_id"] is None and fb_msg.get("created_at")

    # Personal space always routes to agent even if to="people" is sent
    personal_res = client.post(
        "/api/spaces/personal_ana/send",
        json={"text": "Draft a quick summary", "to": "people"},
        headers=as_user("ana"),
    )
    assert personal_res.status_code == 201 and personal_res.json()["to"] == "agent"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 2

    # Late joiner cannot read the earlier thread or deep-linked reply
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana")).raise_for_status()
    assert client.get(f"/api/spaces/{room}/messages/{reply_id}", headers=as_user("chloe")).status_code == 404
    assert client.get(f"/api/spaces/{room}/messages", params={"thread_root_id": root_id}, headers=as_user("chloe")).status_code == 404

    # Live WebSocket forwards thread typing and comment events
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

        # A page that was in the background asks whether its connection still works
        ws_ana.send_json({"type": "ping"})
        assert any(ws_ana.receive_json().get("pong") for _ in range(15))


def test_chrome_co_review_threads_audience_and_editors(client, stack):
    """Headless Chrome E2E of co-review: default-to-people composer, live thread drawer, Markdown/Chart direct editors,
    anchored comments, and Word tracked changes in light, dark, and 390px phone layouts."""
    from edge_api.app import app as edge_app

    require_chrome()

    shots_dir = Path(os.environ["REVIEW_SHOTS_DIR"]) if os.environ.get("REVIEW_SHOTS_DIR") else None

    # Prepare a shared room with Ana & Ben, a Markdown memo, a Chart, and a Word doc with tracked changes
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

        # Wait for the shared room composer audience bar (defaults to "Message people" in a 2-person room!)
        chrome.wait_for(
            "(document.querySelector('[data-testid=\"composer-audience-hint\"]')?.textContent || '').includes(\"agent won't answer\")"
        )

        # Post a message to people -> verify NO agent run started
        runs_before = len(stack["agents_seen"]["runs"])
        chrome.set_value('[data-testid="conclave-composer"] textarea#msg', "Ben, please double check leverage.")
        chrome.click('[data-testid="conclave-composer"] form button[type="submit"]')
        chrome.wait_for(
            "(document.querySelector('section.feed')?.innerText || '').includes('Ben, please double check leverage.')"
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before

        # Open thread drawer from that message and reply to people in the thread
        chrome.wait_for(
            "[...document.querySelectorAll('.msg-chat button')].some(el => (el.textContent || '').includes('Reply'))"
        )
        chrome.click_text(".msg-chat button", "Reply")
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="conclave-thread-drawer"]\'))')
        chrome.set_value(
            '[data-testid="conclave-thread-drawer"] textarea.thread-composer-input',
            "Confirmed 4.2x from Q4 schedule.",
        )
        chrome.click('[data-testid="conclave-thread-drawer"] form button[type="submit"]')
        chrome.wait_for(
            '(document.querySelector(\'[data-testid="conclave-thread-drawer"]\')?.innerText || "").includes(\'Confirmed 4.2x from Q4 schedule.\')'
        )
        assert len(stack["agents_seen"]["runs"]) == runs_before
        chrome.screenshot(shots_dir / "01-room-people-and-thread-light.png" if shots_dir else None)

        # Open the Markdown artifact -> Edit tab -> save v2, then Comments tab -> add comment
        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{md_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="artifact-edit-tab"]\'))', desc="markdown edit tab")
        chrome.click('[data-testid="artifact-edit-tab"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="direct-editor"] textarea\'))', desc="direct-editor textarea")
        chrome.set_value(
            '[data-testid="direct-editor"] textarea',
            "# Q4 Credit Memo\n\nLeverage at close was 4.4x on $215M EBITDA.\n\nInterest coverage remains tight.\n",
        )
        chrome.screenshot(shots_dir / "02-markdown-direct-editor-light.png" if shots_dir else None)
        chrome.click_text('[data-testid="direct-editor"] button', "Save as v")
        chrome.wait_for(
            '(document.querySelector(\'[data-testid="conclave-artifact-drawer"] .artifact-head\')?.innerText || "").includes(\'v2\')',
            desc="v2 in artifact-head",
        )
        assert "v2" in (
            chrome.eval('document.querySelector(\'[data-testid="conclave-artifact-drawer"] .artifact-head\')?.innerText || ""')
            or ""
        )

        # Comments tab on Markdown v2
        chrome.click('[data-testid="artifact-comments-tab"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="review-comments-panel"]\'))')
        chrome.set_value('[data-testid="review-comments-panel"] textarea.review-textarea', "Tighten coverage note @ben")
        chrome.click('[data-testid="review-comments-panel"] form button[type="submit"]')
        chrome.wait_for(
            '(document.querySelector(\'[data-testid="review-comments-panel"]\')?.innerText || "").includes(\'Tighten coverage note\')'
        )
        assert chrome.eval('Boolean(document.querySelector(\'[data-testid="apply-comments-toggle"]\'))')
        chrome.click('[data-testid="apply-comments-toggle"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="apply-comments-box"]\'))')
        chrome.screenshot(shots_dir / "02b-comments-and-apply-light.png" if shots_dir else None)

        # Toggle dark mode and inspect Chart DirectEditor + Word TrackedChangesPanel
        chrome.click('button[aria-label="Toggle theme"]')
        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{ch_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="artifact-edit-tab"]\'))', desc="chart edit tab")
        chrome.click('[data-testid="artifact-edit-tab"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="direct-editor"] table\'))', desc="chart editor table")
        chrome.screenshot(shots_dir / "03-chart-editor-dark.png" if shots_dir else None)

        # Word document with tracked changes in dark mode
        chrome.eval(
            f"window.history.pushState(null, '', '/spaces/{room}/artifacts/{doc_id}');"
            "window.dispatchEvent(new PopStateEvent('popstate')); true"
        )
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="artifact-tracked-tab"]\'))')
        chrome.click('[data-testid="artifact-tracked-tab"]')
        chrome.wait_for('Boolean(document.querySelector(\'[data-testid="tracked-changes-panel"]\'))')
        chrome.screenshot(shots_dir / "04-docx-tracked-changes-dark.png" if shots_dir else None)

        # Switch back to light mode and inspect 390px phone layout (in one CDP session so emulation persists!)
        chrome.click('button[aria-label="Toggle theme"]')
        chrome.click('button[aria-label="Close artifact drawer"]')
        chrome.set_viewport(390, 844, mobile=True, scale=2)
        time.sleep(0.25)
        overflow = chrome.overflow_px()
        assert overflow <= 4, f"Mobile horizontal overflow: {overflow}px"
        chrome.screenshot(shots_dir / "05-mobile-390px-light.png" if shots_dir else None)


def test_cancel_while_worker_is_saving_deletes_stray_file_and_leaves_comments_open(client, stack, monkeypatch):
    """If the user stops a review while the edge worker is applying it, the worker's newly written bytes are deleted,
    no version is created, and comments remain open."""
    from edge_api import review_worker

    room = create_room(client, "ana", "Cancel Mid-Save", ["ben"])
    doc_bytes = (FIXTURES / "tool-memo.docx").read_bytes()
    art_id = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("memo.docx", doc_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        headers=as_user("ana"),
    ).json()["artifact_id"]
    blocks = client.get(f"/api/spaces/{room}/artifacts/{art_id}/blocks", headers=as_user("ana")).json()["blocks"]
    target = next(b for b in blocks if "4.2x" in b["text"])
    cid = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Change 4.2x to 4.8x", "anchor": {"kind": "paragraph", "ref": target["ref"], "quote": target["text"]}},
        headers=as_user("ana"),
    ).json()["comment_id"]
    rid = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/reviews",
        json={"comment_ids": [cid]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(stack["session"], rid, [{"comment": 1, "edits": [{"ref": target["ref"], "old": "4.2x", "new": "4.8x"}]}])

    # Claim the job directly (status -> 'applying')
    jobs = httpx.post(f"{stack['session']}/v1/reviews/claim", headers=CORE_HEADERS, json={"limit": 10}).json()
    job = next(j for j in jobs if j["review_id"] == rid)

    written_uris: list[str] = []
    real_store = review_worker.store_file_payload

    async def store_then_cancel(**kw):
        uri, file_payload, text_pending = await real_store(**kw)
        written_uris.append(uri)
        assert uri.startswith("file://") and Path(uri.removeprefix("file://")).exists()
        # User clicks Stop right after the worker wrote the file to disk, before /applied runs
        stop_resp = client.post(f"/api/spaces/{room}/reviews/{rid}/cancel", headers=as_user("ana"))
        assert stop_resp.status_code == 200
        assert stop_resp.json()["status"] == "cancelled" and stop_resp.json()["cancelled"] is True
        return uri, file_payload, text_pending

    monkeypatch.setattr(review_worker, "store_file_payload", store_then_cancel)
    result = asyncio.run(review_worker.process_review_job(job))
    assert result["status"] == "cancelled" and result["artifact_id"] is None

    # Stray stored file must have been deleted, no v2 exists, and comment stays open
    assert len(written_uris) == 1
    assert not Path(written_uris[0].removeprefix("file://")).exists(), "stray file was left behind after cancel!"
    detail = client.get(f"/api/spaces/{room}/artifacts/{art_id}", headers=as_user("ana")).json()
    assert len(detail["versions"]) == 1
    assert detail["comments"][0]["status"] == "open" and detail["comments"][0]["settled_by_artifact_id"] is None


def test_apply_comments_e2e_for_every_stored_and_inline_file_kind_and_damaged_files(client, stack):
    """Every file kind offering 'Apply comments' (Markdown, text, HTML, SVG, Mermaid, chart, CSV, JSON, Word, Excel,
    PowerPoint — inline and stored) gets all the way to v2, and damaged files fail with a clear error message."""
    from edge_api.clients import write_artifact
    from edge_api.review_worker import drain_reviews_once

    room = create_room(client, "ana", "All Formats Review", ["ben"])

    def _register_stored(name: str, kind: str, raw: bytes) -> str:
        uri = asyncio.run(write_artifact(room, 1, name, raw))
        r = httpx.post(
            f"{stack['session']}/v1/spaces/{room}/uploads",
            headers=CORE_HEADERS,
            json={
                "uploaded_by": "ana",
                "uri": uri,
                "name": name,
                "kind": kind,
                "size_bytes": len(raw),
                "chunks": [
                    {
                        "page": 1,
                        "ord": 0,
                        "heading": "",
                        "text": raw.replace(b"\x00", b"").decode("utf-8", errors="replace")[:4000] or "file",
                    }
                ],
            },
        )
        r.raise_for_status()
        return r.json()["artifact_id"]

    # 1. All stored text/chart kinds through the real edge POST /reviews + review_worker -> v2
    chart_spec = {
        "type": "bar",
        "title": "Leverage",
        "xKey": "year",
        "series": [{"key": "lev", "label": "Net leverage"}],
        "data": [{"year": "FY24", "lev": 4.2}, {"year": "FY25", "lev": 3.9}],
    }
    stored_cases = [
        ("memo.md", "markdown", b"# Memo\n\nLeverage is 4.2x.\n", "L3", "4.2x", "4.8x", b"4.8x"),
        ("notes.txt", "text", b"Summary\nLeverage is 4.2x.\n", "L2", "4.2x", "4.8x", b"4.8x"),
        ("brief.html", "html", b"<!doctype html><html><body><p>Leverage is 4.2x.</p></body></html>", "L1", "4.2x", "4.8x", b"4.8x"),
        ("diagram.svg", "svg", b'<svg xmlns="http://www.w3.org/2000/svg"><text>Leverage 4.2x</text></svg>', "L1", "4.2x", "4.8x", b"4.8x"),
        ("flow.mmd", "mermaid", b"flowchart LR\n  A[4.2x] --> B[End]\n", "L2", "4.2x", "4.8x", b"4.8x"),
        ("rev.chart.json", "chart", json.dumps(chart_spec).encode("utf-8"), "data:1:lev", "3.9", "4.5", b"4.5"),
        ("table.csv", "csv", b"metric,value\nleverage,4.2\n", "L2", "4.2", "4.8", b"4.8"),
        ("data.json", "json", b'{\n  "leverage": 4.2\n}\n', "L2", "4.2", "4.8", b"4.8"),
    ]
    for fname, kind, raw, ref, old, new, expected in stored_cases:
        art_id = _register_stored(fname, kind, raw)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": f"Update {fname}", "anchor": {}},
            headers=as_user("ben"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 201, (fname, rv.status_code, rv.text)
        rid = rv.json()["review_id"]
        _answer_review(stack["session"], rid, [{"comment": 1, "edits": [{"ref": ref, "old": old, "new": new}]}])
        asyncio.run(drain_reviews_once())
        done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ana")).json()
        assert done["status"] == "done" and done["new_version"] == 2, (fname, done)
        v2_id = done["new_artifact_id"]
        v2_meta = client.get(f"/api/spaces/{room}/artifacts/{v2_id}", headers=as_user("ana")).json()["artifact"]
        assert v2_meta["render_mode"] == kind, (fname, v2_meta["render_mode"])
        v2_bytes = client.get(f"/api/artifacts/{v2_id}", headers=as_user("ana")).content
        assert expected in v2_bytes, (fname, v2_bytes)

    # 2. Inline interactive kinds through edge POST /reviews -> immediate v2 (no worker needed)
    for mode, title, content, ref, old, new, expected in (
        ("markdown", "Inline MD", "# Title\n\nRate is 5.0%.\n", "L3", "5.0%", "5.5%", "5.5%"),
        ("html", "Inline HTML", "<div><p>Rate is 5.0%.</p></div>", "L1", "5.0%", "5.5%", "5.5%"),
        ("svg", "Inline SVG", '<svg xmlns="http://www.w3.org/2000/svg"><text>5.0%</text></svg>', "L1", "5.0%", "5.5%", "5.5%"),
        ("mermaid", "Inline MMD", "graph TD\n  A[5.0%] --> B[OK]\n", "L2", "5.0%", "5.5%", "5.5%"),
        ("chart", "Inline Chart", json.dumps(chart_spec), "data:0:lev", "4.2", "4.6", "4.6"),
    ):
        art_id = _make_inline(stack["session"], room, "ana", content, mode, title)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": f"Update {mode}", "anchor": {}},
            headers=as_user("ben"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 201, (mode, rv.status_code, rv.text)
        rid = rv.json()["review_id"]
        _answer_review(stack["session"], rid, [{"comment": 1, "edits": [{"ref": ref, "old": old, "new": new}]}])
        done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_user("ana")).json()
        assert done["status"] == "done" and done["new_version"] == 2, (mode, done)
        v2 = client.get(f"/api/spaces/{room}/artifacts/{done['new_artifact_id']}", headers=as_user("ana")).json()["artifact"]
        assert expected in v2["inline_content"]

    # 3. Damaged files across Office, chart, JSON, and text fail cleanly with 400 + readable detail (never 500)
    damaged_cases = [
        ("broken.docx", "docx", b"PK\x03\x04not a real docx"),
        ("broken.xlsx", "xlsx", b"not an excel workbook"),
        ("broken.pptx", "pptx", b"not a powerpoint deck"),
        ("bad.chart.json", "chart", b'{"type": "bar", "xKey": "q", "data": [{"q": "Q1", "y": 1}]}'),
        ("corrupt.chart.json", "chart", b"{not valid json"),
        ("broken.json", "json", b"{broken json"),
        ("binary.md", "markdown", b"\x89PNG\r\n\x1a\n\x00\x00\x00IHDR"),
        ("badutf8.txt", "text", b"\xff\xfe\xfd\xfc"),
        ("empty.html", "html", b"   \n\t  "),
    ]
    for fname, kind, raw in damaged_cases:
        art_id = _register_stored(fname, kind, raw)
        cid = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/comments",
            json={"body": "Try to edit damaged file", "anchor": {}},
            headers=as_user("ana"),
        ).json()["comment_id"]
        rv = client.post(
            f"/api/spaces/{room}/artifacts/{art_id}/reviews",
            json={"comment_ids": [cid]},
            headers=as_user("ana"),
        )
        assert rv.status_code == 400, (fname, rv.status_code, rv.text)
        detail_msg = rv.json().get("detail")
        assert isinstance(detail_msg, str) and len(detail_msg) >= 10, (fname, rv.text)

    # 4. File corrupted on disk after review started fails cleanly via review_worker (status='failed' with clear error)
    good_uri_art = _register_stored("corrupt_later.docx", "docx", (FIXTURES / "tool-memo.docx").read_bytes())
    good_blocks = client.get(f"/api/spaces/{room}/artifacts/{good_uri_art}/blocks", headers=as_user("ana")).json()["blocks"]
    t0 = next(b for b in good_blocks if "4.2x" in b["text"])
    cid_l = client.post(
        f"/api/spaces/{room}/artifacts/{good_uri_art}/comments",
        json={"body": "Update 4.2x", "anchor": {}},
        headers=as_user("ana"),
    ).json()["comment_id"]
    rid_l = client.post(
        f"/api/spaces/{room}/artifacts/{good_uri_art}/reviews",
        json={"comment_ids": [cid_l]},
        headers=as_user("ana"),
    ).json()["review_id"]
    _answer_review(stack["session"], rid_l, [{"comment": 1, "edits": [{"ref": t0["ref"], "old": "4.2x", "new": "4.8x"}]}])
    # Corrupt the stored bytes on disk before the worker runs
    art_row = httpx.get(
        f"{stack['session']}/v1/spaces/{room}/artifacts/{good_uri_art}/detail",
        headers=CORE_HEADERS,
        params={"viewer": "ana"},
    ).json()["artifact"]
    Path(str(art_row["uri"]).removeprefix("file://")).write_bytes(b"corrupted bytes")
    asyncio.run(drain_reviews_once())
    failed_rv = client.get(f"/api/spaces/{room}/reviews/{rid_l}", headers=as_user("ana")).json()
    assert failed_rv["status"] == "failed" and failed_rv["error"] and failed_rv["new_artifact_id"] is None


def test_one_broken_review_is_reported_and_the_next_one_still_runs(client, monkeypatch):
    from edge_api import review_worker as rw

    told: list[tuple[str, str]] = []

    class _Core:
        async def core(self, _method, path, json=None, **_kw):
            if path == "/v1/reviews/claim":
                return [{"review_id": r, "attempt": 1, "render_mode": "docx", "uri": "x"} for r in ("one", "two")]
            told.append((path, json.get("error", "")))
            return {"status": "failed", "artifact_id": None}

    async def _read(_uri):
        return b"x"

    async def _boom(*_a, **_kw):
        raise ZeroDivisionError("odd file")

    monkeypatch.setattr(rw, "svc", _Core())
    monkeypatch.setattr(rw, "read_artifact", _read)
    monkeypatch.setattr(rw, "review_apply_edits_isolated", _boom)
    assert asyncio.run(rw.drain_reviews_once()) == 2
    assert [p for p, _ in told] == ["/v1/reviews/one/applied", "/v1/reviews/two/applied"]
    assert all("couldn't be written" in e and "odd file" not in e for _, e in told)
