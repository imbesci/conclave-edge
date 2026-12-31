"""Shared edge service clients, authorization guards, ID patterns, and room run launcher."""

from __future__ import annotations

import contextvars
import logging
import re
from contextlib import contextmanager
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, Field

from edge_api.clients.services import Services, Upstream

log = logging.getLogger("conclave.edge.deps")


svc = Services()


_REQUEST_SPACE_CACHE: contextvars.ContextVar[dict[tuple[str, str], dict] | None] = contextvars.ContextVar(
    "conclave_edge_request_space_cache", default=None
)


@contextmanager
def request_space_cache():
    token = _REQUEST_SPACE_CACHE.set({})
    try:
        yield
    finally:
        _REQUEST_SPACE_CACHE.reset(token)


ArtifactId = Annotated[str, Field(pattern=r"^art_[a-z0-9]+$")]


ThinkingLevel = Literal["off", "minimal", "low", "medium", "high", "xhigh", "max"]


MAX_ATTACHED_ARTIFACTS = 50


class RunIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=16_500)
    role: str = "lead"
    thread_root_id: str | None = None
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    check_answer: bool = False
    can_ask: bool = False


class DecisionIn(BaseModel):
    allow: bool
    reason: str | None = Field(default=None, max_length=1000)


_MEM_ID_RE = re.compile(r"^mem_[a-z0-9]+$")


_SKILL_ID_RE = re.compile(r"^skl_[a-z0-9_]+$")


_ART_ID_RE = re.compile(r"^art_[a-z0-9]+$")


_CMT_ID_RE = re.compile(r"^cmt_[a-z0-9]+$")


_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{2,80}$")


async def _space_for(space_id: str, me: str) -> dict:
    cache = _REQUEST_SPACE_CACHE.get()
    key = (space_id, me)
    if cache is not None:
        hit = cache.get(key)
        if hit is not None:
            return hit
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
    if cache is not None:
        cache[key] = space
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


def holds(person: dict, *permissions: str, division_id: str | None = None) -> bool:
    """Whether this person holds any of ``permissions`` for the firm, or for ``division_id``."""
    return any(
        p["permission"] in permissions
        and ("*" in p["scopes"] or (division_id and division_id in p["scopes"]))
        for p in person.get("permissions", [])
    )


async def _require_permission(user: str, *permissions: str) -> dict:
    p = await _require_active_user(user)
    if not holds(p, *permissions):
        raise HTTPException(403, "your role doesn't allow this")
    return p


async def _require_any_admin(user: str) -> dict:
    """Anybody with something to look after, if only in one division."""
    p = await _require_active_user(user)
    if not p.get("permissions"):
        raise HTTPException(403, "your role doesn't allow this")
    return p


PLATFORM_READERS = (
    "models.manage",
    "keys.manage",
    "connectors.manage",
    "notifications.manage",
    "safety.pause",
    "policies.platform",
    "policies.compliance",
    "barriers.manage",
    "sharing.relax",
    "audit.view",
    "oversight.read",
)


async def _require_platform_reader(user: str) -> dict:
    return await _require_permission(user, *PLATFORM_READERS)
