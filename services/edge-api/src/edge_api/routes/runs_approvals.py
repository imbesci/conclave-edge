"""Agent run launch, status/details, steer/cancel, and the endpoints for tool approvals and answers to a run's questions."""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from ..auth import current_user
from ..clients import Upstream
from ..deps import (
    DecisionIn,
    RunIn,
    _launch_room_run,
    _require_active_user,
    _task_for,
    holds,
    svc,
)
from ..proxy import ProxySpec, register_proxy_routes

router = APIRouter()


class SteerIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    mode: Literal["steer", "follow_up"] | None = None


class AnswerIn(BaseModel):
    """Core knows what fits which question; this only keeps the size within reason."""

    answer: dict[str, Any]

    @field_validator("answer")
    @classmethod
    def _not_huge(cls, answer: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(answer)) > 200_000:
            raise ValueError("this answer is too long")
        return answer


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/spaces/{space_id}/tasks", guard="space", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "GET",
            "/api/approvals",
            user_key="principal_id",
            query={"status": (str, "pending")},
            response_model=list[dict],
        ),
        ProxySpec("GET", "/api/approvals/{approval_id}", user_key="viewer"),
    ],
)


@router.get("/api/models")
async def list_models(user: str = Depends(current_user)) -> dict:
    """Return the active provider's enabled models and supported thinking levels for all signed-in users."""
    await _require_active_user(user)
    try:
        return await svc.agents_call("GET", "/v1/models")
    except Upstream as exc:
        # An open page keeps the list it has. Any made-up one would offer models that aren't enabled.
        raise HTTPException(503, "Couldn't read which models are enabled. Try again in a moment.") from exc


@router.get("/api/agent-modes")
async def list_agent_modes(user: str = Depends(current_user)) -> list[dict]:
    """The modes a person can ask the agent to work in, with the instructions built in for each."""
    await _require_active_user(user)
    try:
        return await svc.agents_call("GET", "/v1/modes")
    except Upstream:
        return []


@router.post("/api/spaces/{space_id}/runs", status_code=201)
async def start_run(space_id: str, body: RunIn, user: str = Depends(current_user)) -> dict:
    return await _launch_room_run(
        space_id,
        user,
        prompt=body.prompt,
        display_prompt=body.prompt,
        role=body.role,
        thread_root_id=body.thread_root_id,
        artifact_ids=body.artifact_ids,
        model_id=body.model_id,
        thinking_level=body.thinking_level,
        check_answer=body.check_answer,
        can_ask=body.can_ask,
    )


_TERMINAL_STATUSES = frozenset({"done", "completed", "failed", "cancelled", "canceled"})


async def _fetch_run_workflow(task_id: str, *, terminal: bool = False) -> dict | None:
    try:
        return await svc.agents_call(
            "GET", f"/v1/runs/{task_id}", params={"workflow": "0"} if terminal else None
        )
    except Upstream:
        return None


async def _progress_for(task_id: str, user: str, state: dict | None) -> dict | None:
    """The agents' account of a run, visible only to people who may read all of its recorded sources.

    IFC invariant: ``label-set`` MUST always be fetched strictly AFTER ``state`` returns so every source
    reflected in ``state`` is covered by the policy flow-check.
    """
    if not isinstance(state, dict):
        return None
    try:
        read = await svc.core("GET", f"/v1/tasks/{task_id}/label-set")
        label_ids = read["label_ids"]
        if not label_ids:
            return state
        check = await svc.policy_call(
            "POST", "/v1/flow-check", json={"label_ids": label_ids, "readers": [user]}
        )
        if check["allowed"] is True:
            return state
    except (Upstream, httpx.HTTPError, KeyError, TypeError):
        pass
    counts = {k: state[k] for k in ("phase", "activations", "pendingApprovals", "pendingQuestions") if k in state}
    return {**counts, "steps": [], "steers": []}


@router.get("/api/runs/{task_id}")
async def run_state(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    terminal = task["status"] in _TERMINAL_STATUSES
    state = await _fetch_run_workflow(task_id, terminal=terminal)
    return {
        "task_id": task_id,
        "status": task["status"],
        "requested_by": task["requested_by"],
        "role": task["agent_role"],
        "usage": task.get("usage") or {},
        "created_at": task.get("created_at"),
        "ended_at": task.get("ended_at"),
        "workflow": await _progress_for(task_id, user, state),
        # Last, so that it is the time at which the answer leaves: pages set their clocks by it.
        "server_time": datetime.now(UTC).isoformat(),
    }


@router.get("/api/runs/{task_id}/details")
async def run_details(task_id: str, user: str = Depends(current_user)) -> dict:
    await _task_for(task_id, user)
    # Parallelize only `details` with `state`; fetch `label-set` strictly AFTER `state` returns inside `_progress_for`.
    details, wf = await asyncio.gather(
        svc.core("GET", f"/v1/tasks/{task_id}/details", params={"viewer": user}),
        _fetch_run_workflow(task_id, terminal=False),
    )
    return {**details, "workflow": await _progress_for(task_id, user, wf)}


@router.post("/api/runs/{task_id}/steer", status_code=202)
async def steer_run(task_id: str, body: SteerIn, user: str = Depends(current_user)) -> dict:
    """Any member of the room can steer or queue a follow-up on a running task in that room."""
    await _task_for(task_id, user)
    payload: dict[str, str] = {"author": user, "text": body.text}
    if body.mode is not None:
        payload["mode"] = body.mode
    return await svc.agents_call("POST", f"/v1/runs/{task_id}/steer", json=payload)


@router.post("/api/runs/{task_id}/cancel", status_code=202)
async def cancel_run(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    if task["requested_by"] != user:
        if task["requested_by"].startswith("svc:"):
            p = await svc.core("GET", f"/v1/principals/{quote(user, safe='')}")
            if not p.get("active", True):
                raise HTTPException(403, "account is inactive")
            space = await svc.core("GET", f"/v1/spaces/{task['space_id']}")
            if not holds(p, "automations.manage", division_id=space.get("division_id")):
                raise HTTPException(403, "you need the 'manage automations' permission to stop a scheduled run")
        else:
            raise HTTPException(403, "only the person who asked can stop this")
    return await svc.agents_call("POST", f"/v1/runs/{task_id}/cancel")


@router.post("/api/approvals/{approval_id}")
async def decide(approval_id: str, body: DecisionIn, user: str = Depends(current_user)) -> dict:
    """Core records the decision (enforcing stage role & separation of duties); wake agent only once final stage settles."""
    payload: dict = {"principal_id": user, "allow": body.allow}
    if body.reason is not None:
        payload["reason"] = body.reason
    decided = await svc.core("POST", f"/v1/approvals/{approval_id}/decide", json=payload)
    if decided.get("status") != "pending":
        try:
            await svc.agents_call("POST", f"/v1/approvals/{approval_id}/decided")
        except Upstream:
            pass
    return decided


@router.post("/api/questions/{question_id}/answer")
async def answer_question(question_id: str, body: AnswerIn, user: str = Depends(current_user)) -> dict:
    """Core checks who may answer and what, and lets the first answer count. Telling the agent only saves it a wait:
    should that fail, the agents service hears of the answer from core."""
    await _require_active_user(user)
    path = f"/v1/questions/{quote(question_id, safe='')}/answer"
    card = await svc.core("POST", path, json={"principal_id": user, "answer": body.answer})
    try:
        await svc.agents_call("POST", f"/v1/questions/{quote(question_id, safe='')}/answered")
    except (Upstream, httpx.HTTPError):
        pass
    return card
