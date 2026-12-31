from __future__ import annotations

import asyncio
from typing import Any

from fastapi import Depends, HTTPException, Response

from edge_api.auth.current import current_user
from edge_api.deps import _ART_ID_RE, _space_for, svc
from edge_api.office.scenario_workbook import render
from edge_api.routes.diagrams.listing import list_my_space_resources
from edge_api.routes.scenarios.router import _require_user_authoring, router
from edge_api.routes.scenarios.schemas import CreateScenarioBody, ExportExcelBody, SaveScenarioVersionBody
from edge_api.uploads.storing import export_workbook_response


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
