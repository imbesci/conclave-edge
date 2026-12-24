"""Scenario models: templates, room calculators, version saves, and Excel export with live formulas."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from ..auth import current_user
from ..clients import Upstream
from ..deps import _ART_ID_RE, _require_active_user, _space_for, svc
from ..generated import export_workbook_response
from ..scenario_workbook import render

router = APIRouter()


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
    payload = {
        "saved_by": user,
        **body.model_dump(exclude_none=True),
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
