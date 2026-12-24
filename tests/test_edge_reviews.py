"""Edge co-review routes: comments, apply worker (Word/Excel/PPTX/Markdown), tracked changes, direct edits, threads & routing."""

from __future__ import annotations

import asyncio
import io
import json
from pathlib import Path

import docx
import httpx
import openpyxl
from edge_api import docx_review as dr

from .conftest import TOKEN

FIXTURES = Path(__file__).parent / "fixtures" / "office"
CORE_HEADERS = {"Authorization": f"Bearer {TOKEN}", "X-Conclave-Service": "agents"}


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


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
    return r.json()["artifact_id"]


def test_docx_comments_apply_tracked_changes_and_settle_e2e(client, stack):
    room = client.post(
        "/api/spaces", json={"name": "DOCX Review", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Upload a Word document
    doc_bytes = (FIXTURES / "tool-memo.docx").read_bytes()
    up = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("memo.docx", doc_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        headers=as_("ana"),
    )
    assert up.status_code == 201, up.text
    art_id = up.json()["artifact_id"]

    # List blocks via edge
    blocks = client.get(f"/api/spaces/{room}/artifacts/{art_id}/blocks", headers=as_("ana")).json()["blocks"]
    target = next(b for b in blocks if "4.2x" in b["text"])

    # Add anchored comment with long quote + reply + edit + delete
    c1 = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Update leverage to 4.8x @ben", "anchor": {"kind": "paragraph", "ref": target["ref"], "quote": target["text"]}},
        headers=as_("ana"),
    )
    assert c1.status_code == 201, c1.text
    cid1 = c1.json()["comment_id"]

    rep = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/comments",
        json={"body": "Confirmed from Q4 model.", "reply_to": cid1},
        headers=as_("ben"),
    )
    assert rep.status_code == 201, rep.text

    # Edit own comment; someone else gets 403
    assert (
        client.patch(
            f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
            json={"body": "nope"},
            headers=as_("ben"),
        ).status_code
        == 403
    )
    patched = client.patch(
        f"/api/spaces/{room}/artifacts/{art_id}/comments/{cid1}",
        json={"body": "Update leverage to 4.8x per Q4 model @ben"},
        headers=as_("ana"),
    )
    assert patched.status_code == 200 and patched.json()["edited_at"]

    # Outsider gets 404
    assert client.get(f"/api/spaces/{room}/artifacts/{art_id}/comments", headers=as_("chloe")).status_code == 404

    # Apply comment -> core enqueues background run -> agent returns exact edit -> edge worker writes tracked changes!
    rv = client.post(
        f"/api/spaces/{room}/artifacts/{art_id}/reviews",
        json={"comment_ids": [cid1], "instruction": "Apply cleanly", "role": "lead"},
        headers=as_("ana"),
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

    done = client.get(f"/api/spaces/{room}/reviews/{rid}", headers=as_("ben")).json()
    assert done["status"] == "done" and done["new_version"] == 2, done
    v2_id = done["new_artifact_id"]

    # Tracked changes are listed on v2
    tc = client.get(f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes", headers=as_("ben")).json()["changes"]
    assert len(tc) >= 1 and any("4.8x" in c["after"] for c in tc), tc

    # Accept all tracked changes -> creates v3 cleanly without remaining tracked changes
    settled = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "accept", "remove_comments": True},
        headers=as_("ben"),
    )
    assert settled.status_code == 201, settled.text
    v3_id = settled.json()["artifact"]["artifact_id"]
    assert settled.json()["artifact"]["version"] == 3
    assert client.get(f"/api/spaces/{room}/artifacts/{v3_id}/tracked-changes", headers=as_("ana")).json()["changes"] == []

    # Settling v2 again with only_if_latest=True fails with 409 newer_version!
    stale = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/tracked-changes/settle",
        json={"all": "reject", "only_if_latest": True},
        headers=as_("ana"),
    )
    assert stale.status_code == 409 and stale.json()["detail"]["error"] == "newer_version"

    # Downloaded v3 parses cleanly in python-docx and contains 4.8x
    raw_v3 = client.get(f"/api/artifacts/{v3_id}", headers=as_("ana")).content
    parsed = docx.Document(io.BytesIO(raw_v3))
    full_text = "\n".join(p.text for p in parsed.paragraphs)
    assert "4.8x" in full_text and dr.list_changes(raw_v3) == []


def test_xlsx_and_pptx_apply_comments_through_worker(client, stack):
    room = client.post(
        "/api/spaces", json={"name": "Office Review", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Excel workbook
    xlsx_bytes = (FIXTURES / "tool-model.xlsx").read_bytes()
    x_id = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("model.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=as_("ana"),
    ).json()["artifact_id"]
    x_blocks = client.get(f"/api/spaces/{room}/artifacts/{x_id}/blocks", headers=as_("ana")).json()["blocks"]
    num_cell = next(b for b in x_blocks if b["text"] == "25")
    sheet_name, cell_ref = num_cell["ref"].split("!")
    xc = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/comments",
        json={"body": "Change to 30", "anchor": {"kind": "cell", "sheet": sheet_name, "range": cell_ref, "quote": "25"}},
        headers=as_("ben"),
    ).json()["comment_id"]
    x_rid = client.post(
        f"/api/spaces/{room}/artifacts/{x_id}/reviews",
        json={"comment_ids": [xc]},
        headers=as_("ana"),
    ).json()["review_id"]
    from edge_api.review_worker import drain_reviews_once

    _answer_review(stack["session"], x_rid, [{"comment": 1, "edits": [{"ref": num_cell["ref"], "old": "25", "new": "30"}]}])
    asyncio.run(drain_reviews_once())
    x_done = client.get(f"/api/spaces/{room}/reviews/{x_rid}", headers=as_("ana")).json()
    assert x_done["status"] == "done"
    wb = openpyxl.load_workbook(io.BytesIO(client.get(f"/api/artifacts/{x_done['new_artifact_id']}", headers=as_("ana")).content))
    assert wb[sheet_name][cell_ref].value == 30

    # PowerPoint deck
    pptx_bytes = (FIXTURES / "tool-deck.pptx").read_bytes()
    p_id = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("deck.pptx", pptx_bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation")},
        headers=as_("ana"),
    ).json()["artifact_id"]
    p_blocks = client.get(f"/api/spaces/{room}/artifacts/{p_id}/blocks", headers=as_("ana")).json()["blocks"]
    p_first = p_blocks[0]
    pc = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/comments",
        json={"body": "Update heading", "anchor": {"kind": "slide", "slide": 1, "quote": p_first["text"][:40]}},
        headers=as_("ben"),
    ).json()["comment_id"]
    p_rid = client.post(
        f"/api/spaces/{room}/artifacts/{p_id}/reviews",
        json={"comment_ids": [pc]},
        headers=as_("ana"),
    ).json()["review_id"]
    _answer_review(
        stack["session"],
        p_rid,
        [{"comment": 1, "edits": [{"ref": p_first["ref"], "old": p_first["text"], "new": "Revised Q4 Deck"}]}],
    )
    asyncio.run(drain_reviews_once())
    p_done = client.get(f"/api/spaces/{room}/reviews/{p_rid}", headers=as_("ana")).json()
    assert p_done["status"] == "done" and p_done["new_version"] == 2


def test_direct_edits_compare_and_conflict_detection(client, stack):
    room = client.post(
        "/api/spaces", json={"name": "Direct Edit", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]

    # Inline markdown artifact
    md_id = _make_inline(stack["session"], room, "ana", "# Memo\n\nLeverage is 4.2x.\n", "markdown", "Memo")
    v2 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.5x.\n", "note": "Ben update"},
        headers=as_("ben"),
    )
    assert v2.status_code == 201 and v2.json()["version"] == 2
    v2_id = v2.json()["artifact_id"]

    # Ana saves against v1 -> 409 newer_version
    conflict = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_("ana"),
    )
    assert conflict.status_code == 409 and conflict.json()["detail"]["artifact_id"] == v2_id

    # Ana compares her unsaved draft against v2, then overwrites cleanly
    cmp = client.post(
        f"/api/spaces/{room}/artifacts/{v2_id}/compare",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n"},
        headers=as_("ana"),
    )
    assert cmp.status_code == 200 and cmp.json()["identical"] is False
    v3 = client.post(
        f"/api/spaces/{room}/artifacts/{md_id}/edits",
        json={"content": "# Memo\n\nLeverage is 4.8x.\n", "overwrite": True},
        headers=as_("ana"),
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
        headers=as_("ana"),
    )
    assert bad_chart.status_code == 400
    good_chart = client.post(
        f"/api/spaces/{room}/artifacts/{ch_id}/edits",
        json={"content": json.dumps({**chart_spec, "title": "Updated Leverage"})},
        headers=as_("ana"),
    )
    assert good_chart.status_code == 201 and good_chart.json()["version"] == 2

    # Stored uploaded markdown file direct edit
    up_md = client.post(
        f"/api/spaces/{room}/files",
        files={"file": ("notes.md", b"# Notes\n\nInitial line.\n", "text/markdown")},
        headers=as_("ana"),
    ).json()["artifact_id"]
    ed_md = client.post(
        f"/api/spaces/{room}/artifacts/{up_md}/edits",
        json={"content": "# Notes\n\nEdited line.\n", "note": "Direct edit"},
        headers=as_("ben"),
    )
    assert ed_md.status_code == 201 and ed_md.json()["version"] == 2
    assert b"Edited line." in client.get(f"/api/artifacts/{ed_md.json()['artifact_id']}", headers=as_("ana")).content


def test_send_people_vs_agent_and_thread_deep_link(client, stack):
    room = client.post(
        "/api/spaces", json={"name": "Team Chat", "members": ["ben"]}, headers=as_("ana")
    ).json()["space_id"]
    runs_before = len(stack["agents_seen"]["runs"])

    # Message to people NEVER starts an agent run
    res_people = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "Ben, did you check the Q4 debt schedule?", "to": "people"},
        headers=as_("ana"),
    )
    assert res_people.status_code == 201 and res_people.json()["to"] == "people"
    assert len(stack["agents_seen"]["runs"]) == runs_before
    root_id = res_people.json()["message"]["message_id"]

    # Mentioning @analyst while in people mode starts @analyst in the thread
    res_mention = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "@analyst run the leverage sensitivity", "to": "people", "thread_root_id": root_id},
        headers=as_("ben"),
    )
    assert res_mention.status_code == 201 and res_mention.json()["to"] == "agent" and res_mention.json()["role"] == "analyst"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    assert stack["agents_seen"]["runs"][-1]["thread_root_id"] == root_id

    # Reply to people in thread -> no new run, single-message lookup returns thread_root_id for deep linking
    rep = client.post(
        f"/api/spaces/{room}/send",
        json={"text": "Looks good to me.", "to": "people", "thread_root_id": root_id},
        headers=as_("ana"),
    )
    assert rep.status_code == 201 and rep.json()["to"] == "people"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 1
    reply_id = rep.json()["message"]["message_id"]
    fetched = client.get(f"/api/spaces/{room}/messages/{reply_id}", headers=as_("ben"))
    assert fetched.status_code == 200 and fetched.json()["thread_root_id"] == root_id

    # Personal space always routes to agent even if to="people" is sent
    personal_res = client.post(
        "/api/spaces/personal_ana/send",
        json={"text": "Draft a quick summary", "to": "people"},
        headers=as_("ana"),
    )
    assert personal_res.status_code == 201 and personal_res.json()["to"] == "agent"
    assert len(stack["agents_seen"]["runs"]) == runs_before + 2

    # Late joiner cannot read the earlier thread or deep-linked reply
    client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_("ana")).raise_for_status()
    assert client.get(f"/api/spaces/{room}/messages/{reply_id}", headers=as_("chloe")).status_code == 404
    assert client.get(f"/api/spaces/{room}/messages", params={"thread_root_id": root_id}, headers=as_("chloe")).status_code == 404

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

