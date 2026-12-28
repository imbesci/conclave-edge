"""Scenario models & governed Calculator Library APIs: templates, room calculators, personal/shared library,
Temporal promotion approvals, validation, and live-formula Excel export."""

from __future__ import annotations

import asyncio
import re
from typing import Any, Literal
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from ..auth import current_user
from ..clients import Upstream
from ..deps import _ART_ID_RE, _require_active_user, _space_for, svc
from ..generated import export_workbook_response
from ..proxy import ProxySpec, register_proxy_routes
from ..scenario_workbook import render
from .diagrams import list_my_space_resources
from .features import effective_features_for

router = APIRouter()

_CALC_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{3,80}$")
_PROMO_ID_RE = re.compile(r"^cpr_[a-zA-Z0-9_-]{4,64}$")
_SCEN_CHK = {"scenario_id": (_ART_ID_RE, 404, "calculator not found")}
_CALC_CHK = {"calc_id": (_CALC_ID_RE, 404, "calculator not found")}
_PROMO_CHK = {"request_id": (_PROMO_ID_RE, 404, "promotion request not found")}


async def _require_user_authoring(user: str, space_id: str | None = None) -> None:
    if not (await effective_features_for(user, space_id=space_id)).get("calculators.user_authoring", True):
        raise HTTPException(403, "User-created calculators are disabled by feature flag policy.")


async def _agents_wf(action: str, request_id: str, json_body: dict | None = None) -> tuple[dict | None, str | None]:
    try:
        res = await svc.agents_call(
            "POST",
            f"/v1/calculator-promotions/{quote(request_id, safe='')}/{action}",
            **({"json": json_body} if json_body is not None else {}),
        )
        return res, None
    except (Upstream, httpx.HTTPError, OSError) as exc:
        return None, str(exc)


class CreateScenarioBody(BaseModel):
    template_id: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=160)
    document: dict[str, Any] | None = None
    post_message: bool = True


class SaveScenarioVersionBody(BaseModel):
    document: dict[str, Any] | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    defaults: dict[str, Any] | None = None
    cases: list[dict[str, Any]] | None = None
    note: str = Field(default="", max_length=500)
    post_message: bool = False
    base_version: int | None = Field(default=None, ge=1)
    overwrite_newer: bool = False


class ExportExcelBody(BaseModel):
    values: dict[str, Any] = Field(default_factory=dict)
    note: str = Field(default="", max_length=500)
    post_message: bool = True


class CreateLibraryCalculatorBody(BaseModel):
    slug: str | None = Field(default=None, max_length=48)
    title: str | None = Field(default=None, max_length=160)
    description: str = Field(default="", max_length=1000)
    when_to_use: str = Field(default="", max_length=400)
    category: str = Field(default="Custom", max_length=60)
    tags: list[str] = Field(default_factory=list, max_length=12)
    document: dict[str, Any] | None = None
    from_calc_id: str | None = Field(default=None, max_length=120)
    from_scenario_id: str | None = Field(default=None, max_length=120)
    test_cases: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    change_note: str = Field(default="Initial version", max_length=500)
    agent_discoverable: bool = False


class PatchLibraryCalculatorBody(BaseModel):
    slug: str | None = Field(default=None, max_length=48)
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    agent_discoverable: bool | None = None
    required_for: list[str] | None = Field(default=None, max_length=10)
    status: Literal["active", "deprecated", "archived"] | None = None


class SaveLibraryVersionBody(BaseModel):
    document: dict[str, Any]
    test_cases: list[dict[str, Any]] | None = Field(default=None, max_length=20)
    change_note: str = Field(default="", max_length=500)
    slug: str | None = Field(default=None, max_length=48)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    agent_discoverable: bool | None = None


class ValidateCalculatorBody(BaseModel):
    document: dict[str, Any]
    test_cases: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


class InstantiateCalculatorBody(BaseModel):
    space_id: str = Field(min_length=1, max_length=120)
    title: str | None = Field(default=None, max_length=160)
    post_message: bool = True


class CreatePromotionBody(BaseModel):
    request_kind: Literal["publish", "update", "enable_discovery"] = "publish"
    target_scope: Literal["space", "group", "division", "global"]
    target_space_id: str | None = Field(default=None, max_length=120)
    target_group_id: str | None = Field(default=None, max_length=120)
    target_division_id: str | None = Field(default=None, max_length=120)
    target_slug: str | None = Field(default=None, max_length=48)
    target_calc_id: str | None = Field(default=None, max_length=120)
    desired_agent_discoverable: bool = False
    desired_required_for: list[str] | None = Field(default=None, max_length=10)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    rationale: str = Field(default="", max_length=1000)


class PromotionDecisionBody(BaseModel):
    allow: bool
    reason: str = Field(default="", max_length=1000)
    reviewed_sha256: str | None = Field(default=None, max_length=128)


class PromotionCancelBody(BaseModel):
    reason: str = Field(default="", max_length=500)


class ApprovalPolicyStageBody(BaseModel):
    kind: Literal["role", "permission", "group", "user", "room_peer"]
    id: str = ""
    label: str = ""


class UpdateApprovalPolicyBody(BaseModel):
    division_id: str | None = Field(default=None, max_length=120)
    stages: list[ApprovalPolicyStageBody] = Field(min_length=1, max_length=4)
    allow_self_approve: bool = False
    reminder_hours: int = Field(default=24, ge=1, le=720)
    ttl_hours: int = Field(default=168, ge=1, le=2160)


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/scenarios/templates", guard="active", response_model=list[dict[str, Any]]),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/scenarios",
            guard="space",
            user_key="viewer",
            query={"q": (str | None, None), "limit": (int, 50)},
            query_clamp={"limit": (1, 100)},
            omit_falsy=("q",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec("GET", "/api/scenarios/{scenario_id}", id_checks=_SCEN_CHK, user_key="viewer"),
        ProxySpec(
            "GET",
            "/api/calculators",
            guard="active",
            user_key="viewer",
            query={
                "scope": (str | None, None),
                "q": (str | None, None),
                "agent_discoverable": (bool | None, None),
                "include_archived": (bool, False),
            },
            omit_falsy=("scope", "q", "include_archived"),
            bool_as_str=True,
        ),
        ProxySpec("GET", "/api/calculators/targets", guard="active", user_key="viewer"),
        ProxySpec("POST", "/api/calculators/validate", guard="active", body=ValidateCalculatorBody, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/calculators/approval-policies",
            guard="active",
            user_key="viewer",
            response_model=list[dict[str, Any]],
        ),
        ProxySpec(
            "PUT",
            "/api/calculators/approval-policies/{target_scope}",
            guard="active",
            path_types={"target_scope": Literal["space", "group", "division", "global"]},
            body=UpdateApprovalPolicyBody,
            user_key="actor",
        ),
        ProxySpec("GET", "/api/calculators/{calc_id}", guard="active", id_checks=_CALC_CHK, user_key="viewer"),
        ProxySpec(
            "PATCH",
            "/api/calculators/{calc_id}",
            guard="active",
            id_checks=_CALC_CHK,
            body=PatchLibraryCalculatorBody,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec("DELETE", "/api/calculators/{calc_id}", guard="active", id_checks=_CALC_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/calculators/{calc_id}/instantiate",
            status_code=201,
            id_checks=_CALC_CHK,
            body=InstantiateCalculatorBody,
            exclude_none=True,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/calculator-promotions/count",
            core_path="/v1/calculator-promotions/pending-count",
            guard="active",
            user_key="viewer",
            response_model=dict[str, int],
        ),
        ProxySpec(
            "GET",
            "/api/calculator-promotions",
            guard="active",
            user_key="viewer",
            query={"status": (str | None, None)},
            omit_falsy=("status",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec("GET", "/api/calculator-promotions/{request_id}", guard="active", id_checks=_PROMO_CHK, user_key="viewer"),
    ],
)


@router.get("/api/scenarios")
async def list_my_scenarios(
    q: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    """List calculators across every active room the signed-in person belongs to."""
    return await list_my_space_resources("scenarios", user, q=q, limit=limit)


@router.post("/api/spaces/{space_id}/scenarios", status_code=201)
async def create_scenario(
    space_id: str,
    body: CreateScenarioBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _space_for(space_id, user)
    if body.document is not None:
        await _require_user_authoring(user, space_id=space_id)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/scenarios",
        json={**body.model_dump(exclude_none=True), "created_by": user},
    )


@router.post("/api/scenarios/{scenario_id}/versions", status_code=201)
async def save_scenario_version(
    scenario_id: str,
    body: SaveScenarioVersionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _ART_ID_RE.fullmatch(scenario_id):
        raise HTTPException(404, "calculator not found")
    if body.document is not None:
        await _require_user_authoring(user)
    return await svc.core(
        "POST",
        f"/v1/scenarios/{scenario_id}/versions",
        json={**body.model_dump(exclude_none=True), "saved_by": user},
    )


@router.post("/api/scenarios/{scenario_id}/export-excel")
async def export_scenario_excel(
    scenario_id: str,
    body: ExportExcelBody | None = None,
    save: bool = True,
    user: str = Depends(current_user),
) -> Response:
    """Build a live-formula .xlsx workbook, save it to the room when permitted, and always return it as a download."""
    if not _ART_ID_RE.fullmatch(scenario_id):
        raise HTTPException(404, "calculator not found")
    req_body = body or ExportExcelBody()
    planned = await svc.core(
        "POST",
        f"/v1/scenarios/{scenario_id}/workbook-plan",
        json={"viewer": user, "values": req_body.values},
    )
    data = await asyncio.to_thread(render, planned["plan"])
    return await export_workbook_response(
        filename=planned["filename"],
        data=data,
        space_id=planned["space_id"],
        epoch=int(planned["epoch"]),
        save=save,
        can_save=bool(planned.get("can_save", True)),
        save_reason=str(planned.get("save_reason") or ""),
        save_path=f"/v1/scenarios/{scenario_id}/export-excel",
        save_body={
            "saved_by": user,
            "note": req_body.note,
            "post_message": req_body.post_message,
            "export_id": planned.get("export_id"),
        },
    )


@router.post("/api/calculators", status_code=201)
async def create_library_calculator(
    body: CreateLibraryCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    await _require_user_authoring(user)
    return await svc.core("POST", "/v1/calculators", json={**body.model_dump(exclude_none=True), "actor": user})


@router.post("/api/calculators/{calc_id}/versions", status_code=201)
async def save_library_calculator_version(
    calc_id: str,
    body: SaveLibraryVersionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.fullmatch(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    await _require_user_authoring(user)
    return await svc.core(
        "POST",
        f"/v1/calculators/{quote(calc_id, safe='')}/versions",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )


@router.post("/api/calculators/{calc_id}/promotions", status_code=201)
async def create_calculator_promotion(
    calc_id: str,
    body: CreatePromotionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.fullmatch(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    if body.target_scope == "space" and body.target_space_id:
        await _space_for(body.target_space_id, user)
    await _require_user_authoring(user, space_id=body.target_space_id if body.target_scope == "space" else None)
    res = await svc.core(
        "POST",
        f"/v1/calculators/{quote(calc_id, safe='')}/promotions",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )
    if res.get("needs_workflow") and res.get("request", {}).get("request_id"):
        wf_res, wf_err = await _agents_wf("start", res["request"]["request_id"])
        wf_id = str((wf_res or {}).get("workflow_id") or "") or None
        if wf_id:
            res["workflow_id"] = wf_id
            res["request"]["workflow_id"] = wf_id
        elif wf_err:
            res["workflow_warning"] = f"Promotion recorded; Temporal workflow start deferred: {wf_err}"
    return res


@router.post("/api/calculator-promotions/{request_id}/decide")
async def decide_calculator_promotion(
    request_id: str,
    body: PromotionDecisionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _PROMO_ID_RE.fullmatch(request_id):
        raise HTTPException(404, "promotion request not found")
    await _require_active_user(user)
    payload: dict[str, Any] = {**body.model_dump(exclude_none=True), "principal_id": user}
    res = await svc.core("POST", f"/v1/calculator-promotions/{quote(request_id, safe='')}/decide", json=payload)
    await _agents_wf("signal", request_id, {"decided_by": user})
    return res


@router.post("/api/calculator-promotions/{request_id}/cancel")
async def cancel_calculator_promotion(
    request_id: str,
    body: PromotionCancelBody | None = None,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _PROMO_ID_RE.fullmatch(request_id):
        raise HTTPException(404, "promotion request not found")
    await _require_active_user(user)
    req_body = body or PromotionCancelBody()
    res = await svc.core(
        "POST",
        f"/v1/calculator-promotions/{quote(request_id, safe='')}/cancel",
        json={"actor": user, "reason": req_body.reason},
    )
    await _agents_wf("cancel", request_id)
    return res
