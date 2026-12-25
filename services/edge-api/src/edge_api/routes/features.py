"""Feature flag API, Temporal workflow orchestration bridge, and precise FastAPI route guards."""

from __future__ import annotations

import time
from datetime import datetime
from typing import Any, Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection

from ..auth import current_user
from ..clients import Upstream
from ..deps import _require_active_user, _space_for, svc

router = APIRouter()

# Short-TTL cache for edge route-guard lookups; immediately invalidated on any local write or WS feature event.
_CACHE_TTL_SECONDS = 2.0
_CACHE: dict[tuple[str, str], tuple[float, dict[str, bool]]] = {}


def invalidate_feature_cache() -> None:
    _CACHE.clear()


async def effective_features_for(user: str, space_id: str | None = None) -> dict[str, bool]:
    key = (user, space_id or "")
    now = time.monotonic()
    hit = _CACHE.get(key)
    if hit and hit[0] > now:
        return hit[1]
    params: dict[str, str] = {"principal_id": user}
    if space_id:
        params["space_id"] = space_id
    res = await svc.core("GET", "/v1/features/effective", params=params)
    feats = dict(res.get("features") or {})
    if len(_CACHE) > 2048:
        _CACHE.clear()
    _CACHE[key] = (now + _CACHE_TTL_SECONDS, feats)
    return feats


async def _verified_space_id(conn: HTTPConnection, user: str) -> str | None:
    """Only trust space_id from the route path (never query string — M1) and verify membership."""
    raw = conn.path_params.get("space_id")
    if not raw:
        return None
    space_id = str(raw)
    await _space_for(space_id, user)
    return space_id


def require_feature(feature_key: str):
    """FastAPI dependency for dedicated HTTP feature routers (skips WebSocket so handlers close with 4403 cleanly)."""

    async def _guard(conn: HTTPConnection) -> None:
        if conn.scope.get("type") == "websocket":
            return
        user = await current_user(conn)  # type: ignore[arg-type]
        space_id = await _verified_space_id(conn, user)
        feats = await effective_features_for(user, space_id=space_id)
        if not feats.get(feature_key, True):
            raise HTTPException(403, f"Feature {feature_key!r} is disabled")

    return _guard


def _feature_for_mixed_path(path: str) -> str | None:
    """Precise path-to-feature mapping that NEVER gates baseline chat or baseline room-file routes (C1, H1)."""
    # Unauthenticated external webhooks:
    if path.startswith(("/api/events/ingest/", "/api/bridges/")):
        return None
    # Diff viewer (check before baseline `/files` shortcut so `/diff/files` is properly gated):
    if "/diff/files" in path or "/diff/artifacts" in path or path.endswith("/diff"):
        return "diff_viewer"
    # Always-on baseline chat & room-file endpoints:
    if path.endswith(("/send", "/address")) or ("/messages/" in path and not path.endswith("/verification")):
        return None
    if "/files" in path and not path.endswith("/from-source"):
        return None

    # Data rooms (grids & question sets — NOT room files!)
    if path.startswith(("/api/grids", "/api/question-sets")) or path.endswith("/grids"):
        return "data_rooms"

    # Document co-review (comments, blocks, tracked changes, reviews, edits, compare — NOT chat /send!)
    if (
        "/comments" in path
        or "/reviews" in path
        or path.endswith(("/blocks", "/tracked-changes", "/tracked-changes/settle", "/source-documents", "/edits", "/compare"))
    ):
        return "document_review"

    # Desk sign-off
    if path.startswith("/api/desk-approvals"):
        return "desk_signoff"

    # Verification & answer checking (including room verification-setting & model-quality)
    if path.startswith(("/api/send-checks", "/api/model-quality")) or path.endswith(
        ("/verification", "/verification-setting", "/workbook-check")
    ):
        return "verification"

    # Autonomous workflows & event bus
    if path.startswith(("/api/workflows", "/api/event-sources", "/api/bus-events")):
        return "automations.workflows"

    # Scheduled playbooks
    if path.startswith(("/api/playbooks", "/api/schedules")) and not path.endswith("/diff"):
        return "automations.playbooks"

    # Daily digest & morning brief
    if path.startswith(("/api/digest", "/api/morning-brief")):
        return "digest"

    # Slack & Teams bridges
    if path.startswith(("/api/channel-bindings", "/api/chat-accounts")):
        return "chat_bridges"

    return None


async def require_feature_by_path(conn: HTTPConnection) -> None:
    """Path-level guard for routers serving a mix of baseline and gated features (C1, H1, M1, M12)."""
    if conn.scope.get("type") == "websocket":
        return
    fkey = _feature_for_mixed_path(conn.url.path)
    if not fkey:
        return
    try:
        user = await current_user(conn)  # type: ignore[arg-type]
    except HTTPException:
        return
    space_id = await _verified_space_id(conn, user)
    feats = await effective_features_for(user, space_id=space_id)
    if not feats.get(fkey, True):
        raise HTTPException(403, f"Feature {fkey!r} is disabled")


# ---------------------------------------------------------------- request models


class FeatureSettingsIn(BaseModel):
    private_room_policy: Literal["acting_user", "intersection"]


class TargetSpecIn(BaseModel):
    kind: Literal["owner", "role", "permission", "group", "user"]
    id: str = ""
    label: str = ""


class ApprovalPolicySpecIn(BaseModel):
    enable_stages: list[TargetSpecIn] = Field(default_factory=list, max_length=4)
    disable_requires_approval: bool = False
    allow_owner_self_approve: bool = True
    reminder_hours: int = Field(default=24, ge=1, le=720)
    ttl_hours: int = Field(default=168, ge=1, le=2160)


class FeatureGovernanceIn(BaseModel):
    owners: list[TargetSpecIn] | None = None
    approval_policy: ApprovalPolicySpecIn | None = None
    private_room_policy: Literal["acting_user", "intersection", "inherit"] | None = None


class FeatureKillIn(BaseModel):
    killed: bool = True
    reason: str = Field(default="", max_length=500)


class FeatureRequestIn(BaseModel):
    feature_key: str = Field(min_length=1, max_length=120)
    action: Literal["enable", "disable", "lift_kill", "set_rule", "remove_rule"]
    scope_kind: Literal["global", "division", "space", "group", "user"] | None = None
    scope_id: str | None = None
    effect: Literal["allow", "deny"] | None = None
    reason: str = Field(default="", max_length=1000)
    scheduled_for: datetime | None = None
    expires_at: datetime | None = None


class FeatureDecisionIn(BaseModel):
    allow: bool
    reason: str = Field(default="", max_length=1000)


class FeatureCancelIn(BaseModel):
    reason: str = Field(default="", max_length=500)


async def _start_temporal_workflow(request_id: str) -> tuple[str | None, str | None]:
    try:
        res = await svc.agents_call("POST", f"/v1/feature-requests/{quote(request_id, safe='')}/start")
        return (str(res.get("workflow_id") or "") or None), None
    except (Upstream, httpx.HTTPError, OSError) as exc:
        return None, f"Temporal workflow could not be started ({exc}); core backstop sweeper remains active."


# ---------------------------------------------------------------- endpoints


@router.get("/api/features")
async def get_my_features(space_id: str | None = None, user: str = Depends(current_user)) -> dict:
    await _require_active_user(user)
    if space_id:
        # M2: Verify space membership before exposing private-room intersection results.
        await _space_for(space_id, user)
    params: dict[str, str] = {"principal_id": user}
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/features/effective", params=params)


@router.get("/api/features/catalog")
async def get_catalog(user: str = Depends(current_user)) -> dict:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/features/catalog", params={"viewer": user})


@router.put("/api/features/settings")
async def update_settings(body: FeatureSettingsIn, user: str = Depends(current_user)) -> dict:
    res = await svc.core(
        "PUT",
        "/v1/features/settings",
        json={"actor": user, "private_room_policy": body.private_room_policy},
    )
    invalidate_feature_cache()
    return res


@router.put("/api/features/{feature_key}/governance")
async def update_governance(
    feature_key: str,
    body: FeatureGovernanceIn,
    user: str = Depends(current_user),
) -> dict:
    payload: dict[str, Any] = {"actor": user, **body.model_dump(exclude_none=True)}
    res = await svc.core(
        "PUT",
        f"/v1/features/{quote(feature_key, safe='')}/governance",
        json=payload,
    )
    invalidate_feature_cache()
    return res


@router.post("/api/features/{feature_key}/kill")
async def kill_feature(
    feature_key: str,
    body: FeatureKillIn,
    user: str = Depends(current_user),
) -> dict:
    res = await svc.core(
        "POST",
        f"/v1/features/{quote(feature_key, safe='')}/kill",
        json={"actor": user, "killed": body.killed, "reason": body.reason},
    )
    invalidate_feature_cache()
    if res.get("needs_workflow") and isinstance(res.get("request"), dict):
        rid = res["request"].get("request_id")
        if rid:
            wf_id, warn = await _start_temporal_workflow(str(rid))
            if wf_id:
                res["request"]["workflow_id"] = wf_id
            elif warn:
                res["workflow_warning"] = warn
    return res


@router.get("/api/feature-requests/count")
async def pending_request_count(user: str = Depends(current_user)) -> dict:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/feature-requests/count", params={"viewer": user})


@router.get("/api/feature-requests")
async def list_requests(
    status: str | None = None,
    actionable_only: bool = False,
    user: str = Depends(current_user),
) -> list[dict]:
    await _require_active_user(user)
    params: dict[str, Any] = {"viewer": user}
    if status:
        params["status"] = status
    if actionable_only:
        params["actionable_only"] = "true"
    return await svc.core("GET", "/v1/feature-requests", params=params)


@router.post("/api/feature-requests", status_code=201)
async def create_request(body: FeatureRequestIn, user: str = Depends(current_user)) -> dict:
    payload: dict[str, Any] = {"actor": user, **body.model_dump(mode="json", exclude_none=True)}
    res = await svc.core("POST", "/v1/feature-requests", json=payload)
    if res.get("applied"):
        invalidate_feature_cache()
    if res.get("needs_workflow") and isinstance(res.get("request"), dict):
        rid = res["request"].get("request_id")
        if rid:
            wf_id, warn = await _start_temporal_workflow(str(rid))
            if wf_id:
                res["request"]["workflow_id"] = wf_id
            elif warn:
                res["workflow_warning"] = warn
    return res


@router.post("/api/feature-requests/{request_id}/decide")
async def decide_request(
    request_id: str,
    body: FeatureDecisionIn,
    user: str = Depends(current_user),
) -> dict:
    # M7: Core already applies synchronously inside /decide when nothing is scheduled for the future.
    res = await svc.core(
        "POST",
        f"/v1/feature-requests/{quote(request_id, safe='')}/decide",
        json={"principal_id": user, "allow": body.allow, "reason": body.reason},
    )
    req_obj = res.get("request") or {}
    if res.get("applied") or req_obj.get("status") in ("approved", "applied"):
        invalidate_feature_cache()
    if req_obj.get("workflow_id"):
        try:
            await svc.agents_call(
                "POST",
                f"/v1/feature-requests/{quote(request_id, safe='')}/signal",
                json={"decided_by": user},
            )
        except (Upstream, httpx.HTTPError, OSError) as exc:
            res["workflow_warning"] = f"Temporal signal delivery failed ({exc}); decision is already persisted."
    return res


@router.post("/api/feature-requests/{request_id}/cancel")
async def cancel_request(
    request_id: str,
    body: FeatureCancelIn,
    user: str = Depends(current_user),
) -> dict:
    res = await svc.core(
        "POST",
        f"/v1/feature-requests/{quote(request_id, safe='')}/cancel",
        json={"actor": user, "reason": body.reason},
    )
    if res.get("workflow_id"):
        try:
            await svc.agents_call("POST", f"/v1/feature-requests/{quote(request_id, safe='')}/cancel")
        except (Upstream, httpx.HTTPError, OSError):
            pass
    return res
