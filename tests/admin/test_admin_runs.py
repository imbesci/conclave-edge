"""Running agents, as the web app shows them to whoever may manage runs."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from edge_api.routes.admin_runs import _state

from tests.helpers import as_user as u
from tests.helpers import create_room


@pytest.fixture
def run(client):
    room = create_room(client, "ana", "Project Falcon", ["ana", "ben"])
    r = client.post(
        f"/api/spaces/{room}/runs", json={"prompt": "Price Falcon", "can_ask": True}, headers=u("ana")
    )
    assert r.status_code == 201, r.text
    yield r.json()["task_id"]
    client.post(f"/api/runs/{r.json()['task_id']}/cancel", headers=u("ana"))


def _seen(client, task_id, who="frank"):
    r = client.get("/api/admin/runs", headers=u(who))
    assert r.status_code == 200, r.text
    return next((x for x in r.json()["runs"] if x["task_id"] == task_id), None)


def _ago(seconds):
    return (datetime.now(UTC) - timedelta(seconds=seconds)).isoformat()


def test_only_who_may_manage_runs(client, run):
    assert client.get("/api/admin/runs", headers=u("ana")).status_code == 403
    assert client.post(f"/api/admin/runs/{run}/stop", json={}, headers=u("ben")).status_code == 403


def test_it_shows_who_and_how_it_goes_but_not_what_about(stack, client, run):
    stack["agents_seen"]["activity"][run] = {
        "held": True,
        "steps": 4,
        "lastStepAt": _ago(20),
        "tool": "sandbox.python",
        "toolStatus": "running",
    }
    r = _seen(client, run)
    assert (r["requested_by_name"], r["state"], r["steps"], r["tool"]) == (
        "Ana Reyes",
        "working",
        4,
        "sandbox.python",
    )
    assert "Falcon" not in str(r)


@pytest.mark.parametrize(
    ("held", "quiet", "state"),
    [(True, 700, "quiet"), (False, 700, "lost"), (False, 100, "working"), (True, 400, "working")],
)
def test_a_run_that_hangs_stands_out(stack, client, run, held, quiet, state):
    stack["agents_seen"]["activity"][run] = {
        "held": held,
        "steps": 1,
        "lastStepAt": _ago(quiet),
        "tool": "docs.read",
    }
    r = _seen(client, run)
    assert r["state"] == state and abs(r["quiet_seconds"] - quiet) < 30


def test_a_run_nobody_took_up_says_so():
    waiting = {"waits_for_approval": False, "waits_for_answer": False, "created_at": _ago(400)}
    assert _state(waiting, {"held": False, "steps": 0}, datetime.now(UTC))[0] == "not_started"
    assert (
        _state({**waiting, "created_at": _ago(100)}, {"held": False, "steps": 0}, datetime.now(UTC))[0]
        == "working"
    )


def test_a_run_that_waits_for_a_person_is_not_taken_for_one_that_hangs(stack, client, run):
    stack["agents_seen"]["activity"][run] = {"held": False, "steps": 1, "lastStepAt": _ago(9000)}
    question = {"kind": "yes_no", "question": "Send it?", "why": "w"}
    stack["core"].post(
        f"{stack['session']}/v1/tasks/{run}/questions",
        json={"call_id": "1", "workflow_id": "w", "question": question},
        headers={**stack["core"].headers, "X-Conclave-Service": "agents"},
    ).raise_for_status()
    assert _seen(client, run)["state"] == "waiting_answer"


def test_stopping_ends_it_in_core_and_makes_sure_of_the_agent(stack, client, run):
    r = client.post(f"/api/admin/runs/{run}/stop", json={"reason": "It hangs"}, headers=u("frank"))
    assert (r.status_code, r.json()["agent_told"]) == (200, True)
    assert run in stack["agents_seen"]["cancelled"]
    assert _seen(client, run) is None
    assert client.post(f"/api/admin/runs/{run}/stop", json={}, headers=u("frank")).status_code == 409


def test_with_the_agents_service_away_runs_are_still_listed_and_stopped(stack, client, run):
    stack["agents_seen"]["deaf"] = True
    try:
        assert _seen(client, run)["state"] == "unknown"
        r = client.post(f"/api/admin/runs/{run}/stop", json={}, headers=u("frank"))
        assert (r.status_code, r.json()["agent_told"]) == (200, False)
        assert _seen(client, run) is None
    finally:
        stack["agents_seen"]["deaf"] = False
