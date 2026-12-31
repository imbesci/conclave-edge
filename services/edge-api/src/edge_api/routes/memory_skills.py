"""Pinned room context (labeled memories) and Skills & slash-command prompt templates."""

from __future__ import annotations

import hashlib
import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import (
    _MEM_ID_RE,
    _SKILL_ID_RE,
    MAX_ATTACHED_ARTIFACTS,
    ArtifactId,
    ThinkingLevel,
    _space_for,
    _task_for,
    svc,
)
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.room_runs import _launch_room_run

router = APIRouter()

_MCR_ID_RE = re.compile(r"^mcr_[a-z0-9]+$")
_MSH_ID_RE = re.compile(r"^msh_[a-z0-9]+$")
_MEM_CHK = {"memory_id": (_MEM_ID_RE, 400, "invalid memory id")}
_MCR_CHK = {"request_id": (_MCR_ID_RE, 400, "invalid memory change request id")}
_MSH_CHK = {"share_id": (_MSH_ID_RE, 400, "invalid memory share id")}
_SKL_CHK = {"skill_id": (_SKILL_ID_RE, 400, "invalid skill id")}


class MemoryCreateIn(BaseModel):
    title: str = Field(default="", max_length=160)
    body: str = Field(default="", max_length=4000)
    source_message_id: str | None = Field(default=None, pattern=r"^msg_[a-z0-9]+$")
    task_id: str | None = Field(default=None, pattern=r"^t_[a-z0-9]+$")


class GovernedMemoryCreateIn(BaseModel):
    scope: Literal["personal", "session", "space", "division"] = "personal"
    space_id: str | None = Field(default=None, max_length=120)
    division_id: str | None = Field(default=None, max_length=120)
    thread_root_id: str | None = Field(default=None, max_length=120)
    kind: Literal["correction", "preference", "procedure", "decision", "fact", "reference"] = "preference"
    authority: Literal["directive", "data"] = "directive"
    title: str = Field(default="", max_length=160)
    body: str = Field(min_length=1, max_length=4000)
    subject_key: str = Field(default="", max_length=96)
    keywords: list[str] = Field(default_factory=list, max_length=16)
    shared_room_opt_in: bool = False
    pinned: bool = False
    valid_until: datetime | None = None


class GovernedMemoryPatchIn(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    body: str | None = Field(default=None, min_length=1, max_length=4000)
    kind: Literal["correction", "preference", "procedure", "decision", "fact", "reference"] | None = None
    authority: Literal["directive", "data"] | None = None
    subject_key: str | None = Field(default=None, max_length=96)
    keywords: list[str] | None = Field(default=None, max_length=16)
    shared_room_opt_in: bool | None = None
    valid_until: datetime | None = None
    clear_valid_until: bool = False
    status: Literal["active", "candidate", "removed"] | None = None
    change_note: str = Field(default="", max_length=240)


class MemoryConfirmIn(BaseModel):
    authority: Literal["directive", "data"] | None = None
    confirm_untrusted: bool = False


class MemoryEligibleIn(BaseModel):
    thread_root_id: str | None = Field(default=None, max_length=120)
    prompt: str = Field(default="", max_length=20_000)


class MemoryShareCreateIn(BaseModel):
    recipient_ids: list[str] = Field(min_length=1, max_length=25)
    note: str = Field(default="", max_length=400)


class MemoryShareRespondIn(BaseModel):
    action: Literal["accept", "reaccept", "decline", "mute"]


class MemoryPublishIn(BaseModel):
    request_kind: Literal["upgrade_room_directive", "publish_space", "publish_division"]
    target_space_id: str | None = Field(default=None, max_length=120)
    target_division_id: str | None = Field(default=None, max_length=120)
    target_authority: Literal["directive", "data"] = "data"
    rationale: str = Field(default="", max_length=500)


class MemoryChangeDecideIn(BaseModel):
    allow: bool
    reason: str = Field(default="", max_length=500)
    reviewed_sha256: str | None = Field(default=None, max_length=128)


class MemoryChangeCancelIn(BaseModel):
    reason: str = Field(default="", max_length=500)


class SkillParamBody(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    label: str = Field(min_length=1, max_length=80)
    type: Literal["text", "number", "select"] = "text"
    required: bool = False
    placeholder: str = Field(default="", max_length=120)
    default: str = Field(default="", max_length=240)
    options: list[str] = Field(default_factory=list, max_length=20)


class SkillCreateBody(BaseModel):
    slug: str = Field(min_length=2, max_length=48)
    scope: Literal["global", "division", "personal"] = "personal"
    division_id: str | None = Field(default=None, max_length=80)
    kind: Literal["skill", "template"] = "skill"
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    instructions: str = Field(min_length=1, max_length=16_000)
    parameters: list[SkillParamBody] = Field(default_factory=list, max_length=12)
    preferred_role: Literal["lead", "analyst", "researcher", "reviewer"] = "lead"
    tags: list[str] = Field(default_factory=list, max_length=12)
    enabled: bool = True


class SkillPatchBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    instructions: str | None = Field(default=None, min_length=1, max_length=16_000)
    parameters: list[SkillParamBody] | None = Field(default=None, max_length=12)
    preferred_role: Literal["lead", "analyst", "researcher", "reviewer"] | None = None
    kind: Literal["skill", "template"] | None = None
    tags: list[str] | None = Field(default=None, max_length=12)
    enabled: bool | None = None


class SkillRunBody(BaseModel):
    space_id: str = Field(min_length=1, max_length=120)
    values: dict[str, str] = Field(default_factory=dict)
    extra_note: str = Field(default="", max_length=4000)
    thread_root_id: str | None = None
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    can_ask: bool = False


class SkillResolveBody(BaseModel):
    slug: str = Field(min_length=1, max_length=64)


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/memories",
            guard="space",
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/memories",
            status_code=201,
            guard="space",
            body=MemoryCreateIn,
            user_key="created_by",
            extra_json={"pinned": True},
        ),
        ProxySpec(
            "DELETE",
            "/api/spaces/{space_id}/memories/{memory_id}",
            guard="space",
            id_checks=_MEM_CHK,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/memories/eligible",
            guard="space",
            body=MemoryEligibleIn,
            user_key="viewer",
        ),
        ProxySpec(
            "GET",
            "/api/memories",
            user_key="viewer",
            query={
                "scope": (str | None, None),
                "status": (str | None, None),
                "space_id": (str | None, None),
                "q": (str | None, None),
                "limit": (int, 120),
            },
            omit_falsy=("scope", "status", "space_id", "q"),
        ),
        ProxySpec("POST", "/api/memories", status_code=201, body=GovernedMemoryCreateIn, user_key="actor"),
        ProxySpec("GET", "/api/memories/{memory_id}", id_checks=_MEM_CHK, user_key="viewer"),
        ProxySpec(
            "PATCH",
            "/api/memories/{memory_id}",
            id_checks=_MEM_CHK,
            body=GovernedMemoryPatchIn,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/memories/{memory_id}/confirm",
            id_checks=_MEM_CHK,
            body=MemoryConfirmIn,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec("POST", "/api/memories/{memory_id}/undo", id_checks=_MEM_CHK, user_key="actor"),
        ProxySpec("DELETE", "/api/memories/{memory_id}", id_checks=_MEM_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/memories/{memory_id}/shares",
            status_code=201,
            id_checks=_MEM_CHK,
            body=MemoryShareCreateIn,
            user_key="actor",
        ),
        ProxySpec("GET", "/api/memory-shares", user_key="viewer"),
        ProxySpec(
            "POST",
            "/api/memory-shares/{share_id}/respond",
            id_checks=_MSH_CHK,
            body=MemoryShareRespondIn,
            user_key="actor",
        ),
        ProxySpec("DELETE", "/api/memory-shares/{share_id}", id_checks=_MSH_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/memories/{memory_id}/publish",
            status_code=201,
            id_checks=_MEM_CHK,
            body=MemoryPublishIn,
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/memory-change-requests",
            user_key="viewer",
            query={"status": (str | None, None)},
            omit_falsy=("status",),
            response_model=list[dict],
        ),
        ProxySpec("GET", "/api/memory-change-requests/{request_id}", id_checks=_MCR_CHK, user_key="viewer"),
        ProxySpec(
            "POST",
            "/api/memory-change-requests/{request_id}/decide",
            id_checks=_MCR_CHK,
            body=MemoryChangeDecideIn,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/memory-change-requests/{request_id}/cancel",
            id_checks=_MCR_CHK,
            body=MemoryChangeCancelIn,
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/skills",
            user_key="viewer",
            space_in_query=True,
            query={"space_id": (str | None, None), "include_disabled": (bool, False)},
            omit_falsy=("space_id", "include_disabled"),
            bool_as_str=True,
            response_model=list[dict],
        ),
        ProxySpec("POST", "/api/skills", status_code=201, body=SkillCreateBody, user_key="actor"),
        ProxySpec(
            "PATCH",
            "/api/skills/{skill_id}",
            id_checks=_SKL_CHK,
            body=SkillPatchBody,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec("DELETE", "/api/skills/{skill_id}", id_checks=_SKL_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/skills/resolve",
            guard="space",
            body=SkillResolveBody,
            user_key="viewer",
        ),
    ],
)


@router.post("/api/skills/{skill_id}/run", status_code=201)
async def run_skill(skill_id: str, body: SkillRunBody, user: str = Depends(current_user)) -> dict:
    """Render a reusable skill/template with typed parameters and run it directly in the target room."""
    if not _SKILL_ID_RE.fullmatch(skill_id):
        raise HTTPException(400, "invalid skill id")
    if len(body.values) > 20:
        raise HTTPException(400, "at most 20 parameter values are allowed")
    for k, v in body.values.items():
        if len(str(v)) > 500:
            raise HTTPException(400, f"parameter '{k}' exceeds 500 characters")
    await _space_for(body.space_id, user)
    from edge_api.routes.features import effective_features_for

    if not (await effective_features_for(user, space_id=body.space_id)).get("skills", True):
        raise HTTPException(403, "Feature 'skills' is disabled")
    rendered = await svc.core(
        "POST",
        f"/v1/skills/{skill_id}/render",
        json={
            "viewer": user,
            "space_id": body.space_id,
            "values": body.values,
            "extra_note": body.extra_note,
        },
    )
    role = rendered.get("preferred_role") or "lead"
    param_summary = ", ".join(
        f"{k}={str(v)[:120]}" for k, v in list(body.values.items())[:12] if str(v).strip()
    )
    display_prompt = f"/{rendered['slug']}" + (f" ({param_summary})" if param_summary else "")
    if body.extra_note.strip():
        display_prompt = f"{display_prompt} — {body.extra_note.strip()[:240]}"
    rendered_text = rendered["rendered_prompt"]
    rendered_sha = "sha256:" + hashlib.sha256(rendered_text.encode("utf-8")).hexdigest()
    run = await _launch_room_run(
        body.space_id,
        user,
        prompt=rendered_text,
        display_prompt=display_prompt[:1200],
        role=role,
        thread_root_id=body.thread_root_id,
        artifact_ids=body.artifact_ids,
        model_id=body.model_id,
        thinking_level=body.thinking_level,
        can_ask=body.can_ask,
        source_taint_label_ids=rendered.get("label_ids") or None,
        extra_msg_body={
            "rendered_prompt": rendered_text,
            "rendered_sha256": rendered_sha,
            "skill_id": rendered["skill_id"],
            "skill_slug": rendered["slug"],
            "skill_name": rendered["name"],
            "skill_scope": rendered.get("scope"),
        },
    )
    return {**run, "skill_slug": rendered["slug"], "skill_name": rendered["name"]}


@router.get("/api/tasks/{task_id}/memories/sourced")
async def task_sourced_memories(task_id: str, user: str = Depends(current_user)) -> dict:
    """Return exact memories actually sourced by a visible task (filtered against teammate private memories)."""
    await _task_for(task_id, user)
    return await svc.core("GET", f"/v1/tasks/{task_id}/memories/sourced", params={"viewer": user})
