from __future__ import annotations

import asyncio

from fastapi import Depends, HTTPException
from fastapi.responses import Response

from edge_api.auth.current import current_user
from edge_api.deps import svc
from edge_api.office.grid_excel.workbook import build_grid_workbook
from edge_api.routes.grids.id_checks import _GRID_ID_RE
from edge_api.routes.grids.router import router
from edge_api.uploads.names import sanitize_filename
from edge_api.uploads.storing import export_workbook_response


@router.post("/api/grids/{grid_id}/export")
async def export_grid_excel(
    grid_id: str,
    save: bool = True,
    user: str = Depends(current_user),
) -> Response:
    """Export a review grid to Excel with live formulas, saving it to the room through core when permitted."""
    if not _GRID_ID_RE.fullmatch(grid_id):
        raise HTTPException(400, "invalid grid id")
    payload = await svc.core("POST", f"/v1/grids/{grid_id}/export", json={"viewer": user})
    xlsx_bytes = await asyncio.to_thread(build_grid_workbook, payload)
    title = str(payload.get("title") or "").removesuffix(".xlsx").replace("/", "-")
    filename = sanitize_filename(f"{title}.xlsx", "review-grid")
    return await export_workbook_response(
        filename=filename,
        data=xlsx_bytes,
        space_id=payload["space_id"],
        epoch=int(payload["epoch"]),
        save=save,
        can_save=bool(payload.get("can_save", True)),
        save_reason=str(payload.get("save_reason") or ""),
        save_path=f"/v1/grids/{grid_id}/exports/{payload['export_id']}/saved",
        save_body={"viewer": user},
    )
