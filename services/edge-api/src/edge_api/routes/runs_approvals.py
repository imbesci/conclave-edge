"""Agent run launch, status/details, steer/cancel, and tool approval decision endpoints."""

from __future__ import annotations

from typing import Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import current_user
from ..clients import Upstream
from ..deps import DecisionIn, RunIn, _launch_room_run, _require_active_user, _space_for, _task_for, svc

router = APIRouter()


@router.get("/api/models")
async def list_models(user: str = Depends(current_user)) -> dict:
    """Return active provider's curated models and supported thinking levels for all signed-in users."""
    await _require_active_user(user)
    try:
        return await svc.agents_call("GET", "/v1/models")
    except Upstream:
        return {
            "provider": "scripted",
            "default_model": "planner",
            "specialist_model": "planner",
            "allow_custom": False,
            "models": [
                {
                    "id": "planner",
                    "name": "Offline Demo Planner",
                    "group": "Demo",
                    "reasoning": False,
                    "thinking_levels": ["off"],
                }
            ],
        }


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
    )


@router.get("/api/spaces/{space_id}/tasks")
async def space_tasks(space_id: str, user: str = Depends(current_user)) -> list[dict]:
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/tasks", params={"viewer": user})


async def _progress_for(task_id: str, user: str, state: dict | None) -> dict | None:
    """The agents' account of a run. Its steps and notes quote what the run read, so they go only to people who may read
    all of that, as core decides for the run's sources."""
    if not isinstance(state, dict):
        return None
    try:
        # Asked after the steps were fetched: whatever a step shows was recorded as read before it.
        read = await svc.core("GET", f"/v1/tasks/{task_id}/label-set")
        check = await svc.policy_call(
            "POST", "/v1/flow-check", json={"label_ids": read["label_ids"], "readers": [user]}
        )
        if check["allowed"] is True:
            return state
    except (Upstream, httpx.HTTPError, KeyError, TypeError):
        pass
    counts = {k: state[k] for k in ("phase", "activations", "pendingApprovals") if k in state}
    return {**counts, "steps": [], "steers": []}


@router.get("/api/runs/{task_id}")
async def run_state(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    # Skip slow Temporal workflow queries when core already knows the task reached a terminal status.
    terminal = task["status"] in ("done", "failed", "cancelled")
    try:
        state = await svc.agents_call(
            "GET",
            f"/v1/runs/{task_id}",
            params={"workflow": "0"} if terminal else None,
        )
    except Upstream:
        state = None
    return {
        "task_id": task_id,
        "status": task["status"],
        "requested_by": task["requested_by"],
        "role": task["agent_role"],
        "usage": task.get("usage") or {},
        "workflow": await _progress_for(task_id, user, state),
    }


@router.get("/api/runs/{task_id}/details")
async def run_details(task_id: str, user: str = Depends(current_user)) -> dict:
    await _task_for(task_id, user)
    details = await svc.core("GET", f"/v1/tasks/{task_id}/details", params={"viewer": user})
    try:
        wf = await svc.agents_call("GET", f"/v1/runs/{task_id}")
    except Upstream:
        wf = None
    return {**details, "workflow": await _progress_for(task_id, user, wf)}


class SteerIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    mode: Literal["steer", "follow_up"] | None = None


@router.post("/api/runs/{task_id}/steer", status_code=202)
async def steer_run(task_id: str, body: SteerIn, user: str = Depends(current_user)) -> dict:
    """Any member of the room can steer or queue a follow-up on a running task in that room."""
    await _task_for(task_id, user)
    payload: dict[str, str] = {"author": user, "text": body.text}
    if body.mode is not None:
        payload["mode"] = body.mode
    return await svc.agents_call(
        "POST",
        f"/v1/runs/{task_id}/steer",
        json=payload,
    )


@router.post("/api/runs/{task_id}/cancel", status_code=202)
async def cancel_run(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    if task["requested_by"] != user:
        if task["requested_by"].startswith("svc:"):
            p = await svc.core("GET", f"/v1/principals/{quote(user, safe='')}")
            if not p.get("active", True):
                raise HTTPException(403, "account is inactive")
            space = await svc.core("GET", f"/v1/spaces/{task['space_id']}")
            roles = p.get("roles", [])
            is_plat = any(r["role"] == "platform_admin" for r in roles)
            div_id = space.get("division_id")
            is_div = bool(
                div_id
                and any(
                    r["role"] == "division_admin" and r["scope_id"] in ("*", div_id) for r in roles
                )
            )
            if not (is_plat or is_div):
                raise HTTPException(
                    403, "division_admin or platform_admin role required to cancel a scheduled run"
                )
        else:
            raise HTTPException(403, "only the person who asked can stop this")
    return await svc.agents_call("POST", f"/v1/runs/{task_id}/cancel")


@router.get("/api/approvals")
async def my_approvals(status: str = "pending", user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/approvals", params={"principal_id": user, "status": status})


@router.get("/api/approvals/{approval_id}")
async def get_approval(approval_id: str, user: str = Depends(current_user)) -> dict:
    """Full approval payload (including full email draft body) — readable ONLY by the approver or Compliance (C1)."""
    return await svc.core("GET", f"/v1/approvals/{approval_id}", params={"viewer": user})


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
            pass  # nothing waiting yet; the agent reads the decision when it next asks
    return decided
