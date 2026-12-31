from __future__ import annotations

import mimetypes

from fastapi import HTTPException

from edge_api.clients.artifact_storage import OutsideStorageError, read_artifact
from edge_api.clients.services import Upstream
from edge_api.deps import _ART_ID_RE, _space_for, svc
from edge_api.uploads.names import sanitize_filename


def _needs_sandbox(media: str) -> bool:
    """Whether a file opened on its own page could run script there: anything but a PDF or a plain picture."""
    kind = media.split(";", 1)[0].strip().lower()
    return kind != "application/pdf" and (not kind.startswith("image/") or "svg" in kind or "xml" in kind)


async def _authorized_artifact(artifact_id: str, user: str) -> tuple[dict, bytes | None, str, str]:
    """Fetch artifact metadata + live flow-check: ``(row, inline bytes, file name, media type)``."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(404, "no such file")
    try:
        art = await svc.core("GET", f"/v1/artifacts/{artifact_id}", params={"viewer": user})
        await _space_for(art["space_id"], user)
        label_ids = art.get("label_ids") or []
        allowed = (
            True
            if not label_ids
            else (
                await svc.policy_call(
                    "POST", "/v1/flow-check", json={"label_ids": label_ids, "readers": [user]}
                )
            )["allowed"]
        )
    except (Upstream, HTTPException) as exc:
        raise HTTPException(404, "no such file") from exc
    if not allowed:
        raise HTTPException(404, "no such file")
    uri = art.get("uri") or ""
    data = None
    if not uri or uri.startswith("inline://"):
        if art.get("inline_content") is None:
            raise HTTPException(404, "artifact content unavailable")
        data = str(art["inline_content"]).encode("utf-8")
    fname = sanitize_filename(art["name"], "download")
    media = (
        (art.get("mime_type") or "").strip() or mimetypes.guess_type(fname)[0] or "application/octet-stream"
    )
    return art, data, fname, media


async def _load_authorized_artifact_bytes(artifact_id: str, user: str) -> tuple[dict, bytes, str, str]:
    art, data, fname, media = await _authorized_artifact(artifact_id, user)
    if data is None:
        try:
            data = await read_artifact(art["uri"])
        except OutsideStorageError as exc:
            raise HTTPException(404, "artifact content unavailable") from exc
    return art, data, fname, media
