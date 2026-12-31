from __future__ import annotations

from typing import Any
from urllib.parse import quote

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.deps import _require_active_user, _space_for, svc
from edge_api.routes.scenarios.router import _CALC_ID_RE, _PROMO_ID_RE, _require_user_authoring, router
from edge_api.routes.scenarios.schemas import (
    CreateLibraryCalculatorBody,
    CreatePromotionBody,
    PromotionCancelBody,
    PromotionDecisionBody,
    SaveLibraryVersionBody,
)


@router.post("/api/calculators", status_code=201)
async def create_library_calculator(
    body: CreateLibraryCalculatorBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _require_active_user(user)
    await _require_user_authoring(user)
    return await svc.core(
        "POST", "/v1/calculators", json={**body.model_dump(exclude_none=True), "actor": user}
    )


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
    await _require_user_authoring(
        user, space_id=body.target_space_id if body.target_scope == "space" else None
    )
    res = await svc.core(
        "POST",
        f"/v1/calculators/{quote(calc_id, safe='')}/promotions",
        json={**body.model_dump(exclude_none=True), "actor": user},
    )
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
    res = await svc.core(
        "POST", f"/v1/calculator-promotions/{quote(request_id, safe='')}/decide", json=payload
    )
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
    return res
