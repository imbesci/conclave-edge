"""Store a file a feature built, then register it through that feature's own core endpoint.

Follows the same store-first path as uploads: small files are extracted inline, while larger files (or ones that
exceed the inline section cap) register with ``text_pending=True`` and wake the background file reader.
"""

from __future__ import annotations

import asyncio
import hashlib
from pathlib import Path
from typing import Any

from fastapi import Response

from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import artifact_file_path, delete_artifact, write_artifact
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import parse_upload_path_isolated
from edge_api.uploads.limits import ALLOWED_EXTENSIONS, INLINE_PARSE_BYTES, MAX_INLINE_SECTIONS
from edge_api.uploads.names import content_disposition, sanitize_filename


async def store_file_payload(
    *,
    space_id: str,
    epoch: int,
    filename: str,
    data: bytes,
    fallback_kind: str = "bin",
    inline_fallback: Any = None,
) -> tuple[str, dict[str, Any], bool]:
    """Write ``data`` to storage and return ``(uri, StoredFile dict, text_pending)``.

    Large files (> ``INLINE_PARSE_BYTES``) or files exceeding ``MAX_INLINE_SECTIONS`` defer text extraction to the
    background file reader so HTTP handlers and workers never block on huge exports or revisions.
    """
    clean_name = sanitize_filename(filename)
    ext = Path(clean_name).suffix.lower()
    raw_sha256 = "sha256:" + hashlib.sha256(data).hexdigest()
    uri = await write_artifact(space_id, epoch, clean_name, data)
    try:
        kind = ALLOWED_EXTENSIONS.get(ext, fallback_kind)
        page_count: int | None = None
        meta: dict[str, Any] = {"raw_sha256": raw_sha256}
        chunks: list[dict[str, Any]] = []
        notice = ""
        text_pending = False

        if ext in ALLOWED_EXTENSIONS:
            if len(data) > INLINE_PARSE_BYTES:
                text_pending = True
            else:
                if uri.startswith("file://"):
                    async with artifact_file_path(uri) as path:
                        parsed, overflowed = await parse_upload_path_isolated(
                            path,
                            clean_name,
                            raw_sha256=raw_sha256,
                            max_sections=MAX_INLINE_SECTIONS,
                        )
                else:
                    parsed, overflowed = await parse_upload_path_isolated(
                        None,
                        clean_name,
                        raw_sha256=raw_sha256,
                        max_sections=MAX_INLINE_SECTIONS,
                        data=data,
                    )
                if overflowed:
                    text_pending = True
                else:
                    kind = parsed.kind
                    page_count = parsed.page_count
                    meta = parsed.meta
                    chunks = parsed.chunks
                    notice = parsed.notice
        elif inline_fallback is not None:
            parsed = await asyncio.to_thread(inline_fallback, clean_name, data, fallback_kind)
            kind = parsed.kind
            page_count = parsed.page_count
            meta = parsed.meta
            chunks = parsed.chunks
            notice = parsed.notice
    except BaseException:
        await delete_artifact(uri)
        raise

    file_dict: dict[str, Any] = {
        "uri": uri,
        "name": clean_name,
        "kind": kind,
        "size_bytes": len(data),
        "page_count": page_count,
        "meta": meta,
        "chunks": chunks,
        "text_pending": text_pending,
        "notice": notice,
    }
    return uri, file_dict, text_pending


async def save_generated(
    *, space_id: str, epoch: int, filename: str, data: bytes, path: str, body: dict[str, Any]
) -> Any:
    """Write ``data`` and POST ``{**body, "file": {...}}`` to core ``path``.

    That endpoint takes a ``StoredFile`` as ``file``, decides the labels from what went into it, and calls
    ``save_artifact``. If it refuses, the stored bytes are removed again.
    """
    uri, file_dict, text_pending = await store_file_payload(
        space_id=space_id, epoch=epoch, filename=filename, data=data
    )
    try:
        res = await svc.core("POST", path, json={**body, "file": file_dict})
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return res


def _header_reason(text: str) -> str:
    """Keep HTTP header values single-line ASCII so download headers never fail to encode."""
    clean = " ".join(str(text or "").split())
    return clean.encode("ascii", "ignore").decode("ascii").strip()[:300]


async def export_workbook_response(
    *,
    filename: str,
    data: bytes,
    space_id: str,
    epoch: int,
    save: bool,
    can_save: bool,
    save_reason: str,
    save_path: str,
    save_body: dict[str, Any],
) -> Response:
    """Save a generated Excel file in the room when permitted, and always return it as a download.

    If saving isn't permitted (or a concurrent room change blocks it), returns the file anyway with
    ``X-Conclave-Saved: false`` and a plain-English ``X-Conclave-Save-Reason`` header.
    """
    clean_name = sanitize_filename(filename)
    if not clean_name.lower().endswith(".xlsx"):
        clean_name = f"{clean_name}.xlsx"
    saved_artifact_id = ""
    reason = "" if can_save else save_reason
    if save and can_save:
        try:
            saved = await save_generated(
                space_id=space_id,
                epoch=epoch,
                filename=clean_name,
                data=data,
                path=save_path,
                body=save_body,
            )
            if isinstance(saved, dict) and saved.get("artifact_id"):
                saved_artifact_id = str(saved["artifact_id"])
        except Upstream as exc:
            if exc.status not in (403, 409):
                raise
            detail = (str(exc.detail) if isinstance(exc.detail, str) else "").removesuffix(
                " Download it instead."
            )
            reason = detail or save_reason or "The Excel file couldn't be saved in the room."
        except DocWorkerError:
            reason = "The Excel file couldn't be saved in the room right now."

    headers = {
        "Content-Disposition": content_disposition("attachment", clean_name),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Conclave-Saved": "true" if saved_artifact_id else "false",
        "Access-Control-Expose-Headers": (
            "Content-Disposition, X-Conclave-Artifact-Id, X-Conclave-Saved, X-Conclave-Save-Reason"
        ),
    }
    if saved_artifact_id:
        headers["X-Conclave-Artifact-Id"] = saved_artifact_id
    elif reason:
        safe_reason = _header_reason(reason)
        if safe_reason:
            headers["X-Conclave-Save-Reason"] = safe_reason
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers=headers,
    )
