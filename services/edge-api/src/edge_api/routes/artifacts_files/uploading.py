from __future__ import annotations

from typing import Annotated

from fastapi import Depends, File, Form, HTTPException, UploadFile

from edge_api.auth.current import current_user
from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import delete_artifact, local_upload_path, stream_upload_to_storage
from edge_api.deps import _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import (
    extract_sensitivity_labels_isolated,
    parse_upload_path_isolated,
    validate_ooxml_header_and_labels_isolated,
)
from edge_api.routes.artifacts_files.router import router
from edge_api.uploads.limits import INLINE_PARSE_BYTES, MAX_INLINE_SECTIONS, MAX_UPLOAD_BYTES
from edge_api.uploads.names import check_upload_head


async def _parse_or_defer_stored(
    uri: str,
    clean_name: str,
    kind: str,
    size_bytes: int,
    raw_sha256: str,
    *,
    defer: bool,
    upload: UploadFile | None = None,
) -> tuple[int | None, dict, list[dict], str, bool]:
    """Validate/parse a stored file inline or mark pending for the background reader; deletes `uri` on error."""
    meta: dict = {"raw_sha256": raw_sha256}
    if defer:
        if kind in ("docx", "xlsx", "pptx", "pdf"):
            try:
                async with local_upload_path(uri, upload) as path:
                    if kind in ("docx", "xlsx", "pptx"):
                        mips = await validate_ooxml_header_and_labels_isolated(path, kind)
                    else:
                        mips = await extract_sensitivity_labels_isolated(path, kind)
                    if mips:
                        meta["sensitivity_labels"] = mips
            except ValueError as exc:
                await delete_artifact(uri)
                raise HTTPException(400, str(exc)) from exc
            except DocWorkerError as exc:
                await delete_artifact(uri)
                raise HTTPException(
                    503, "This file couldn't be processed right now. Please try again."
                ) from exc
        return None, meta, [], "", True
    try:
        async with local_upload_path(uri, upload) as path:
            parsed, overflowed = await parse_upload_path_isolated(
                path, clean_name, raw_sha256=raw_sha256, max_sections=MAX_INLINE_SECTIONS
            )
    except ValueError as exc:
        await delete_artifact(uri)
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        await delete_artifact(uri)
        raise HTTPException(503, "This file couldn't be processed right now. Please try again.") from exc
    if overflowed:
        if parsed.meta.get("sensitivity_labels"):
            meta["sensitivity_labels"] = parsed.meta["sensitivity_labels"]
        return None, meta, [], "", True
    return parsed.page_count, parsed.meta, parsed.chunks, parsed.notice, False


@router.post("/api/spaces/{space_id}/files", status_code=201)
async def upload_file(
    space_id: str,
    file: Annotated[UploadFile, File(...)],
    post_message: Annotated[bool, Form()] = True,
    caption: Annotated[str | None, Form()] = None,
    skip_known: Annotated[bool, Form()] = False,
    background: Annotated[bool, Form()] = False,
    label_groups: Annotated[list[str] | None, Form()] = None,
    user: str = Depends(current_user),
) -> dict:
    parsed_groups = [part.strip() for raw in (label_groups or []) for part in raw.split(",") if part.strip()]
    return await store_room_file(
        space_id,
        user,
        file,
        post_message=post_message,
        caption=caption,
        skip_known=skip_known,
        background=background,
        label_groups=parsed_groups or None,
    )


async def store_room_file(
    space_id: str,
    user: str,
    file: UploadFile,
    *,
    post_message: bool = True,
    caption: str | None = None,
    skip_known: bool = False,
    background: bool = False,
    label_groups: list[str] | None = None,
    source_any_of_groups: list[str] | None = None,
    sensitivity_labels: list[str] | None = None,
    idempotency_key: str = "",
) -> dict:
    """Stream a file to storage, then parse inline (small files) or in the background (large, bulk or scanned)."""
    sp = await _space_for(space_id, user)
    raw_name = file.filename or "upload"
    try:
        uri, size_bytes, raw_sha256, head = await stream_upload_to_storage(
            space_id, int(sp["current_epoch"]), raw_name, file, max_bytes=MAX_UPLOAD_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    try:
        clean_name, kind = check_upload_head(raw_name, head, size_bytes)
    except ValueError as exc:
        await delete_artifact(uri)
        raise HTTPException(400, str(exc)) from exc

    if skip_known and not label_groups and not source_any_of_groups and not sensitivity_labels:
        known_res = await svc.core(
            "POST", f"/v1/spaces/{space_id}/files/known", json={"viewer": user, "sha256s": [raw_sha256]}
        )
        known_list = (known_res or {}).get("known") or []
        if known_list:
            await delete_artifact(uri)
            return {
                "artifact_id": known_list[0]["artifact_id"],
                "name": known_list[0]["name"],
                "space_id": space_id,
                "already_here": True,
            }

    page_count, meta, chunks, notice, text_pending = await _parse_or_defer_stored(
        uri,
        clean_name,
        kind,
        size_bytes,
        raw_sha256,
        defer=background or size_bytes > INLINE_PARSE_BYTES,
        upload=file,
    )
    if idempotency_key.strip():
        meta = {**meta, "import_idempotency_key": idempotency_key.strip()}
    payload: dict = {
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
        "skip_known": skip_known,
        "post_message": post_message,
        "caption": caption,
        **({"idempotency_key": idempotency_key.strip()} if idempotency_key.strip() else {}),
    }
    if label_groups:
        payload["label_groups"] = label_groups
    if source_any_of_groups:
        payload["source_any_of_groups"] = source_any_of_groups
    merged_mips = list(dict.fromkeys([*(sensitivity_labels or []), *(meta.get("sensitivity_labels") or [])]))
    if merged_mips:
        payload["sensitivity_labels"] = merged_mips
    try:
        res = await svc.core("POST", f"/v1/spaces/{space_id}/uploads", json=payload)
    except BaseException:
        await delete_artifact(uri)
        raise
    if isinstance(res, dict) and res.get("already_here"):
        await delete_artifact(uri)
    elif text_pending:
        wake_reader()
    return res


@router.get("/api/spaces/{space_id}/files/{artifact_id}/preview")
async def preview_uploaded_file(
    space_id: str, artifact_id: str, page: int | None = None, user: str = Depends(current_user)
) -> dict:
    await _space_for(space_id, user)
    params: dict[str, str | int] = {"viewer": user}
    if page is not None and page >= 1:
        params["page"] = page
    return await svc.core("GET", f"/v1/spaces/{space_id}/uploads/{artifact_id}", params=params)
