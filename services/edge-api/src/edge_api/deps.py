"""Shared edge service clients, authorization guards, ID patterns, and room run launcher."""

from __future__ import annotations

import asyncio
import logging
import re
from typing import Annotated, Literal
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field

from .clients import Services, Upstream

log = logging.getLogger("conclave.edge.deps")

svc = Services()

ArtifactId = Annotated[str, Field(pattern=r"^art_[a-z0-9]+$")]
ThinkingLevel = Literal["off", "minimal", "low", "medium", "high", "xhigh", "max"]


class RunIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=16_500)
    role: str = "lead"
    thread_root_id: str | None = None
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=10)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    check_answer: bool = False


class DecisionIn(BaseModel):
    allow: bool
    reason: str | None = Field(default=None, max_length=1000)


_MEM_ID_RE = re.compile(r"^mem_[a-z0-9]+$")
_SKILL_ID_RE = re.compile(r"^skl_[a-z0-9_]+$")
_ART_ID_RE = re.compile(r"^art_[a-z0-9]+$")
_CMT_ID_RE = re.compile(r"^cmt_[a-z0-9]+$")
_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{2,80}$")


async def _space_for(space_id: str, me: str) -> dict:
    try:
        space = await svc.core("GET", f"/v1/spaces/{quote(space_id, safe='')}", params={"viewer": me})
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(404, "no such space") from exc
        if exc.status == 403:
            raise HTTPException(403, exc.detail) from exc
        raise
    if me not in space["members"]:
        raise HTTPException(404, "no such space")
    return space


async def _require_active_user(user: str) -> dict:
    try:
        p = await svc.core("GET", f"/v1/principals/{quote(user, safe='')}")
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(403, "unknown principal") from exc
        raise
    if not p.get("active", True):
        raise HTTPException(403, "account is inactive")
    return p


async def _task_for(task_id: str, user: str) -> dict:
    """Fetch a task only if the user is a member AND (for private rooms) joined at or before its epoch (M1)."""
    try:
        task = await svc.core("GET", f"/v1/tasks/{task_id}", params={"viewer": user})
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(404, "no such task") from exc
        if exc.status == 403:
            raise HTTPException(403, exc.detail) from exc
        raise
    await _space_for(task["space_id"], user)
    return task


async def post_run_card(space_id: str, run: dict, message: dict) -> None:
    """Post the room's card for a run that has just started. If that fails, stop the run: nobody could follow or stop it
    without its card, and the person will ask again."""
    try:
        await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=message)
    except Exception:
        for wait in (0, 1, 3):
            await asyncio.sleep(wait)
            try:
                await svc.agents_call("POST", f"/v1/runs/{run['task_id']}/cancel")
                break
            except (Upstream, httpx.HTTPError, OSError) as exc:
                log.warning("run %s has no card in its room and could not be stopped yet: %s", run["task_id"], exc)
        raise


async def _launch_room_run(
    space_id: str,
    user: str,
    *,
    prompt: str,
    display_prompt: str,
    role: str = "lead",
    thread_root_id: str | None = None,
    artifact_ids: list[str] | None = None,
    model_id: str | None = None,
    thinking_level: ThinkingLevel | None = None,
    check_answer: bool = False,
    extra_msg_body: dict | None = None,
) -> dict:
    """Shared launcher for ad-hoc runs and slash-command skill runs (validates thread + attachments once)."""
    await _space_for(space_id, user)
    if thread_root_id:
        try:
            root_msg = await svc.core(
                "GET",
                f"/v1/spaces/{space_id}/messages/{quote(thread_root_id, safe='')}",
                params={"viewer": user},
            )
        except Upstream as exc:
            if exc.status in (403, 404):
                raise HTTPException(404, "unknown thread") from exc
            raise
        if root_msg.get("thread_root_id") is not None:
            raise HTTPException(404, "unknown thread")
    attached: list[dict] = []
    for aid in artifact_ids or []:
        try:
            art = await svc.core("GET", f"/v1/artifacts/{aid}", params={"viewer": user})
        except Upstream as exc:
            raise HTTPException(404, "unknown attached file") from exc
        if art["space_id"] != space_id:
            raise HTTPException(404, "unknown attached file")
        attached.append(
            {
                "artifact_id": art["artifact_id"],
                "name": art["name"],
                "kind": art["kind"],
                "size_bytes": art.get("size_bytes"),
                "page_count": art.get("page_count"),
            }
        )
    effective_prompt = prompt
    if attached:
        desc = ", ".join(
            f"{a['name']} (artifact_id={a['artifact_id']}, kind={a['kind']}"
            + (f", pages={a['page_count']}" if a.get("page_count") else "")
            + ")"
            for a in attached
        )
        effective_prompt = f"{prompt}\n\n[Attached room files: {desc}]"
    clean_model = (model_id or "").strip() or None
    run_payload: dict = {"space_id": space_id, "requested_by": user, "prompt": effective_prompt, "role": role}
    if thread_root_id:
        run_payload["thread_root_id"] = thread_root_id
    if attached:
        run_payload["source_artifact_ids"] = [a["artifact_id"] for a in attached]
    if clean_model:
        run_payload["model_id"] = clean_model
    if thinking_level:
        run_payload["thinking_level"] = thinking_level
    if check_answer:
        run_payload["check_answer"] = True
    run = await svc.agents_call("POST", "/v1/runs", json=run_payload)
    msg_body: dict = {"prompt": display_prompt[:16_500], "role": role}
    if clean_model:
        msg_body["model_id"] = clean_model
    if thinking_level:
        msg_body["thinking_level"] = thinking_level
    if extra_msg_body:
        msg_body.update(extra_msg_body)
    msg_payload: dict = {
        "author": user,
        "kind": "task",
        "body": msg_body,
        "task_id": run["task_id"],
    }
    if attached:
        msg_payload["artifact_ids"] = [a["artifact_id"] for a in attached]
    if thread_root_id:
        msg_payload["thread_root_id"] = thread_root_id
    await post_run_card(space_id, run, msg_payload)
    return run


async def _require_compliance_user(user: str) -> None:
    p = await _require_active_user(user)
    if not p.get("is_compliance"):
        raise HTTPException(403, "compliance officer authority required")


async def _require_any_admin(user: str) -> dict:
    p = await _require_active_user(user)
    roles = p.get("roles", [])
    if not roles and not p.get("is_compliance"):
        raise HTTPException(403, "admin role required")
    return p


async def _require_platform_or_compliance_user(user: str) -> dict:
    p = await _require_active_user(user)
    role_names = {r["role"] for r in p.get("roles", [])}
    if not (p.get("is_compliance") or "platform_admin" in role_names or "compliance_admin" in role_names):
        raise HTTPException(403, "platform_admin or compliance_admin role required")
    return p
