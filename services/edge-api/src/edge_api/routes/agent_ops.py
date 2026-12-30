"""Internal service-authenticated helpers invoked by session-svc for agent platform tools that need edge capabilities:
Excel workbook generation (`openpyxl`), isolated workbook formula auditing, and Microsoft 365 / folder file sources.
"""

from __future__ import annotations

import asyncio
import os
import secrets
import tempfile
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .. import file_sources
from ..deps import _ART_ID_RE, _space_for, svc
from ..doc_worker import DocWorkerError, analyze_workbook_isolated
from ..generated import save_generated
from ..grid_excel import build_grid_workbook
from ..scenario_workbook import render as render_scenario_workbook
from ..uploads import sanitize_filename
from .artifacts_files import _load_authorized_artifact_bytes, store_room_file

router = APIRouter(prefix="/internal/agent-ops")


def _require_internal_core(
    authorization: str = Header(default=""),
    x_conclave_service: str = Header(default=""),
) -> str:
    expected = os.environ.get("CONCLAVE_SERVICE_TOKEN", "dev-service-token").strip()
    given = authorization.removeprefix("Bearer ").strip()
    if not expected or not given or not secrets.compare_digest(given, expected):
        raise HTTPException(401, "invalid service token")
    caller = x_conclave_service.strip()
    if caller not in ("conclave-core", "core:conclave-core"):
        raise HTTPException(403, "internal agent-ops routes are restricted to conclave-core")
    return caller


class ViewerBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)


class BrowseBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)
    at: str = Field(default="", max_length=2000)
    q: str = Field(default="", max_length=200)
    more: str = Field(default="", max_length=4000)


class ImportBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)
    space_id: str = Field(min_length=1, max_length=120)
    at: str = Field(min_length=1, max_length=2000)
    post_message: bool = True


@router.post("/grids/{grid_id}/export-excel")
async def internal_export_grid_excel(
    grid_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    payload = await svc.core("POST", f"/v1/grids/{grid_id}/export", json={"viewer": body.viewer})
    xlsx_bytes = await asyncio.to_thread(build_grid_workbook, payload)
    title = str(payload.get("title") or "").removesuffix(".xlsx").replace("/", "-")
    filename = sanitize_filename(f"{title}.xlsx", "review-grid")
    if not filename.lower().endswith(".xlsx"):
        filename = f"{filename}.xlsx"
    saved = None
    if payload.get("can_save", True):
        saved = await save_generated(
            space_id=payload["space_id"],
            epoch=int(payload["epoch"]),
            filename=filename,
            data=xlsx_bytes,
            path=f"/v1/grids/{grid_id}/exports/{payload['export_id']}/saved",
            body={"viewer": body.viewer},
        )
    return {
        "saved": bool(saved and saved.get("artifact_id")),
        "artifact_id": (saved or {}).get("artifact_id"),
        "title": payload.get("title") or title,
        "filename": filename,
        "size_bytes": len(xlsx_bytes),
        "download_url": f"/api/grids/{grid_id}/export",
    }


@router.post("/scenarios/{scenario_id}/export-excel")
async def internal_export_scenario_excel(
    scenario_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    if not _ART_ID_RE.fullmatch(scenario_id):
        raise HTTPException(404, "calculator not found")
    planned = await svc.core(
        "POST",
        f"/v1/scenarios/{scenario_id}/workbook-plan",
        json={"viewer": body.viewer, "values": {}},
    )
    xlsx_bytes = await asyncio.to_thread(render_scenario_workbook, planned["plan"])
    filename = sanitize_filename(str(planned.get("filename") or "calculator.xlsx"))
    if not filename.lower().endswith(".xlsx"):
        filename = f"{filename}.xlsx"
    saved = None
    if planned.get("can_save", True):
        saved = await save_generated(
            space_id=planned["space_id"],
            epoch=int(planned["epoch"]),
            filename=filename,
            data=xlsx_bytes,
            path=f"/v1/scenarios/{scenario_id}/export-excel",
            body={
                "saved_by": body.viewer,
                "note": "Exported via agent",
                "post_message": False,
                "export_id": planned.get("export_id"),
            },
        )
    return {
        "saved": bool(saved and saved.get("artifact_id")),
        "artifact_id": (saved or {}).get("artifact_id"),
        "filename": filename,
        "size_bytes": len(xlsx_bytes),
        "download_url": f"/api/scenarios/{scenario_id}/export-excel",
    }


@router.post("/artifacts/{artifact_id}/workbook-check")
async def internal_check_workbook(
    artifact_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    art, data, fname, _media = await _load_authorized_artifact_bytes(artifact_id, body.viewer)
    if str(art.get("kind") or "").lower() != "xlsx" and not fname.lower().endswith(".xlsx"):
        raise HTTPException(400, "Only Excel (.xlsx) workbooks can be checked for formula issues.")
    try:
        report = await analyze_workbook_isolated(data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "Workbook check service temporarily unavailable.") from exc
    return await svc.core(
        "POST",
        f"/v1/artifacts/{artifact_id}/workbook-check",
        json={
            "principal_id": body.viewer,
            "findings": report.findings,
            "formulas": report.formulas,
            "sheets": report.sheets,
            "truncated": report.truncated,
            "truncated_reason": report.truncated_reason,
        },
    )


@router.post("/file-sources/{source_id}/browse")
async def internal_browse_file_source(
    source_id: str,
    body: BrowseBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    return await file_sources.browse(source_id, body.viewer, body.at, body.q, body.more)


@router.post("/file-sources/{source_id}/import")
async def internal_import_file_source(
    source_id: str,
    body: ImportBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    await _space_for(body.space_id, body.viewer)
    with tempfile.SpooledTemporaryFile(max_size=4 * 1024 * 1024) as held:
        name, source_meta = await file_sources.fetch_with_meta(source_id, body.viewer, body.at, held)
        held.seek(0)
        return await store_room_file(
            body.space_id,
            body.viewer,
            UploadFile(held, filename=name),
            post_message=body.post_message,
            skip_known=False,
            background=False,
            source_any_of_groups=source_meta.get("source_any_of_groups"),
            sensitivity_labels=source_meta.get("sensitivity_labels"),
        )
