"""Compliance wall-crossings, releases, lineage, citations, and WORM audit endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import DecisionIn, svc
from edge_api.proxy import ProxySpec, register_proxy_routes

router = APIRouter()

_ALLOWED_CITATION_SERVERS = frozenset(
    {"store1", "docs", "room_files", "memory", "crm", "sandbox", "artifacts", "grids", "conclave"}
)


class WallCrossingBody(BaseModel):
    principal_id: str
    space_id: str
    purpose: str = Field(min_length=3, max_length=1000)
    duration_hours: int = Field(default=72, ge=1, le=720)


class WallCrossingDecideBody(BaseModel):
    allow: bool
    duration_hours: int | None = Field(default=None, ge=1, le=720)


class ReleaseBody(BaseModel):
    source_message_id: str
    target_space_id: str
    redacted_text: str = Field(min_length=1, max_length=16000)
    justification: str = Field(min_length=3, max_length=2000)


class BarrierConflictBody(BaseModel):
    barrier_a: str = Field(min_length=1, max_length=64)
    barrier_b: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=500)


register_proxy_routes(
    router,
    [
        ProxySpec(
            "POST",
            "/api/wall-crossings",
            status_code=201,
            body=WallCrossingBody,
            space_in_body="space_id",
            user_key="requested_by",
        ),
        ProxySpec(
            "GET",
            "/api/wall-crossings",
            user_key="viewer",
            query={"status": (str | None, None)},
            omit_falsy=("status",),
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/wall-crossings/{crossing_id}/decide",
            body=WallCrossingDecideBody,
            user_key="approver",
            extra_json={"auto_join": True},
        ),
        ProxySpec("POST", "/api/wall-crossings/{crossing_id}/revoke", user_key="revoked_by"),
        ProxySpec(
            "POST",
            "/api/releases",
            status_code=201,
            body=ReleaseBody,
            space_in_body="target_space_id",
            user_key="requested_by",
        ),
        ProxySpec(
            "GET",
            "/api/releases",
            user_key="viewer",
            query={"status": (str | None, None)},
            omit_falsy=("status",),
            response_model=list[dict],
        ),
        ProxySpec("POST", "/api/releases/{release_id}/decide", body=DecisionIn, user_key="approver"),
        ProxySpec(
            "GET",
            "/api/lineage",
            user_key="viewer",
            query={
                "message_id": (str | None, None),
                "artifact_id": (str | None, None),
                "task_id": (str | None, None),
                "approval_id": (str | None, None),
            },
            omit_falsy=("message_id", "artifact_id", "task_id", "approval_id"),
        ),
        ProxySpec("GET", "/api/audit/exports", guard=("audit.view",), response_model=list[dict]),
        ProxySpec("POST", "/api/audit/export", guard=("audit.view",)),
        ProxySpec("GET", "/api/audit/verify", guard=("audit.view",)),
        ProxySpec(
            "GET",
            "/api/audit/events",
            guard=("audit.view",),
            user_key="actor",
            query={
                "stream": (str | None, None),
                "op": (str | None, None),
                "record_id": (str | None, None),
                "q": (str | None, None),
                "exported": (bool | None, None),
                "limit": (int, 100),
                "offset": (int, 0),
            },
            omit_falsy=("stream", "op", "record_id", "q"),
            bool_as_str=True,
        ),
        ProxySpec(
            "GET",
            "/api/audit/token-mints",
            guard=("audit.view",),
            user_key="actor",
            query={
                "task_id": (str | None, None),
                "tool": (str | None, None),
                "decision": (str | None, None),
                "principal_id": (str | None, None),
                "space_id": (str | None, None),
                "limit": (int, 100),
            },
            omit_falsy=("task_id", "tool", "decision", "principal_id", "space_id"),
        ),
        ProxySpec(
            "GET",
            "/api/audit/entitlements",
            guard=("audit.view",),
            user_key="actor",
            query={
                "principal_id": (str | None, None),
                "group_id": (str | None, None),
                "op": (str | None, None),
                "limit": (int, 100),
            },
            omit_falsy=("principal_id", "group_id", "op"),
        ),
        ProxySpec(
            "GET",
            "/api/barriers/conflicts",
            guard="platform_reader",
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/barriers/conflicts",
            status_code=201,
            guard=("barriers.manage",),
            body=BarrierConflictBody,
            user_key="actor",
        ),
        ProxySpec(
            "DELETE",
            "/api/barriers/conflicts",
            guard=("barriers.manage",),
            user_key="actor",
            query={"barrier_a": (str, ...), "barrier_b": (str, ...)},
        ),
    ],
)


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
