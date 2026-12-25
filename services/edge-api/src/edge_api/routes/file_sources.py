"""Bringing files in from SharePoint, OneDrive and network folders, and setting those up."""

from __future__ import annotations

import os
import tempfile
from typing import Annotated
from urllib.parse import quote, urlparse

from fastapi import APIRouter, Depends, Query, Request, UploadFile
from pydantic import BaseModel, Field

from .. import file_sources
from ..auth import current_user
from ..deps import _space_for, svc
from ..middleware import same_host
from .artifacts_files import store_room_file

router = APIRouter()

SIGNED_IN_PATH = "/connect/files"  # the page Microsoft sends people back to; it is registered with the firm's app


def _redirect_uri(request: Request) -> str:
    base = os.environ.get("CONCLAVE_PUBLIC_URL", "").strip().rstrip("/")
    if not base:
        origin, host = request.headers.get("origin", ""), request.headers.get("host", "")
        proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip() or request.url.scheme
        here = urlparse(origin)
        base = f"{here.scheme}://{here.netloc}" if same_host(origin, host) else f"{proto}://{host}"
    return base + SIGNED_IN_PATH


@router.get("/api/file-sources")
async def my_sources(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/file-sources", params={"viewer": user})


class FinishIn(BaseModel):
    state: str = Field(min_length=20, max_length=200)
    code: str = Field(min_length=1, max_length=8000)


@router.post("/api/file-sources/finish")
async def finish(body: FinishIn, request: Request, user: str = Depends(current_user)) -> dict:
    return await file_sources.finish_sign_in(user, body.state, body.code, _redirect_uri(request))


@router.post("/api/file-sources/{source_id}/connect")
async def connect(source_id: str, request: Request, user: str = Depends(current_user)) -> dict:
    return {"url": await file_sources.start_sign_in(source_id, user, _redirect_uri(request))}


@router.delete("/api/file-sources/{source_id}/connection")
async def disconnect(source_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/file-sources/{quote(source_id, safe='')}/sign-in", params={"viewer": user})


@router.get("/api/file-sources/{source_id}/items")
async def items(
    source_id: str,
    at: Annotated[str, Query(max_length=2000)] = "",
    q: Annotated[str, Query(max_length=200)] = "",
    more: Annotated[str, Query(max_length=4000)] = "",
    user: str = Depends(current_user),
) -> dict:
    return await file_sources.browse(source_id, user, at, q, more)


class BringIn(BaseModel):
    source_id: str = Field(min_length=1, max_length=80)
    at: str = Field(min_length=1, max_length=2000)
    post_message: bool = True
    skip_known: bool = False
    background: bool = False


@router.post("/api/spaces/{space_id}/files/from-source", status_code=201)
async def bring_in(space_id: str, body: BringIn, user: str = Depends(current_user)) -> dict:
    """Copy one file into the room, like an upload of it. Later changes at the source don't reach the copy."""
    await _space_for(space_id, user)
    with tempfile.SpooledTemporaryFile(max_size=4 * 1024 * 1024) as held:
        name = await file_sources.fetch(body.source_id, user, body.at, held)
        held.seek(0)
        return await store_room_file(
            space_id,
            user,
            UploadFile(held, filename=name),
            post_message=body.post_message,
            skip_known=body.skip_known,
            background=body.background,
        )


# ------------------------------------------------------------------ for admins


@router.get("/api/admin/file-sources")
async def all_sources(request: Request, user: str = Depends(current_user)) -> dict:
    rows = await svc.core("GET", "/v1/admin/file-sources", params={"viewer": user})
    for r in rows:
        r["problem"] = file_sources.folder_problem(r["settings"]["path"]) if r["kind"] == "folder" else ""
    return {
        "sources": rows,
        "groups": await svc.core("GET", "/v1/admin/file-sources/groups", params={"viewer": user}),
        "redirect_uri": _redirect_uri(request),
        "folders_allowed": bool(file_sources.share_roots()),
    }


@router.post("/api/admin/file-sources", status_code=201)
async def add_source(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/admin/file-sources", json={**body, "actor": user})


@router.put("/api/admin/file-sources/{source_id}")
async def change_source(source_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PUT", f"/v1/admin/file-sources/{quote(source_id, safe='')}", json={**body, "actor": user})


@router.delete("/api/admin/file-sources/{source_id}")
async def remove_source(source_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/admin/file-sources/{quote(source_id, safe='')}", params={"actor": user})
