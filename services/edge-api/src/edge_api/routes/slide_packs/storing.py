from __future__ import annotations

import contextlib
from typing import Any

from fastapi import HTTPException
from starlette.datastructures import UploadFile

from edge_api.clients.artifact_storage import (
    OutsideStorageError,
    delete_artifact,
    local_upload_path,
    stat_artifact,
    stream_upload_to_storage,
)
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import index_slide_pack_isolated, validate_slide_pack_logo_isolated
from edge_api.office.pptx_catalog.limits import MAX_TEMPLATE_BYTES
from edge_api.office.pptx_catalog.safe_files import validate_font_head, validate_logo_head
from edge_api.routes.slide_packs.form_fields import (
    _MAX_FONT_BYTES,
    _MAX_FONTS,
    _MAX_LOGO_BYTES,
    _MAX_PACK_TOTAL_BYTES,
    _strip_sha256_prefix,
)
from edge_api.uploads.names import sanitize_filename


async def _cleanup_uris(uris: list[str] | None) -> None:
    for u in uris or []:
        if isinstance(u, str) and u:
            with contextlib.suppress(Exception):
                await delete_artifact(u)


async def _stored_blob_size(uri: str | None) -> int:
    """Measure the exact byte size of an existing stored slide-pack asset for PATCH budget checks (v2 M2)."""
    if not uri:
        return 0
    try:
        return max(0, int(await stat_artifact(uri)))
    except (FileNotFoundError, OutsideStorageError, OSError):
        return 0


def _check_pack_budget(total_bytes: int) -> None:
    if total_bytes > _MAX_PACK_TOTAL_BYTES:
        raise HTTPException(
            413,
            f"slide pack assets combined ({total_bytes} bytes) exceed maximum pack budget ({_MAX_PACK_TOTAL_BYTES / 1_000_000:.1f} MB)",
        )


async def _store_template(
    upload: UploadFile, stored_uris: list[str]
) -> tuple[str, str, str, int, dict[str, Any]]:
    fname = sanitize_filename(upload.filename or "template.potx")
    if not fname.lower().endswith((".pptx", ".potx")):
        raise HTTPException(400, "slide pack template must be a .pptx or .potx file")
    try:
        uri, size_bytes, sha, head = await stream_upload_to_storage(
            "slide-packs", 0, fname, upload, max_bytes=MAX_TEMPLATE_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    stored_uris.append(uri)
    if size_bytes <= 0 or head[:4] != b"PK\x03\x04":
        raise HTTPException(400, "slide pack template must be a valid OOXML .pptx or .potx file")
    try:
        async with local_upload_path(uri, upload) as path:
            catalog = await index_slide_pack_isolated(path, fname)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(
            503, "Could not inspect this PowerPoint template right now. Please try again."
        ) from exc
    return uri, fname, _strip_sha256_prefix(sha), size_bytes, catalog


async def _store_logo(upload: UploadFile, stored_uris: list[str], label: str) -> tuple[str, str, str, int]:
    fname = sanitize_filename(upload.filename or f"{label}.png")
    if not fname.lower().endswith((".png", ".jpg", ".jpeg")):
        raise HTTPException(400, f"{label} must be a .png or .jpg image")
    try:
        uri, size_bytes, sha, head = await stream_upload_to_storage(
            "slide-packs", 0, fname, upload, max_bytes=_MAX_LOGO_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    stored_uris.append(uri)
    if size_bytes <= 0:
        raise HTTPException(400, f"{label} is empty")
    try:
        validate_logo_head(head)
        async with local_upload_path(uri, upload) as path:
            await validate_slide_pack_logo_isolated(path)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, f"Could not validate {label} right now. Please try again.") from exc
    return uri, fname, _strip_sha256_prefix(sha), size_bytes


async def _store_fonts(uploads: list[UploadFile], stored_uris: list[str]) -> list[dict[str, Any]]:
    if len(uploads) > _MAX_FONTS:
        raise HTTPException(400, f"at most {_MAX_FONTS} font files may be attached per slide pack")
    out: list[dict[str, Any]] = []
    for f in uploads:
        fname = sanitize_filename(f.filename or "brand.ttf")
        if not fname.lower().endswith((".ttf", ".otf")):
            raise HTTPException(400, "custom fonts must be .ttf or .otf files")
        try:
            uri, size_bytes, sha, head = await stream_upload_to_storage(
                "slide-packs", 0, fname, f, max_bytes=_MAX_FONT_BYTES
            )
        except OverflowError as exc:
            raise HTTPException(413, str(exc)) from exc
        stored_uris.append(uri)
        try:
            validate_font_head(head)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        out.append(
            {"uri": uri, "filename": fname, "sha256": _strip_sha256_prefix(sha), "size_bytes": size_bytes}
        )
    return out
