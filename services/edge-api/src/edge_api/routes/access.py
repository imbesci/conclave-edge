"""Roles and what they allow, spending and its caps, and closed rooms."""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import _space_for, svc
from ..room_record import room_record
from ..uploads import content_disposition, sanitize_filename

router = APIRouter()


# ------------------------------------------------------------------ roles
class RoleIn(BaseModel):
    name: str = Field(max_length=80)
    description: str = Field(default="", max_length=400)
    permissions: list[str] = Field(default_factory=list, max_length=100)


class MemberIn(BaseModel):
    principal_id: str = Field(min_length=1, max_length=120)
    scope_id: str = Field(default="*", max_length=120)


@router.get("/api/access/roles")
async def roles(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/access/roles", params={"viewer": user})


@router.post("/api/access/roles", status_code=201)
async def add_role(body: RoleIn, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/access/roles", json={**body.model_dump(), "actor": user})


@router.put("/api/access/roles/{role_id}")
async def change_role(role_id: str, body: RoleIn, user: str = Depends(current_user)) -> dict:
    return await svc.core("PUT", f"/v1/access/roles/{quote(role_id, safe='')}", json={**body.model_dump(), "actor": user})


@router.delete("/api/access/roles/{role_id}")
async def remove_role(role_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/access/roles/{quote(role_id, safe='')}", params={"actor": user})


@router.post("/api/access/roles/{role_id}/members")
async def give_role(role_id: str, body: MemberIn, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST", f"/v1/access/roles/{quote(role_id, safe='')}/members", json={**body.model_dump(), "actor": user}
    )


@router.delete("/api/access/roles/{role_id}/members")
async def take_role(
    role_id: str,
    principal_id: Annotated[str, Query(max_length=120)],
    scope_id: Annotated[str, Query(max_length=120)] = "*",
    user: str = Depends(current_user),
) -> dict:
    return await svc.core(
        "DELETE",
        f"/v1/access/roles/{quote(role_id, safe='')}/members",
        json={"actor": user, "principal_id": principal_id, "scope_id": scope_id},
    )


# ------------------------------------------------------------------ spend
class CapIn(BaseModel):
    scope_id: str = Field(min_length=1, max_length=120)
    monthly_usd: float | None = Field(default=None, ge=0, le=100_000_000)


@router.get("/api/spend")
async def spend(month: Annotated[str | None, Query(max_length=7)] = None, user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/spend", params={"viewer": user, **({"month": month} if month else {})})


@router.put("/api/spend/caps")
async def set_cap(body: CapIn, user: str = Depends(current_user)) -> dict:
    return await svc.core("PUT", "/v1/spend/caps", json={**body.model_dump(), "actor": user})


# ------------------------------------------------------------------ closing a room
@router.post("/api/spaces/{space_id}/close")
async def close_room(space_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/spaces/{quote(space_id, safe='')}/close", json={"actor": user})


@router.post("/api/spaces/{space_id}/reopen")
async def reopen_room(space_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/spaces/{quote(space_id, safe='')}/reopen", json={"actor": user})


@router.get("/api/spaces/{space_id}/record.zip")
async def export_record(space_id: str, user: str = Depends(current_user)) -> StreamingResponse:
    """Everything in the room that this person may read, as a zip."""
    space = await _space_for(space_id, user)
    await svc.core("POST", f"/v1/spaces/{quote(space_id, safe='')}/exported", json={"actor": user})
    name = sanitize_filename(f"{space.get('name') or 'Chat'} - record.zip".replace("/", "-"), "record.zip")
    return StreamingResponse(
        room_record(space, user),
        media_type="application/zip",
        headers={
            "Content-Disposition": content_disposition("attachment", name),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


class KeepingIn(BaseModel):
    keep_days: int | None = Field(default=None, ge=1, le=36_500)


class HoldIn(BaseModel):
    held: bool
    reason: str = Field(default="", max_length=500)


@router.get("/api/closed-rooms")
async def closed_rooms(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/closed-rooms", params={"viewer": user})


@router.put("/api/closed-rooms/keeping")
async def set_keeping(body: KeepingIn, user: str = Depends(current_user)) -> dict:
    return await svc.core("PUT", "/v1/closed-rooms/keeping", json={**body.model_dump(), "actor": user})


@router.put("/api/closed-rooms/{space_id}/hold")
async def set_hold(space_id: str, body: HoldIn, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "PUT", f"/v1/closed-rooms/{quote(space_id, safe='')}/hold", json={**body.model_dump(), "actor": user}
    )
