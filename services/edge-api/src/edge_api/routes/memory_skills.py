"""Pinned room context (labeled memories) and Skills & slash-command prompt templates."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import (
    _MEM_ID_RE,
    _SKILL_ID_RE,
    MAX_ATTACHED_ARTIFACTS,
    ArtifactId,
    ThinkingLevel,
    _launch_room_run,
    _space_for,
    svc,
)

router = APIRouter()


class MemoryCreateIn(BaseModel):
    title: str = Field(default="", max_length=160)
    body: str = Field(default="", max_length=4000)
    source_message_id: str | None = Field(default=None, pattern=r"^msg_[a-z0-9]+$")
    task_id: str | None = Field(default=None, pattern=r"^t_[a-z0-9]+$")


@router.get("/api/spaces/{space_id}/memories")
async def space_memories(space_id: str, user: str = Depends(current_user)) -> list[dict]:
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/memories", params={"viewer": user})


@router.post("/api/spaces/{space_id}/memories", status_code=201)
async def create_space_memory(
    space_id: str, body: MemoryCreateIn, user: str = Depends(current_user)
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/memories",
        json={
            "created_by": user,
            "title": body.title,
            "body": body.body,
            "source_message_id": body.source_message_id,
            "task_id": body.task_id,
            "pinned": True,
        },
    )


@router.delete("/api/spaces/{space_id}/memories/{memory_id}")
async def delete_space_memory(
    space_id: str, memory_id: str, user: str = Depends(current_user)
) -> dict:
    if not _MEM_ID_RE.match(memory_id):
        raise HTTPException(400, "invalid memory id")
    await _space_for(space_id, user)
    return await svc.core(
        "DELETE", f"/v1/spaces/{space_id}/memories/{memory_id}", params={"actor": user}
    )


# ---------------------------------------------------------------- skills & prompt templates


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


@router.get("/api/skills")
async def list_skills(
    space_id: str | None = None,
    include_disabled: bool = False,
    user: str = Depends(current_user),
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if space_id:
        await _space_for(space_id, user)
        params["space_id"] = space_id
    if include_disabled:
        params["include_disabled"] = "true"
    return await svc.core("GET", "/v1/skills", params=params)


@router.post("/api/skills", status_code=201)
async def create_skill(body: SkillCreateBody, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/skills", json={"actor": user, **body.model_dump()})


@router.patch("/api/skills/{skill_id}")
async def update_skill(
    skill_id: str, body: SkillPatchBody, user: str = Depends(current_user)
) -> dict:
    if not _SKILL_ID_RE.match(skill_id):
        raise HTTPException(400, "invalid skill id")
    payload = {k: v for k, v in body.model_dump().items() if v is not None}
    return await svc.core("PATCH", f"/v1/skills/{skill_id}", json={"actor": user, **payload})


@router.delete("/api/skills/{skill_id}")
async def delete_skill(skill_id: str, user: str = Depends(current_user)) -> dict:
    if not _SKILL_ID_RE.match(skill_id):
        raise HTTPException(400, "invalid skill id")
    return await svc.core("DELETE", f"/v1/skills/{skill_id}", params={"actor": user})


class SkillResolveBody(BaseModel):
    slug: str = Field(min_length=1, max_length=64)


@router.post("/api/spaces/{space_id}/skills/resolve")
async def resolve_space_skill(
    space_id: str, body: SkillResolveBody, user: str = Depends(current_user)
) -> dict:
    """Resolve a /slug in core using canonical space priority so composer and agent always agree (M17)."""
    await _space_for(space_id, user)
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/skills/resolve", json={"viewer": user, "slug": body.slug}
    )


@router.post("/api/skills/{skill_id}/run", status_code=201)
async def run_skill(skill_id: str, body: SkillRunBody, user: str = Depends(current_user)) -> dict:
    """Render a reusable skill/template with typed parameters and run it directly in the target room."""
    import hashlib

    if not _SKILL_ID_RE.match(skill_id):
        raise HTTPException(400, "invalid skill id")
    if len(body.values) > 20:
        raise HTTPException(400, "at most 20 parameter values are allowed")
    for k, v in body.values.items():
        if len(str(v)) > 500:
            raise HTTPException(400, f"parameter '{k}' exceeds 500 characters")
    await _space_for(body.space_id, user)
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
    # H6 & M18: Store full rendered_prompt + skill snapshot in the WORM-audited task message so
    # compliance can always prove what the agent was told and "Ask in room instead" uses the real prompt!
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
