"""Edge co-review routes: comments, apply worker (Word/Excel/PPTX/Markdown), tracked changes, direct edits, threads & routing."""

from __future__ import annotations

from pathlib import Path

import httpx

from tests.conftest import TOKEN

FIXTURES = Path(__file__).parents[2] / "fixtures" / "office"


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
    httpx.post(
        f"{session_url}/v1/tasks/{t}/status", headers=CORE_HEADERS, json={"status": "done"}
    ).raise_for_status()
    return r.json()["artifact_id"]
