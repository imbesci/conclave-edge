"""Compliance wall-crossings, releases, lineage, citations, and WORM audit endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import (
    DecisionIn,
    _require_permission,
    _require_platform_reader,
    _space_for,
    svc,
)

router = APIRouter()


class WallCrossingBody(BaseModel):
    principal_id: str
    space_id: str
    purpose: str = Field(min_length=3, max_length=1000)
    duration_hours: int = Field(default=72, ge=1, le=720)


class WallCrossingDecideBody(BaseModel):
    allow: bool
    duration_hours: int | None = Field(default=None, ge=1, le=720)


@router.post("/api/wall-crossings", status_code=201)
async def request_wall_crossing(body: WallCrossingBody, user: str = Depends(current_user)) -> dict:
    await _space_for(body.space_id, user)
    return await svc.core(
        "POST",
        "/v1/wall-crossings",
        json={
            "principal_id": body.principal_id,
            "space_id": body.space_id,
            "requested_by": user,
            "purpose": body.purpose,
            "duration_hours": body.duration_hours,
        },
    )


@router.get("/api/wall-crossings")
async def list_wall_crossings(status: str | None = None, user: str = Depends(current_user)) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if status:
        params["status"] = status
    return await svc.core("GET", "/v1/wall-crossings", params=params)


@router.post("/api/wall-crossings/{crossing_id}/decide")
async def decide_wall_crossing(
    crossing_id: str, body: WallCrossingDecideBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "POST",
        f"/v1/wall-crossings/{crossing_id}/decide",
        json={
            "approver": user,
            "allow": body.allow,
            "duration_hours": body.duration_hours,
            "auto_join": True,
        },
    )


@router.post("/api/wall-crossings/{crossing_id}/revoke")
async def revoke_wall_crossing(crossing_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/wall-crossings/{crossing_id}/revoke", json={"revoked_by": user})


class ReleaseBody(BaseModel):
    source_message_id: str
    target_space_id: str
    redacted_text: str = Field(min_length=1, max_length=16000)
    justification: str = Field(min_length=3, max_length=2000)


@router.post("/api/releases", status_code=201)
async def request_release(body: ReleaseBody, user: str = Depends(current_user)) -> dict:
    await _space_for(body.target_space_id, user)
    return await svc.core(
        "POST",
        "/v1/releases",
        json={
            "source_message_id": body.source_message_id,
            "target_space_id": body.target_space_id,
            "requested_by": user,
            "redacted_text": body.redacted_text,
            "justification": body.justification,
        },
    )


@router.get("/api/releases")
async def list_releases(status: str | None = None, user: str = Depends(current_user)) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if status:
        params["status"] = status
    return await svc.core("GET", "/v1/releases", params=params)


@router.post("/api/releases/{release_id}/decide")
async def decide_release(release_id: str, body: DecisionIn, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST", f"/v1/releases/{release_id}/decide", json={"approver": user, "allow": body.allow}
    )


@router.get("/api/lineage")
async def lineage(
    message_id: str | None = None,
    artifact_id: str | None = None,
    task_id: str | None = None,
    approval_id: str | None = None,
    user: str = Depends(current_user),
) -> dict:
    params: dict[str, str] = {"viewer": user}
    if message_id:
        params["message_id"] = message_id
    if artifact_id:
        params["artifact_id"] = artifact_id
    if task_id:
        params["task_id"] = task_id
    if approval_id:
        params["approval_id"] = approval_id
    return await svc.core("GET", "/v1/lineage", params=params)


_ALLOWED_CITATION_SERVERS = frozenset({"store1", "docs", "room_files", "memory", "crm", "sandbox", "artifacts", "grids"})


@router.get("/api/citations")
async def get_citation(
    server: str,
    object_ref: str,
    message_id: str | None = None,
    task_id: str | None = None,
    user: str = Depends(current_user),
) -> dict:
    """Click-to-Verify Citation Drawer: returns exact passage, SQL row, CRM note, or sandbox cell + inputs,
    re-checked live in core against `viewer_permitted`."""
    # C1: Strict server allow-list + traversal rejection + query-parameter forwarding (zero path interpolation!).
    srv = (server or "").strip()
    ref = (object_ref or "").strip()
    if srv not in _ALLOWED_CITATION_SERVERS:
        raise HTTPException(400, "unsupported citation server")
    if (
        not ref
        or len(ref) > 256
        or ref in (".", "..")
        or ".." in ref.split("/")
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in ref)
    ):
        raise HTTPException(400, "invalid citation object_ref")
    params: dict[str, str] = {"server": srv, "object_ref": ref, "viewer": user}
    if message_id:
        params["message_id"] = message_id
    if task_id:
        params["task_id"] = task_id
    return await svc.core("GET", "/v1/citations", params=params)


@router.get("/api/audit/exports")
async def audit_exports(user: str = Depends(current_user)) -> list[dict]:
    await _require_permission(user, "audit.view")
    return await svc.core("GET", "/v1/audit/exports")


@router.post("/api/audit/export")
async def audit_export_now(user: str = Depends(current_user)) -> dict:
    await _require_permission(user, "audit.view")
    return await svc.core("POST", "/v1/audit/export")


@router.get("/api/audit/verify")
async def audit_verify(user: str = Depends(current_user)) -> dict:
    await _require_permission(user, "audit.view")
    return await svc.core("GET", "/v1/audit/verify")


@router.get("/api/audit/events")
async def audit_events(
    stream: str | None = None,
    op: str | None = None,
    record_id: str | None = None,
    q: str | None = None,
    exported: bool | None = None,
    limit: int = 100,
    offset: int = 0,
    user: str = Depends(current_user),
) -> dict:
    await _require_permission(user, "audit.view")
    params: dict[str, object] = {"actor": user, "limit": limit, "offset": offset}
    if stream:
        params["stream"] = stream
    if op:
        params["op"] = op
    if record_id:
        params["record_id"] = record_id
    if q:
        params["q"] = q
    if exported is not None:
        params["exported"] = str(exported).lower()
    return await svc.core("GET", "/v1/audit/events", params=params)


@router.get("/api/audit/token-mints")
async def audit_token_mints(
    task_id: str | None = None,
    tool: str | None = None,
    decision: str | None = None,
    principal_id: str | None = None,
    space_id: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> dict:
    await _require_permission(user, "audit.view")
    params: dict[str, object] = {"actor": user, "limit": limit}
    if task_id:
        params["task_id"] = task_id
    if tool:
        params["tool"] = tool
    if decision:
        params["decision"] = decision
    if principal_id:
        params["principal_id"] = principal_id
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/audit/token-mints", params=params)


@router.get("/api/audit/entitlements")
async def audit_entitlements(
    principal_id: str | None = None,
    group_id: str | None = None,
    op: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> dict:
    await _require_permission(user, "audit.view")
    params: dict[str, object] = {"actor": user, "limit": limit}
    if principal_id:
        params["principal_id"] = principal_id
    if group_id:
        params["group_id"] = group_id
    if op:
        params["op"] = op
    return await svc.core("GET", "/v1/audit/entitlements", params=params)


class BarrierConflictBody(BaseModel):
    barrier_a: str = Field(min_length=1, max_length=64)
    barrier_b: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=500)


@router.get("/api/barriers/conflicts")
async def list_barrier_conflicts(user: str = Depends(current_user)) -> list[dict]:
    await _require_platform_reader(user)
    return await svc.core("GET", "/v1/barriers/conflicts", params={"viewer": user})


@router.post("/api/barriers/conflicts", status_code=201)
async def upsert_barrier_conflict(
    body: BarrierConflictBody, user: str = Depends(current_user)
) -> dict:
    await _require_permission(user, "barriers.manage")
    return await svc.core(
        "POST",
        "/v1/barriers/conflicts",
        json={
            "actor": user,
            "barrier_a": body.barrier_a,
            "barrier_b": body.barrier_b,
            "description": body.description,
        },
    )


@router.delete("/api/barriers/conflicts")
async def delete_barrier_conflict(
    barrier_a: str, barrier_b: str, user: str = Depends(current_user)
) -> dict:
    await _require_permission(user, "barriers.manage")
    return await svc.core(
        "DELETE",
        "/v1/barriers/conflicts",
        params={"actor": user, "barrier_a": barrier_a, "barrier_b": barrier_b},
    )
