from __future__ import annotations

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import OutsideStorageError, delete_artifact, read_artifact
from edge_api.deps import _ART_ID_RE, _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import docx_read_changes_isolated, docx_settle_changes_isolated
from edge_api.office.office_xml import CannotEdit
from edge_api.routes.artifacts_files.access import _authorized_artifact, _load_authorized_artifact_bytes
from edge_api.routes.reviews.id_checks import _infer_mode
from edge_api.routes.reviews.parse_cache import _review_cache_get, _review_cache_put
from edge_api.routes.reviews.router import router
from edge_api.routes.reviews.schemas import SettleTrackedIn
from edge_api.uploads.storing import store_file_payload


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes")
async def list_tracked_changes(space_id: str, artifact_id: str, user: str = Depends(current_user)) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, inline_data, _fname, _media = await _authorized_artifact(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        return {"changes": [], "unsupported": 0}
    cache_key = (artifact_id, "tracked_changes", art.get("uri") or "")
    cached = _review_cache_get(cache_key)
    if cached is not None:
        return {"changes": cached[0], "unsupported": cached[1]}
    data = inline_data
    if data is None:
        try:
            data = await read_artifact(art["uri"])
        except OutsideStorageError as exc:
            raise HTTPException(404, "artifact content unavailable") from exc
    try:
        changes, unsupported = await docx_read_changes_isolated(data)
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be read right now. Please try again.") from exc
    _review_cache_put(cache_key, (changes, unsupported))
    return {"changes": changes, "unsupported": unsupported}


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes/settle", status_code=201)
async def settle_tracked_changes(
    space_id: str, artifact_id: str, body: SettleTrackedIn, user: str = Depends(current_user)
) -> dict:
    """Accept or reject tracked changes in a Word file and save the result as the next version."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        raise HTTPException(400, "tracked changes are only supported on Word documents")

    try:
        new_bytes, counts = await docx_settle_changes_isolated(
            data,
            decisions=dict(body.decisions),
            all_choice=body.all,
            remove_comments=body.remove_comments,
        )
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be updated right now. Please try again.") from exc

    if counts["accepted"] == 0 and counts["rejected"] == 0:
        if body.all is not None and counts["unsupported"]:
            raise HTTPException(
                400, "The changes left in this document can only be accepted or rejected in Word."
            )
        raise HTTPException(400, "No tracked changes were selected.")

    note = body.note.strip()
    if not note:
        parts = []
        if counts["accepted"]:
            parts.append(f"Accepted {counts['accepted']}")
        if counts["rejected"]:
            parts.append(f"rejected {counts['rejected']}")
        total = counts["accepted"] + counts["rejected"]
        note = f"{', '.join(parts)} tracked change{'s' if total != 1 else ''}"
    if counts["unsupported"]:
        many = counts["unsupported"] != 1
        note = f"{note[:400]}. {counts['unsupported']} tracked change{'s' if many else ''} can only be settled in Word"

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
            data=new_bytes,
            fallback_kind="docx",
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be saved right now. Please try again.") from exc

    try:
        created = await svc.core(
            "POST",
            f"/v1/spaces/{space_id}/artifacts/{artifact_id}/versions",
            json={
                "uploaded_by": user,
                **{
                    k: file_payload[k]
                    for k in ("uri", "name", "kind", "size_bytes", "page_count", "meta", "chunks", "notice")
                },
                "text_pending": text_pending,
                "note": note[:500],
                "post_message": True,
                "only_if_latest": body.only_if_latest,
                "source": "tracked_changes",
            },
        )
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return {"artifact": created, "counts": counts}
