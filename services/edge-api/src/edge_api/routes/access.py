"""Roles and what they allow, spending and its caps, and closed rooms."""

from __future__ import annotations

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import _space_for, svc
from edge_api.office.room_record import room_record
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.uploads.names import content_disposition, sanitize_filename

router = APIRouter()


class RoleIn(BaseModel):
    name: str = Field(max_length=60)
    description: str = Field(default="", max_length=200)
    permissions: list[str] = Field(default_factory=list, max_length=100)


class MemberIn(BaseModel):
    principal_id: str = Field(min_length=1, max_length=120)
    scope_id: str = Field(default="*", max_length=120)


class CapIn(BaseModel):
    scope_id: str = Field(min_length=1, max_length=120)
    monthly_usd: float | None = Field(default=None, ge=0, le=100_000_000)


class KeepingIn(BaseModel):
    keep_days: int | None = Field(default=None, ge=1, le=36_500)


class HoldIn(BaseModel):
    held: bool
    reason: str = Field(default="", max_length=300)


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/access/roles", user_key="viewer"),
        ProxySpec("POST", "/api/access/roles", status_code=201, body=RoleIn, user_key="actor"),
        ProxySpec("PUT", "/api/access/roles/{role_id}", body=RoleIn, user_key="actor"),
        ProxySpec("DELETE", "/api/access/roles/{role_id}", user_key="actor"),
        ProxySpec("POST", "/api/access/roles/{role_id}/members", body=MemberIn, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/spend",
            user_key="viewer",
            query={"month": (Annotated[str | None, Query(max_length=7)], None)},
            omit_falsy=("month",),
        ),
        ProxySpec("PUT", "/api/spend/caps", body=CapIn, user_key="actor"),
        ProxySpec("POST", "/api/spaces/{space_id}/close", user_key="actor"),
        ProxySpec("POST", "/api/spaces/{space_id}/reopen", user_key="actor"),
        ProxySpec("GET", "/api/closed-rooms", user_key="viewer"),
        ProxySpec("PUT", "/api/closed-rooms/keeping", body=KeepingIn, user_key="actor"),
        ProxySpec("PUT", "/api/closed-rooms/{space_id}/hold", body=HoldIn, user_key="actor"),
    ],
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
