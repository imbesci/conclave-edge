"""People, inbox, spaces, personal sessions, and room membership endpoints."""

from __future__ import annotations

import asyncio
from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from edge_api.auth.current import auth, current_user
from edge_api.clients.services import Upstream
from edge_api.deps import _require_active_user, _space_for, svc
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.features import effective_features_for

router = APIRouter()


class UserPreferencesPatch(BaseModel):
    theme: str | None = None
    density: str | None = None
    enter_to_send: bool | None = None
    default_model: str | None = Field(default=None, max_length=200)
    default_thinking: str | None = None
    extras: dict[str, Any] | None = None


class PersonalSessionIn(BaseModel):
    name: str = Field(default="New session", min_length=1, max_length=120)


class SpacePatchIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    archived: bool | None = None


class ForkSpaceIn(BaseModel):
    up_to_message_id: str = Field(min_length=1, max_length=120)
    name: str | None = Field(default=None, max_length=120)


class CheckInvite(BaseModel):
    candidate: str
    existing_members: list[str] = Field(default_factory=list)
    space_id: str | None = None


class NewRoom(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    members: list[str] = Field(default_factory=list, max_length=200)
    admission: list[list[str]] = Field(default_factory=list, max_length=16)


class Invite(BaseModel):
    principal_id: str


class ResetPythonIn(BaseModel):
    thread_root_id: str | None = Field(default=None, max_length=200)


class PromoteItemIn(BaseModel):
    kind: Literal["artifact", "message", "thread", "grid", "memory"]
    item_id: str = Field(min_length=1, max_length=120)


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/preferences", core_path="/v1/principals/{user}/preferences"),
        ProxySpec(
            "PATCH",
            "/api/preferences",
            core_path="/v1/principals/{user}/preferences",
            body=UserPreferencesPatch,
            exclude_unset=True,
        ),
        ProxySpec("GET", "/api/inbox", user_key="principal_id"),
        ProxySpec(
            "GET",
            "/api/spaces",
            user_key="principal_id",
            query={"include_archived": (bool, False)},
            omit_falsy=("include_archived",),
            bool_as_str=True,
            response_model=list[dict],
        ),
        ProxySpec(
            "PATCH",
            "/api/spaces/{space_id}",
            guard="space",
            body=SpacePatchIn,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec(
            "DELETE",
            "/api/spaces/{space_id}/members/me",
            core_path="/v1/spaces/{space_id}/members/{user}",
            guard="space",
        ),
    ],
)


@router.get("/api/me")
async def me(user: str = Depends(current_user)) -> dict:
    async def _load_features() -> dict[str, bool]:
        try:
            return await effective_features_for(user)
        except (Upstream, httpx.HTTPError, OSError):
            return {}

    p, features = await asyncio.gather(_require_active_user(user), _load_features())
    return {
        "principal_id": p["principal_id"],
        "display_name": p["display_name"],
        "is_compliance": bool(p.get("is_compliance", False)),
        "roles": p.get("roles", []),
        "permissions": p.get("permissions", []),
        "features": features,
        "auth_mode": auth().mode,
    }


@router.get("/api/people")
async def people(q: str = "", ids: str = "", user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/principals", params={"q": q, "ids": ids, "limit": 20, "viewer": user})


@router.post("/api/personal/sessions", status_code=201)
async def new_personal_session(body: PersonalSessionIn, user: str = Depends(current_user)) -> dict:
    """Create a new owner-only personal workspace session (appears under Working/Idle in sidebar)."""
    return await svc.core(
        "POST",
        "/v1/spaces",
        json={
            "kind": "personal",
            "name": body.name.strip() or "New session",
            "created_by": user,
            "members": [],
        },
    )


@router.post("/api/spaces/{space_id}/fork", status_code=201)
async def fork_space(space_id: str, body: ForkSpaceIn, user: str = Depends(current_user)) -> dict:
    """Fork visible history up to a message into a new owner-only personal session."""
    await _space_for(space_id, user)
    payload: dict[str, Any] = {"actor": user, "up_to_message_id": body.up_to_message_id}
    if body.name is not None and body.name.strip():
        payload["name"] = body.name.strip()
    return await svc.core("POST", f"/v1/spaces/{space_id}/fork", json=payload)


@router.post("/api/spaces/check-invite")
async def check_invite(body: CheckInvite, user: str = Depends(current_user)) -> dict:
    """Checks ONLY Cedar barrier rules for a specific invite (never accepts arbitrary colleague lists — M3)."""
    if body.space_id:
        await _space_for(body.space_id, user)
    return await svc.core(
        "POST",
        "/v1/spaces/check-invite",
        json={"inviter": user, "candidate": body.candidate, "space_id": body.space_id},
    )


@router.post("/api/spaces", status_code=201)
async def new_room(body: NewRoom, user: str = Depends(current_user)) -> dict:
    payload: dict[str, Any] = {
        "kind": "private",
        "name": body.name,
        "created_by": user,
        "members": [m for m in body.members if m != user],
    }
    if body.admission:
        payload["admission"] = body.admission
    return await svc.core("POST", "/v1/spaces", json=payload)


@router.get("/api/spaces/{space_id}")
async def space(space_id: str, user: str = Depends(current_user)) -> dict:
    s = await _space_for(space_id, user)
    ids = ",".join(s["members"])
    rows = await svc.core("GET", "/v1/principals", params={"ids": ids}) if ids else []
    names = {p["principal_id"]: p["display_name"] for p in rows}
    return {**s, "people": [{"principal_id": m, "display_name": names.get(m, m)} for m in s["members"]]}


@router.post("/api/spaces/{space_id}/join")
async def join(space_id: str, user: str = Depends(current_user)) -> dict:
    """Division spaces only: you join yourself if you meet the space's policy."""
    listed = {s["space_id"]: s for s in await svc.core("GET", "/v1/spaces", params={"principal_id": user})}
    if space_id not in listed or listed[space_id]["kind"] != "division":
        raise HTTPException(404, "no such space")
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/members", json={"principal_id": user, "added_by": user}
    )


@router.post("/api/spaces/{space_id}/members")
async def invite(space_id: str, body: Invite, user: str = Depends(current_user)) -> dict:
    s = await _space_for(space_id, user)
    if s["kind"] != "private":
        raise HTTPException(400, "only private rooms take invitations")
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/members", json={"principal_id": body.principal_id, "added_by": user}
    )


@router.post("/api/spaces/{space_id}/python-session/reset")
async def reset_python_session(
    space_id: str,
    body: ResetPythonIn | None = None,
    user: str = Depends(current_user),
) -> dict:
    """Start fresh in this chat or thread: clear the running Python session and its working files."""
    await _space_for(space_id, user)
    thread = body.thread_root_id if body else None
    if thread is not None and "\x00" in thread:
        raise HTTPException(422, "invalid thread id")
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/python-session/reset", json={"actor": user, "thread_root_id": thread}
    )


@router.post("/api/spaces/{space_id}/promote")
async def promote_item(space_id: str, body: PromoteItemIn, user: str = Depends(current_user)) -> dict:
    """Promote a pre-join item in a private room into the current epoch after flow-checking."""
    await _space_for(space_id, user)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/promote",
        json={"actor": user, "kind": body.kind, "item_id": body.item_id},
    )
