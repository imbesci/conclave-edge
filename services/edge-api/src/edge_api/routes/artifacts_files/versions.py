from __future__ import annotations

from typing import Annotated

from fastapi import Depends, File, Form, HTTPException, UploadFile

from edge_api.auth.current import current_user
from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import delete_artifact, stream_upload_to_storage
from edge_api.deps import _ART_ID_RE, _space_for, svc
from edge_api.routes.artifacts_files.router import router
from edge_api.routes.artifacts_files.uploading import _parse_or_defer_stored
from edge_api.uploads.limits import INLINE_PARSE_BYTES, MAX_UPLOAD_BYTES
from edge_api.uploads.names import check_upload_head


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}")
async def artifact_detail(space_id: str, artifact_id: str, user: str = Depends(current_user)) -> dict:
    """Unified Split-Pane Artifact Drawer detail: artifact metadata/inline_content, versions, chunks, and comments."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    detail = await svc.core(
        "GET", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/detail", params={"viewer": user}
    )
    art = detail.get("artifact") or {}
    label_ids = art.get("label_ids") or []
    allowed = (
        True
        if not label_ids
        else (
            await svc.policy_call("POST", "/v1/flow-check", json={"label_ids": label_ids, "readers": [user]})
        )["allowed"]
    )
    if not allowed:
        raise HTTPException(404, "no such artifact")
    return detail


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/versions", status_code=201)
async def save_artifact_version(
    space_id: str,
    artifact_id: str,
    file: Annotated[UploadFile, File(...)],
    note: Annotated[str, Form()] = "",
    post_message: Annotated[bool, Form()] = True,
    only_if_latest: Annotated[bool, Form()] = False,
    user: str = Depends(current_user),
) -> dict:
    """Save an edited Office document (.docx/.xlsx) back from the Extend-HQ viewer as a new immutable version."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    detail = await svc.core(
        "GET", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/detail", params={"viewer": user}
    )
    parent_art = detail.get("artifact") or {}
    store_epoch = (
        min(int(sp["current_epoch"]), int(parent_art.get("epoch", sp["current_epoch"])))
        if sp.get("kind") == "private"
        else int(sp["current_epoch"])
    )
    raw_name = file.filename or "edited.docx"
    try:
        uri, size_bytes, raw_sha256, head = await stream_upload_to_storage(
            space_id, store_epoch, raw_name, file, max_bytes=MAX_UPLOAD_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    try:
        clean_name, kind = check_upload_head(raw_name, head, size_bytes)
    except ValueError as exc:
        await delete_artifact(uri)
        raise HTTPException(400, str(exc)) from exc

    page_count, meta, chunks, notice, text_pending = await _parse_or_defer_stored(
        uri, clean_name, kind, size_bytes, raw_sha256, defer=size_bytes > INLINE_PARSE_BYTES, upload=file
    )
    try:
        res = await svc.core(
            "POST",
            f"/v1/spaces/{space_id}/artifacts/{artifact_id}/versions",
            json={
                "uploaded_by": user,
                "uri": uri,
                "name": clean_name,
                "kind": kind,
                "size_bytes": size_bytes,
                "page_count": page_count,
                "meta": meta,
                "chunks": chunks,
                "text_pending": text_pending,
                "notice": notice,
                "note": note[:500],
                "post_message": post_message,
                "only_if_latest": only_if_latest,
            },
        )
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return res
