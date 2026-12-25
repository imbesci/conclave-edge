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
from ..scenario_workbook import render
from .features import effective_features_for

router = APIRouter()

_CALC_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{3,80}$")
_PROMO_ID_RE = re.compile(r"^cpr_[a-zA-Z0-9_-]{4,64}$")


async def _require_user_authoring(user: str, space_id: str | None = None) -> None:
    feats = await effective_features_for(user, space_id=space_id)
    if not feats.get("calculators.user_authoring", True):
        raise HTTPException(403, "User-created calculators are disabled by feature flag policy.")


async def _start_promotion_workflow(request_id: str) -> tuple[str | None, str | None]:
    try:
        res = await svc.agents_call("POST", f"/v1/calculator-promotions/{quote(request_id, safe='')}/start")
        return (str(res.get("workflow_id") or "") or None), None
    except (Upstream, httpx.HTTPError, OSError) as exc:
        return None, str(exc)


async def _signal_promotion_workflow(request_id: str, decided_by: str) -> None:
    try:
        await svc.agents_call(
            "POST",
            f"/v1/calculator-promotions/{quote(request_id, safe='')}/signal",
            json={"decided_by": decided_by},
        )
    except (Upstream, httpx.HTTPError, OSError):
        pass


async def _cancel_promotion_workflow(request_id: str) -> None:
    try:
        await svc.agents_call("POST", f"/v1/calculator-promotions/{quote(request_id, safe='')}/cancel")
    except (Upstream, httpx.HTTPError, OSError):
        pass


# ---------------------------------------------------------------- room scenario models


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


# ---------------------------------------------------------------- library & promotion models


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


# ---------------------------------------------------------------- room scenario routes


@router.get("/api/scenarios/templates")
async def list_templates(user: str = Depends(current_user)) -> list[dict[str, Any]]:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/scenarios/templates")


@router.get("/api/scenarios")
async def list_my_scenarios(
    q: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    """List calculators across every active room the signed-in person belongs to."""
    bounded = max(1, min(limit, 200))
    spaces = await svc.core("GET", "/v1/spaces", params={"principal_id": user})
    member_spaces = [s for s in spaces if s.get("member") and not s.get("archived_at")]

    async def _fetch(space_id: str) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"viewer": user, "limit": 50}
        if q:
            params["q"] = q
        try:
            return await svc.core("GET", f"/v1/spaces/{space_id}/scenarios", params=params)
        except Upstream:
            return []

    batches = await asyncio.gather(*(_fetch(s["space_id"]) for s in member_spaces))
    merged = [item for batch in batches for item in batch]
    merged.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return merged[:bounded]


@router.get("/api/spaces/{space_id}/scenarios")
async def list_space_scenarios(
    space_id: str,
    q: str | None = None,
    limit: int = 50,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    await _space_for(space_id, user)
    params: dict[str, Any] = {"viewer": user, "limit": max(1, min(limit, 100))}
    if q:
        params["q"] = q
    return await svc.core("GET", f"/v1/spaces/{space_id}/scenarios", params=params)


@router.post("/api/spaces/{space_id}/scenarios", status_code=201)
async def create_scenario(
    space_id: str,
    body: CreateScenarioBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _space_for(space_id, user)
    if body.document is not None:
        await _require_user_authoring(user, space_id=space_id)
    payload: dict[str, Any] = {"created_by": user, "post_message": body.post_message}
    if body.template_id is not None:
        payload["template_id"] = body.template_id
    if body.title is not None:
        payload["title"] = body.title
    if body.document is not None:
        payload["document"] = body.document
    return await svc.core("POST", f"/v1/spaces/{space_id}/scenarios", json=payload)


@router.get("/api/scenarios/{scenario_id}")
async def get_scenario(scenario_id: str, user: str = Depends(current_user)) -> dict[str, Any]:
    if not _ART_ID_RE.match(scenario_id):
        raise HTTPException(404, "calculator not found")
    return await svc.core("GET", f"/v1/scenarios/{scenario_id}", params={"viewer": user})


@router.post("/api/scenarios/{scenario_id}/versions", status_code=201)
async def save_scenario_version(
    scenario_id: str,
    body: SaveScenarioVersionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _ART_ID_RE.match(scenario_id):
        raise HTTPException(404, "calculator not found")
    if body.document is not None:
        await _require_user_authoring(user)
    payload = {
        **body.model_dump(exclude_none=True),
        "saved_by": user,
    }
    return await svc.core("POST", f"/v1/scenarios/{scenario_id}/versions", json=payload)


@router.post("/api/scenarios/{scenario_id}/export-excel")
async def export_scenario_excel(
    scenario_id: str,
    body: ExportExcelBody | None = None,
    save: bool = True,
    user: str = Depends(current_user),
) -> Response:
    """Build a live-formula .xlsx workbook, save it to the room when permitted, and always return it as a download."""
    if not _ART_ID_RE.match(scenario_id):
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


# ---------------------------------------------------------------- governed calculator library routes


@router.get("/api/calculators")
async def list_library_calculators(
    scope: str | None = None,
    q: str | None = None,
    agent_discoverable: bool | None = None,
    include_archived: bool = False,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    params: dict[str, Any] = {"viewer": user}
    if scope:
        params["scope"] = scope
    if q:
        params["q"] = q
    if agent_discoverable is not None:
        params["agent_discoverable"] = "true" if agent_discoverable else "false"
    if include_archived:
        params["include_archived"] = "true"
    return await svc.core("GET", "/v1/calculators", params=params)


@router.get("/api/calculators/targets")
async def list_calculator_targets(user: str = Depends(current_user)) -> dict[str, Any]:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/calculators/targets", params={"viewer": user})


@router.post("/api/calculators/validate")
async def validate_library_calculator(
    body: ValidateCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    return await svc.core(
        "POST",
        "/v1/calculators/validate",
        json={"document": body.document, "test_cases": body.test_cases, "actor": user},
    )


@router.post("/api/calculators", status_code=201)
async def create_library_calculator(
    body: CreateLibraryCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    await _require_user_authoring(user)
    return await svc.core(
        "POST",
        "/v1/calculators",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )


@router.get("/api/calculators/approval-policies")
async def list_calculator_approval_policies(user: str = Depends(current_user)) -> list[dict[str, Any]]:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/calculators/approval-policies", params={"viewer": user})


@router.put("/api/calculators/approval-policies/{target_scope}")
async def update_calculator_approval_policy(
    target_scope: Literal["space", "group", "division", "global"],
    body: UpdateApprovalPolicyBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    return await svc.core(
        "PUT",
        f"/v1/calculators/approval-policies/{quote(target_scope, safe='')}",
        json={**body.model_dump(), "actor": user},
    )


@router.get("/api/calculators/{calc_id}")
async def get_library_calculator(calc_id: str, user: str = Depends(current_user)) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    return await svc.core("GET", f"/v1/calculators/{quote(calc_id, safe='')}", params={"viewer": user})


@router.patch("/api/calculators/{calc_id}")
async def patch_library_calculator(
    calc_id: str,
    body: PatchLibraryCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    return await svc.core(
        "PATCH",
        f"/v1/calculators/{quote(calc_id, safe='')}",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )


@router.post("/api/calculators/{calc_id}/versions", status_code=201)
async def save_library_calculator_version(
    calc_id: str,
    body: SaveLibraryVersionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    await _require_user_authoring(user)
    return await svc.core(
        "POST",
        f"/v1/calculators/{quote(calc_id, safe='')}/versions",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )


@router.delete("/api/calculators/{calc_id}")
async def archive_library_calculator(calc_id: str, user: str = Depends(current_user)) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
        raise HTTPException(404, "calculator not found")
    await _require_active_user(user)
    return await svc.core("DELETE", f"/v1/calculators/{quote(calc_id, safe='')}", params={"actor": user})


@router.post("/api/calculators/{calc_id}/instantiate", status_code=201)
async def instantiate_library_calculator(
    calc_id: str,
    body: InstantiateCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
        raise HTTPException(404, "calculator not found")
    await _space_for(body.space_id, user)
    return await svc.core(
        "POST",
        f"/v1/calculators/{quote(calc_id, safe='')}/instantiate",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )


@router.post("/api/calculators/{calc_id}/promotions", status_code=201)
async def create_calculator_promotion(
    calc_id: str,
    body: CreatePromotionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _CALC_ID_RE.match(calc_id):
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
        req_id = res["request"]["request_id"]
        wf_id, wf_err = await _start_promotion_workflow(req_id)
        if wf_id:
            res["workflow_id"] = wf_id
            res["request"]["workflow_id"] = wf_id
        elif wf_err:
            res["workflow_warning"] = f"Promotion recorded; Temporal workflow start deferred: {wf_err}"
    return res


@router.get("/api/calculator-promotions/count")
async def pending_calculator_promotions_count(user: str = Depends(current_user)) -> dict[str, int]:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/calculator-promotions/pending-count", params={"viewer": user})


@router.get("/api/calculator-promotions")
async def list_calculator_promotions(
    status: str | None = None,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    await _require_active_user(user)
    params: dict[str, Any] = {"viewer": user}
    if status:
        params["status"] = status
    return await svc.core("GET", "/v1/calculator-promotions", params=params)


@router.get("/api/calculator-promotions/{request_id}")
async def get_calculator_promotion(
    request_id: str,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _PROMO_ID_RE.match(request_id):
        raise HTTPException(404, "promotion request not found")
    await _require_active_user(user)
    return await svc.core(
        "GET", f"/v1/calculator-promotions/{quote(request_id, safe='')}", params={"viewer": user}
    )


@router.post("/api/calculator-promotions/{request_id}/decide")
async def decide_calculator_promotion(
    request_id: str,
    body: PromotionDecisionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _PROMO_ID_RE.match(request_id):
        raise HTTPException(404, "promotion request not found")
    await _require_active_user(user)
    payload: dict[str, Any] = {"allow": body.allow, "reason": body.reason, "principal_id": user}
    if body.reviewed_sha256 is not None:
        payload["reviewed_sha256"] = body.reviewed_sha256
    res = await svc.core(
        "POST",
        f"/v1/calculator-promotions/{quote(request_id, safe='')}/decide",
        json=payload,
    )
    await _signal_promotion_workflow(request_id, user)
    return res


@router.post("/api/calculator-promotions/{request_id}/cancel")
async def cancel_calculator_promotion(
    request_id: str,
    body: PromotionCancelBody | None = None,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _PROMO_ID_RE.match(request_id):
        raise HTTPException(404, "promotion request not found")
    await _require_active_user(user)
    req_body = body or PromotionCancelBody()
    res = await svc.core(
        "POST",
        f"/v1/calculator-promotions/{quote(request_id, safe='')}/cancel",
        json={"actor": user, "reason": req_body.reason},
    )
    await _cancel_promotion_workflow(request_id)
    return res
