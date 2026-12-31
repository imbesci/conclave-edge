from __future__ import annotations

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.background.file_reader import wake_reader
from edge_api.background.review_worker import parse_review_file, wake_review_worker
from edge_api.clients.artifact_storage import delete_artifact
from edge_api.deps import _ART_ID_RE, _CMT_ID_RE, _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import review_list_blocks_isolated
from edge_api.office.office_xml import CannotEdit
from edge_api.routes.artifacts_files.access import _load_authorized_artifact_bytes
from edge_api.routes.reviews.id_checks import _OFFICE_MODES, _TEXT_MODES, _infer_mode
from edge_api.routes.reviews.router import router
from edge_api.routes.reviews.schemas import ApplyCommentsIn, DirectEditIn
from edge_api.uploads.storing import store_file_payload


async def _detail_with_flow_check(space_id: str, artifact_id: str, user: str) -> tuple[dict, dict]:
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
    return detail, art


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/reviews", status_code=201)
async def apply_comments_review(
    space_id: str, artifact_id: str, body: ApplyCommentsIn, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if any(not _CMT_ID_RE.fullmatch(cid) for cid in body.comment_ids):
        raise HTTPException(400, "invalid comment id")
    if body.comments_on is not None and not _ART_ID_RE.fullmatch(body.comments_on):
        raise HTTPException(400, "invalid source artifact id")
    await _space_for(space_id, user)
    detail, art = await _detail_with_flow_check(space_id, artifact_id, user)
    mode = _infer_mode(art)
    payload: dict = {"actor": user, **body.model_dump(exclude_none=True)}
    if payload.get("model_id") or payload.get("thinking_level"):
        from edge_api.routes.features import effective_features_for

        if not (await effective_features_for(user, space_id=space_id)).get("model_picker", True):
            payload.pop("model_id", None)
            payload.pop("thinking_level", None)
    if not payload.get("model_id"):
        payload.pop("model_id", None)

    if art.get("inline_content") is None:
        _art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
        if mode in _OFFICE_MODES:
            near: list[tuple[str, str]] | None = None
            if mode == "xlsx":
                comment_source = body.comments_on or artifact_id
                cmts = (
                    detail.get("comments") or []
                    if comment_source == artifact_id
                    else await svc.core(
                        "GET",
                        f"/v1/spaces/{space_id}/artifacts/{comment_source}/comments",
                        params={"viewer": user},
                    )
                )
                wanted = set(body.comment_ids)
                near = [
                    (str(anc["sheet"]), str(anc["range"]))
                    for c in cmts
                    if c.get("comment_id") in wanted
                    and (anc := c.get("anchor") or {}).get("kind") == "cell"
                    and anc.get("sheet")
                    and anc.get("range")
                ]
            try:
                blocks, partial = await review_list_blocks_isolated(mode, data, near)
            except CannotEdit as exc:
                raise HTTPException(400, str(exc)) from exc
            except DocWorkerError as exc:
                raise HTTPException(503, "This file couldn't be read right now. Please try again.") from exc
            payload["blocks"] = [{"ref": b["ref"], "text": b["text"]} for b in blocks]
            payload["partial"] = partial
        elif mode in _TEXT_MODES:
            if b"\x00" in data:
                raise HTTPException(400, "This file looks damaged or binary and can't be edited as text.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise HTTPException(
                    400, "This file isn't valid UTF-8 text and can't be edited here."
                ) from exc
            if len(text) > 200_000:
                raise HTTPException(400, "This text file is too large to apply comments to here.")
            payload["content"] = text

    created = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/reviews", json=payload)
    wake_review_worker()
    return created


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/edits", status_code=201)
async def edit_artifact_directly(
    space_id: str, artifact_id: str, body: DirectEditIn, user: str = Depends(current_user)
) -> dict:
    """Save a person's direct edit to a Markdown, chart, HTML, SVG, or text document as the next version."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    _detail, art = await _detail_with_flow_check(space_id, artifact_id, user)
    payload: dict = {"actor": user, **body.model_dump(exclude_none=True)}
    if payload.get("model_id") or payload.get("thinking_level"):
        from edge_api.routes.features import effective_features_for

        if not (await effective_features_for(user, space_id=space_id)).get("model_picker", True):
            payload.pop("model_id", None)
            payload.pop("thinking_level", None)
    if not payload.get("model_id"):
        payload.pop("model_id", None)
    if art.get("inline_content") is not None:
        return await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)

    store_epoch = (
        min(int(sp["current_epoch"]), int(art.get("epoch", sp["current_epoch"])))
        if sp.get("kind") == "private"
        else int(sp["current_epoch"])
    )
    try:
        uri, file_payload, text_pending = await store_file_payload(
            space_id=space_id,
            epoch=store_epoch,
            filename=str(art["name"]),
            data=body.content.encode("utf-8"),
            fallback_kind=str(art.get("kind") or "text"),
            inline_fallback=parse_review_file,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be saved right now. Please try again.") from exc
    payload["file"] = file_payload
    try:
        res = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return res
