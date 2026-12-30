"""Feature flag API and precise FastAPI route guards."""

from __future__ import annotations

import time
from datetime import datetime
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection

from ..auth import current_user
from ..deps import _space_for, svc
from ..proxy import ProxySpec, register_proxy_routes

router = APIRouter()

_CACHE_TTL_SECONDS = 5.0
_CACHE: dict[tuple[str, str], tuple[float, dict[str, bool], frozenset[str]]] = {}
_CACHE_GEN = 0


def invalidate_feature_cache() -> None:
    global _CACHE_GEN
    _CACHE_GEN += 1
    _CACHE.clear()


async def _effective_with_pilots(user: str, space_id: str | None = None) -> tuple[dict[str, bool], frozenset[str]]:
    key = (user, space_id or "")
    now = time.monotonic()
    hit = _CACHE.get(key)
    if hit and hit[0] > now:
        return hit[1], hit[2]
    gen = _CACHE_GEN
    params: dict[str, str] = {"principal_id": user}
    if space_id:
        params["space_id"] = space_id
    res = await svc.core("GET", "/v1/features/effective", params=params)
    feats = dict(res.get("features") or {})
    pilots = frozenset(str(k) for k in (res.get("scoped_pilots") or []))
    if gen == _CACHE_GEN:
        if len(_CACHE) > 2048:
            _CACHE.clear()
        _CACHE[key] = (time.monotonic() + _CACHE_TTL_SECONDS, feats, pilots)
    return feats, pilots


async def effective_features_for(user: str, space_id: str | None = None) -> dict[str, bool]:
    feats, _pilots = await _effective_with_pilots(user, space_id=space_id)
    return feats


async def _verified_space_id(conn: HTTPConnection, user: str) -> str | None:
    """Only trust space_id from the route path (never query string — M1) and verify membership."""
    raw = conn.path_params.get("space_id")
    if not raw:
        return None
    space_id = str(raw)
    await _space_for(space_id, user)
    return space_id


_CORE_SPACE_ENFORCED_ID_PREFIXES = (
    "/api/grids/",
    "/api/scenarios/",
    "/api/diagrams/",
    "/api/monitors/",
    "/api/workflows/",
    "/api/playbooks/",
    "/api/messages/",
    "/api/artifacts/",
    "/api/releases/",
)


def _may_defer_pilot_to_core(conn: HTTPConnection, feature_key: str, pilots: frozenset[str]) -> bool:
    """Only defer to core for routes where core enforces space-scoped `is_feature_enabled` (High #7)."""
    if feature_key not in pilots:
        return False
    path = conn.url.path
    if feature_key == "redacted_releases" and path == "/api/releases":
        return True
    params = conn.path_params or {}
    if "space_id" in params or not params:
        return False
    return path.startswith(_CORE_SPACE_ENFORCED_ID_PREFIXES)


def require_feature(feature_key: str):
    """FastAPI dependency for dedicated HTTP feature routers (skips WebSocket so handlers close with 4403 cleanly)."""

    async def _guard(conn: HTTPConnection) -> None:
        if conn.scope.get("type") == "websocket":
            return
        user = await current_user(conn)  # type: ignore[arg-type]
        space_id = await _verified_space_id(conn, user)
        eff, pilots = await _effective_with_pilots(user, space_id=space_id)
        if not eff.get(feature_key, True):
            if space_id is None and _may_defer_pilot_to_core(conn, feature_key, pilots):
                return  # Verified room/division pilot exists — defer exact space-scoped enforcement to core.
            raise HTTPException(403, f"Feature {feature_key!r} is disabled")

    return _guard


def _feature_for_mixed_path(path: str) -> str | None:
    """Precise path-to-feature mapping that NEVER gates baseline chat or baseline room-file routes (C1, H1)."""
    if path.startswith(("/api/events/ingest/", "/api/bridges/")):
        return None
    if "/diff/files" in path or "/diff/artifacts" in path or path.endswith("/diff"):
        return None
    if path.endswith(("/send", "/address")) or ("/messages/" in path and not path.endswith("/verification")):
        return None
    if path.endswith("/scanned-pages"):
        return "ocr_scans"
    if "/files" in path and not path.endswith("/from-source"):
        return None
    if path.endswith("/python-session/reset"):
        return "sandbox_python"
    if path.startswith(("/api/grids", "/api/question-sets")) or path.endswith("/grids"):
        return "data_rooms"
    if path.endswith(("/edits", "/versions")) and "/artifacts/" in path:
        return "in_browser_editing"
    if (
        "/comments" in path
        or "/reviews" in path
        or path.endswith(("/blocks", "/tracked-changes", "/tracked-changes/settle", "/source-documents"))
    ):
        return "document_review"
    if path.startswith("/api/desk-approvals"):
        return "desk_signoff"
    if path.startswith("/api/releases"):
        return "redacted_releases"
    if path.startswith(("/api/memories", "/api/memory-shares", "/api/memory-change-requests")) or (
        "/memories" in path and not path.endswith("/memories/sourced")
    ):
        return "memory"
    if path.startswith("/api/skills") or path.endswith("/skills/resolve"):
        return "skills"
    if path.startswith(("/api/send-checks", "/api/model-quality")) or path.endswith(
        ("/verification", "/verification-setting", "/workbook-check")
    ):
        return "verification"
    if path.startswith(("/api/workflows", "/api/event-sources", "/api/bus-events")):
        return "workflows"
    if path.startswith(("/api/playbooks", "/api/schedules")) and not path.endswith("/diff"):
        return "playbooks"
    if path.startswith(("/api/digest", "/api/morning-brief")):
        return "digest"
    if path.startswith(("/api/channel-bindings", "/api/chat-accounts")):
        return "microsoft_teams"
    if path.startswith("/api/push-subscriptions"):
        return "external_notifications"
    return None


async def require_feature_by_path(conn: HTTPConnection) -> None:
    """Path-level guard for routers serving a mix of baseline and gated features (C1, H1, M1, M12)."""
    if conn.scope.get("type") == "websocket":
        return
    path = conn.url.path
    # `/compare` serves both co-review and the direct editor's conflict dialog; allow if either is enabled.
    if path.endswith("/compare") and "/artifacts/" in path:
        try:
            user = await current_user(conn)  # type: ignore[arg-type]
        except HTTPException:
            return
        space_id = await _verified_space_id(conn, user)
        eff, _pilots = await _effective_with_pilots(user, space_id=space_id)
        if not eff.get("document_review", True) and not eff.get("in_browser_editing", True):
            raise HTTPException(403, "Feature 'document_review' is disabled")
        return
    # GET `/verification` also carries desk sign-off approvals & eligibility, so allow when `desk_signoff` is on (H8).
    if path.endswith("/verification") and conn.scope.get("method") == "GET":
        try:
            user = await current_user(conn)  # type: ignore[arg-type]
        except HTTPException:
            return
        space_id = await _verified_space_id(conn, user)
        eff, pilots = await _effective_with_pilots(user, space_id=space_id)
        if eff.get("verification", True) or eff.get("desk_signoff", True):
            return
        if space_id is None and (
            _may_defer_pilot_to_core(conn, "verification", pilots)
            or _may_defer_pilot_to_core(conn, "desk_signoff", pilots)
        ):
            return
        raise HTTPException(403, "Feature 'verification' is disabled")
    fkey = _feature_for_mixed_path(path)
    if not fkey:
        return
    try:
        user = await current_user(conn)  # type: ignore[arg-type]
    except HTTPException:
        return
    space_id = await _verified_space_id(conn, user)
    eff, pilots = await _effective_with_pilots(user, space_id=space_id)
    if not eff.get(fkey, True):
        if space_id is None and _may_defer_pilot_to_core(conn, fkey, pilots):
            return
        raise HTTPException(403, f"Feature {fkey!r} is disabled")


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


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/features",
            core_path="/v1/features/effective",
            guard="active",
            space_in_query=True,
            user_key="principal_id",
            query={"space_id": (str | None, None)},
            omit_falsy=("space_id",),
        ),
        ProxySpec("GET", "/api/features/catalog", guard="active", user_key="viewer"),
        ProxySpec(
            "PUT",
            "/api/features/settings",
            body=FeatureSettingsIn,
            user_key="actor",
            after=lambda _res: invalidate_feature_cache(),
        ),
        ProxySpec(
            "PUT",
            "/api/features/{feature_key}/governance",
            body=FeatureGovernanceIn,
            exclude_none=True,
            user_key="actor",
            after=lambda _res: invalidate_feature_cache(),
        ),
        ProxySpec("GET", "/api/feature-requests/count", guard="active", user_key="viewer"),
        ProxySpec(
            "GET",
            "/api/feature-requests",
            guard="active",
            user_key="viewer",
            query={"status": (str | None, None), "actionable_only": (bool, False)},
            omit_falsy=("status", "actionable_only"),
            bool_as_str=True,
            response_model=list[dict],
        ),
    ],
)


@router.post("/api/features/{feature_key}/kill")
async def kill_feature(feature_key: str, body: FeatureKillIn, user: str = Depends(current_user)) -> dict:
    res = await svc.core(
        "POST",
        f"/v1/features/{quote(feature_key, safe='')}/kill",
        json={"actor": user, "killed": body.killed, "reason": body.reason},
    )
    invalidate_feature_cache()
    return res


@router.post("/api/feature-requests", status_code=201)
async def create_request(body: FeatureRequestIn, user: str = Depends(current_user)) -> dict:
    res = await svc.core(
        "POST",
        "/v1/feature-requests",
        json={"actor": user, **body.model_dump(mode="json", exclude_none=True)},
    )
    if res.get("applied"):
        invalidate_feature_cache()
    return res


@router.post("/api/feature-requests/{request_id}/decide")
async def decide_request(
    request_id: str, body: FeatureDecisionIn, user: str = Depends(current_user)
) -> dict:
    res = await svc.core(
        "POST",
        f"/v1/feature-requests/{quote(request_id, safe='')}/decide",
        json={"principal_id": user, "allow": body.allow, "reason": body.reason},
    )
    req_obj = res.get("request") or {}
    if res.get("applied") or req_obj.get("status") in ("approved", "applied"):
        invalidate_feature_cache()
    return res


@router.post("/api/feature-requests/{request_id}/cancel")
async def cancel_request(
    request_id: str, body: FeatureCancelIn, user: str = Depends(current_user)
) -> dict:
    res = await svc.core(
        "POST",
        f"/v1/feature-requests/{quote(request_id, safe='')}/cancel",
        json={"actor": user, "reason": body.reason},
    )
    return res
