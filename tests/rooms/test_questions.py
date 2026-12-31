"""Questions an agent asks, from the web app's side: who sees and answers them, live, and in the room's record."""

from __future__ import annotations

import io
import json
import zipfile

import pytest

from tests.helpers import as_user as u
from tests.helpers import create_room

RAW = {
    "kind": "pick_one",
    "question": "Which currency should the memo use?",
    "why": "The two filings differ.",
    "options": [{"label": "USD", "description": "As in the loan"}, {"label": "EUR"}],
    "recommended": ["USD"],
    "recommended_reason": "The loan is in USD.",
}


@pytest.fixture
def room(client):
    return create_room(client, "ana", "Questions", ["ana", "ben"])


def _agents(stack):
    return {**stack["core"].headers, "X-Conclave-Service": "agents"}


def _start(client, room, who="ana"):
    r = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Write the memo", "can_ask": True}, headers=u(who)
    )
    assert r.status_code == 201, r.text
    return r.json()["task_id"]


def _ask(stack, task_id, raw=RAW, call="1:a"):
    r = stack["core"].post(
        f"{stack['session']}/v1/tasks/{task_id}/questions",
        json={"call_id": call, "workflow_id": f"conclave-task-{task_id}", "question": raw},
        headers=_agents(stack),
    )
    assert r.status_code == 200, r.text
    return r.json()["question_id"]


def _card(client, room, question_id, who="ana"):
    messages = client.get(f"/api/spaces/{room}/messages", headers=u(who)).json()
    return next(
        (m for m in messages if m["kind"] == "question" and m["body"]["question_id"] == question_id), None
    )


def _answer(client, question_id, answer, who="ana"):
    return client.post(f"/api/questions/{question_id}/answer", json={"answer": answer}, headers=u(who))


def test_runs_from_the_web_app_may_ask(stack, client, room):
    task_id = _start(client, room)
    assert stack["agents_seen"]["runs"][-1]["can_ask"] is True
    task = stack["core"].get(f"{stack['session']}/v1/tasks/{task_id}").json()
    assert task["can_ask"] is True


def test_only_a_page_that_shows_questions_starts_runs_that_ask(stack, client, room):
    """One left open since before the update doesn't say so, and would show an empty message for a question."""
    sent = {"text": "Write the memo", "to": "agent"}
    for path, body in (("runs", {"prompt": "Write the memo"}), ("send", sent)):
        for more, asks in (({}, False), ({"can_ask": True}, True)):
            r = client.post(f"/api/spaces/{room}/{path}", json={**body, **more}, headers=u("ana"))
            assert r.status_code == 201, r.text
            task_id = r.json().get("task_id") or r.json()["run"]["task_id"]
            assert bool(stack["agents_seen"]["runs"][-1].get("can_ask")) is asks
            assert stack["core"].get(f"{stack['session']}/v1/tasks/{task_id}").json()["can_ask"] is asks
            stack["core"].post(
                f"{stack['session']}/v1/tasks/{task_id}/status",
                json={"status": "cancelled"},
                headers=_agents(stack),
            )


def test_anyone_in_the_room_can_answer_and_the_first_answer_counts(stack, client, room):
    task_id = _start(client, room)
    qid = _ask(stack, task_id)
    assert _card(client, room, qid, "ben")["body"]["spec"]["options"][0] == {
        "id": "o1",
        "label": "USD",
        "description": "As in the loan",
    }
    inbox = client.get("/api/inbox", headers=u("ana")).json()["questions"]
    assert qid in [q["question_id"] for q in inbox]
    assert qid not in [
        q["question_id"] for q in client.get("/api/inbox", headers=u("ben")).json()["questions"]
    ]
    shown = {s["space_id"]: s["activity_state"] for s in client.get("/api/spaces", headers=u("ben")).json()}
    assert shown[room] == "needs_input"

    assert _answer(client, qid, {"option": "o2"}, "frank").status_code == 404
    bad = _answer(client, qid, {"option": "o9"}, "ben")
    assert bad.status_code == 422 and bad.json()["detail"]["reason"]
    assert stack["agents_seen"]["answered"].count(qid) == 0

    won = _answer(client, qid, {"option": "o2"}, "ben")
    assert won.status_code == 200, won.text
    assert (won.json()["answer_text"], won.json()["answered_by_name"]) == ("EUR", "Ben Okafor")
    assert stack["agents_seen"]["answered"].count(qid) == 1
    late = _answer(client, qid, {"option": "o1"})
    assert late.status_code == 409
    assert (
        "Ben Okafor" in late.json()["detail"]["reason"]
        and late.json()["detail"]["card"]["answer_text"] == "EUR"
    )
    assert qid not in [
        q["question_id"] for q in client.get("/api/inbox", headers=u("ana")).json()["questions"]
    ]
    [listed] = client.get(f"/api/runs/{task_id}/details", headers=u("ben")).json()["questions"]
    assert listed["answer_text"] == "EUR"


def test_an_answer_holds_while_the_agents_service_is_away(stack, client, room):
    qid = _ask(stack, _start(client, room))
    stack["agents_seen"]["deaf"] = True
    try:
        assert _answer(client, qid, {"you_decide": True}).status_code == 200
    finally:
        stack["agents_seen"]["deaf"] = False
    due = stack["core"].post(f"{stack['session']}/v1/question-wakes/claim", headers=_agents(stack)).json()
    assert qid in [w["question_id"] for w in due], "core still has it on the list of runs to wake"


def test_an_answer_of_absurd_size_is_refused_before_core(client):
    assert _answer(client, "qst_none", {"text": "x" * 300_000}).status_code == 422


def _until(ws, wanted, tries=60):
    for _ in range(tries):
        frame = ws.receive_json()
        if found := wanted(frame):
            return found
    raise AssertionError("never heard of it")


def test_open_pages_hear_of_a_question_and_of_its_answer(stack, client, room):
    task_id = _start(client, room)
    with client.websocket_connect(f"/api/spaces/{room}/live", headers=u("ben")) as ws:
        ws.receive_json()

        def card(status):
            return lambda f: next(
                (
                    m
                    for m in f.get("messages") or []
                    if m["kind"] == "question" and m["body"]["status"] == status
                ),
                None,
            )

        qid = _ask(stack, task_id)
        assert _until(ws, card("pending"))["body"]["question_id"] == qid
        assert _answer(client, qid, {"option": "o1"}).status_code == 200
        assert _until(ws, card("answered"))["body"]["answered_by_name"] == "Ana Reyes"


def test_open_pages_hear_that_an_approval_no_longer_waits(stack, client, room):
    """One that isn't about the room shows everybody else only whom it waits for, so a change of that has to reach them."""
    core, agents, session = stack["core"], _agents(stack), stack["session"]
    role = {"role": "starter", "version": 1, "tools": ["conclave.start_session"]}
    core.post(f"{session}/v1/agent-definitions", json=role).raise_for_status()
    r = core.post(
        f"{session}/v1/tasks", json={"space_id": room, "requested_by": "ana", "agent_role": "starter"}
    )
    assert r.status_code < 300, r.text
    task_id = r.json()["task_id"]
    with client.websocket_connect(f"/api/spaces/{room}/live", headers=u("ben")) as ws:
        ws.receive_json()

        def card(waiting_for):
            return lambda f: next(
                (
                    m
                    for m in f.get("messages") or []
                    if m["kind"] == "approval" and m["body"]["waiting_for"] == waiting_for
                ),
                None,
            )

        gate = core.post(
            f"{session}/v1/tasks/check-tool-approval",
            headers=agents,
            json={
                "task_id": task_id,
                "tool": "conclave.start_session",
                "args": {"title": "T", "brief": "B"},
                "call_id": "c1",
            },
        ).json()
        assert gate["status"] == "approval_required", gate
        assert _until(ws, card("Ana Reyes"))["body"] == {
            "approval_id": gate["approval_id"],
            "scoped": True,
            "waiting_for": "Ana Reyes",
        }
        r = client.post(f"/api/approvals/{gate['approval_id']}", json={"allow": True}, headers=u("ana"))
        assert r.status_code == 200, r.text
        assert _until(ws, card(None))


def test_a_question_in_a_thread_tells_the_page_without_saying_what_it_asks(stack, client, room):
    root = client.post(f"/api/spaces/{room}/messages", json={"text": "Topic"}, headers=u("ana")).json()[
        "message_id"
    ]
    r = client.post(
        f"/api/spaces/{room}/runs",
        json={"prompt": "Go", "thread_root_id": root, "can_ask": True},
        headers=u("ana"),
    )
    qid = _ask(stack, r.json()["task_id"])
    with client.websocket_connect(f"/api/spaces/{room}/live", headers=u("ben")) as ws:
        ws.receive_json()
        assert _answer(client, qid, {"other": "GBP"}).status_code == 200
        event = _until(
            ws,
            lambda f: (
                f.get("space_event") if (f.get("space_event") or {}).get("kind") == "question" else None
            ),
        )
        assert set(event) == {"kind", "epoch"}


def test_the_record_holds_the_question_the_answer_who_and_when(stack, client, room):
    task_id = _start(client, room)
    _answer(client, _ask(stack, task_id), {"other": "GBP <b>only</b>"}, "ben").raise_for_status()
    compare = {
        "kind": "compare",
        "question": "Which lender?",
        "why": "Two offers.",
        "points": ["Rate"],
        "options": [{"label": "North", "values": ["5%"]}, {"label": "South", "values": ["6%"]}],
        "recommended": ["North"],
    }
    _ask(stack, task_id, compare, "2:b")
    zf = zipfile.ZipFile(io.BytesIO(client.get(f"/api/spaces/{room}/record.zip", headers=u("ana")).content))
    page = zf.read("Conversation.html").decode()
    assert "Which currency should the memo use?" in page and "Why: The two filings differ." in page
    assert "Answered by Ben Okafor on" in page and "GBP &lt;b&gt;only&lt;/b&gt;" in page
    assert "Conclave<small>Question</small>" in page and "agent:lead" not in page
    assert "    Rate: 5%" in page and "Not answered yet." in page
    [answered, _] = [
        m["body"] for m in json.loads(zf.read("Record.json"))["messages"] if m["kind"] == "question"
    ]
    assert answered["answered_by"] == "ben" and answered["settled_at"]


def test_the_record_words_every_ending():
    from edge_api.office.room_record import _question_words

    spec = {
        "kind": "questionnaire",
        "question": "Basics",
        "why": "",
        "questions": [
            {"kind": "yes_no", "question": "Audited?", "yes_label": "Audited", "no_label": "Unaudited"},
            {
                "kind": "assumptions",
                "question": "Right?",
                "assumptions": [{"text": "Tax", "value": "21%", "source": "p. 3"}],
            },
        ],
    }
    words = _question_words({"status": "expired", "spec": spec, "answer_text": "Audited"})
    assert "1. Audited?" in words and "- Unaudited" in words and "- Tax: 21% (p. 3)" in words
    assert "Nobody answered in time. The agent went on with:\nAudited" in words
    assert _question_words({"status": "expired", "spec": spec, "answer_text": ""}).endswith(
        "Nobody answered in time."
    )
    assert "in a message on" in _question_words(
        {
            "status": "answered",
            "via": "message",
            "answered_by_name": "Ana",
            "answer_text": "EUR",
            "settled_at": "2026-01-01T00:00:00+00:00",
            "spec": spec,
        }
    )
    assert "turned off" in _question_words({"status": "withdrawn", "spec": spec})
