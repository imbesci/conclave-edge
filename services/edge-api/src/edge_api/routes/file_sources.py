"""Bringing files in from SharePoint, OneDrive and network folders, and setting those up."""

from __future__ import annotations

import os
import tempfile
from typing import Annotated
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Query, Request, UploadFile
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import _space_for, svc
from edge_api.file_sources import shared_folders, sources
from edge_api.middleware.same_site import same_host
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.artifacts_files.uploading import store_room_file

router = APIRouter()

SIGNED_IN_PATH = "/connect/files"


def _redirect_uri(request: Request) -> str:
    base = os.environ.get("CONCLAVE_PUBLIC_URL", "").strip().rstrip("/")
    if not base:
        origin, host = request.headers.get("origin", ""), request.headers.get("host", "")
        proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip() or request.url.scheme
        here = urlparse(origin)
        base = f"{here.scheme}://{here.netloc}" if same_host(origin, host) else f"{proto}://{host}"
    return base + SIGNED_IN_PATH


class FinishIn(BaseModel):
    state: str = Field(min_length=20, max_length=200)
    code: str = Field(min_length=1, max_length=8000)


class BringIn(BaseModel):
    source_id: str = Field(min_length=1, max_length=80)
    at: str = Field(min_length=1, max_length=2000)
    post_message: bool = True
    skip_known: bool = False
    background: bool = False


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/file-sources", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "DELETE",
            "/api/file-sources/{source_id}/connection",
            core_path="/v1/file-sources/{source_id}/sign-in",
            user_key="viewer",
        ),
        ProxySpec("POST", "/api/admin/file-sources", status_code=201, body=dict, user_key="actor"),
        ProxySpec("PUT", "/api/admin/file-sources/{source_id}", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/admin/file-sources/{source_id}", user_key="actor"),
    ],
)


@router.post("/api/file-sources/finish")
async def finish(body: FinishIn, request: Request, user: str = Depends(current_user)) -> dict:
    return await sources.finish_sign_in(user, body.state, body.code, _redirect_uri(request))


@router.post("/api/file-sources/{source_id}/connect")
async def connect(source_id: str, request: Request, user: str = Depends(current_user)) -> dict:
    return {"url": await sources.start_sign_in(source_id, user, _redirect_uri(request))}


@router.get("/api/file-sources/{source_id}/items")
async def items(
    source_id: str,
    at: Annotated[str, Query(max_length=2000)] = "",
    q: Annotated[str, Query(max_length=200)] = "",
    more: Annotated[str, Query(max_length=4000)] = "",
    user: str = Depends(current_user),
) -> dict:
    return await sources.browse(source_id, user, at, q, more)


@router.post("/api/spaces/{space_id}/files/from-source", status_code=201)
async def bring_in(space_id: str, body: BringIn, user: str = Depends(current_user)) -> dict:
    """Copy one file into the room, like an upload of it. Later changes at the source don't reach the copy."""
    await _space_for(space_id, user)
    with tempfile.SpooledTemporaryFile(max_size=4 * 1024 * 1024) as held:
        name, source_meta = await sources.fetch_with_meta(body.source_id, user, body.at, held)
        held.seek(0)
        return await store_room_file(
            space_id,
            user,
            UploadFile(held, filename=name),
            post_message=body.post_message,
            skip_known=body.skip_known,
            background=body.background,
            source_any_of_groups=source_meta.get("source_any_of_groups"),
            sensitivity_labels=source_meta.get("sensitivity_labels"),
        )


@router.get("/api/admin/file-sources")
async def all_sources(request: Request, user: str = Depends(current_user)) -> dict:
    rows = await svc.core("GET", "/v1/admin/file-sources", params={"viewer": user})
    for r in rows:
        r["problem"] = shared_folders.folder_problem(r["settings"]["path"]) if r["kind"] == "folder" else ""
    return {
        "sources": rows,
        "groups": await svc.core("GET", "/v1/admin/file-sources/groups", params={"viewer": user}),
        "redirect_uri": _redirect_uri(request),
        "folders_allowed": bool(shared_folders.share_roots()),
    }
