from __future__ import annotations

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.clients.artifact_storage import OutsideStorageError, read_artifact
from edge_api.deps import _ART_ID_RE, _CMT_ID_RE, _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import review_list_blocks_isolated
from edge_api.office.office_xml import CannotEdit
from edge_api.routes.artifacts_files.access import _authorized_artifact
from edge_api.routes.reviews.id_checks import _OFFICE_MODES, _check_anchor_shape, _infer_mode
from edge_api.routes.reviews.parse_cache import _review_cache_get, _review_cache_put
from edge_api.routes.reviews.router import router
from edge_api.routes.reviews.schemas import ArtifactCommentIn, ArtifactCommentPatchIn


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/comments", status_code=201)
async def create_artifact_comment(
    space_id: str, artifact_id: str, body: ArtifactCommentIn, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if body.reply_to is not None and not _CMT_ID_RE.fullmatch(body.reply_to):
        raise HTTPException(400, "invalid reply target")
    _check_anchor_shape(body.anchor)
    await _space_for(space_id, user)
    payload: dict = {"author": user, "body": body.body, "anchor": body.anchor}
    if body.reply_to:
        payload["reply_to"] = body.reply_to
    return await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments", json=payload)


@router.patch("/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}")
async def patch_artifact_comment(
    space_id: str,
    artifact_id: str,
    comment_id: str,
    body: ArtifactCommentPatchIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id) or not _CMT_ID_RE.fullmatch(comment_id):
        raise HTTPException(400, "invalid artifact or comment id")
    if (body.status is None) == (body.body is None):
        raise HTTPException(400, "send either a status or new text")
    await _space_for(space_id, user)
    return await svc.core(
        "PATCH",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
        json={"actor": user, **body.model_dump(exclude_none=True)},
    )


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/blocks")
async def artifact_blocks(space_id: str, artifact_id: str, user: str = Depends(current_user)) -> dict:
    """List paragraphs (Word, PowerPoint) or cells (Excel) so the browser can match comments to places."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, inline_data, _fname, _media = await _authorized_artifact(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    mode = _infer_mode(art)
    if mode not in _OFFICE_MODES:
        return {"blocks": [], "partial": False}
    cache_key = (artifact_id, "blocks", (mode, art.get("uri") or ""))
    cached = _review_cache_get(cache_key)
    if cached is not None:
        return {"blocks": cached[0], "partial": cached[1]}
    data = inline_data
    if data is None:
        try:
            data = await read_artifact(art["uri"])
        except OutsideStorageError as exc:
            raise HTTPException(404, "artifact content unavailable") from exc
    try:
        blocks, partial = await review_list_blocks_isolated(mode, data)
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This file couldn't be read right now. Please try again.") from exc
    _review_cache_put(cache_key, (blocks, partial))
    return {"blocks": blocks, "partial": partial}
