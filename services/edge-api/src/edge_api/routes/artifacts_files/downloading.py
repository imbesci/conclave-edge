from __future__ import annotations

import re
from typing import Literal

from fastapi import Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse

from edge_api.auth.current import current_user
from edge_api.clients.artifact_storage import (
    OutsideStorageError,
    open_artifact,
    open_artifact_range,
    stat_artifact,
)
from edge_api.routes.artifacts_files.access import _authorized_artifact, _needs_sandbox
from edge_api.routes.artifacts_files.router import router
from edge_api.uploads.names import content_disposition

_SINGLE_RANGE_RE = re.compile(r"^\s*bytes=(\d{0,18})-(\d{0,18})\s*$", re.IGNORECASE)


def _parse_byte_range(
    range_header: str | None, total_size: int
) -> tuple[int, int] | Literal["unsatisfiable"] | None:
    """Parse a single RFC 9110 ``Range: bytes=...`` header.

    Returns ``(start, end)`` inclusive for a valid satisfiable single range, ``"unsatisfiable"`` for a valid
    range outside ``[0, total_size - 1]`` (416), or ``None`` for absent/multi-range/syntactically invalid headers (200).
    """
    if not range_header:
        return None
    m = _SINGLE_RANGE_RE.match(range_header)
    if not m:
        return None
    raw_start, raw_end = m.group(1), m.group(2)
    if not raw_start and not raw_end:
        return None
    if raw_start and raw_end and int(raw_end) < int(raw_start):
        return None
    if total_size <= 0:
        return "unsatisfiable"
    if not raw_start:
        suffix = int(raw_end)
        if suffix <= 0:
            return "unsatisfiable"
        start = max(0, total_size - suffix)
        end = total_size - 1
        return start, end
    start = int(raw_start)
    if start >= total_size:
        return "unsatisfiable"
    end = min(int(raw_end), total_size - 1) if raw_end else total_size - 1
    return start, end


def _is_s3_invalid_range(exc: BaseException) -> bool:
    try:
        from botocore.exceptions import ClientError
    except ImportError:
        return False
    if not isinstance(exc, ClientError):
        return False
    resp = exc.response if isinstance(exc.response, dict) else {}
    code = str((resp.get("Error") or {}).get("Code") or "")
    status = (resp.get("ResponseMetadata") or {}).get("HTTPStatusCode")
    return code == "InvalidRange" or status == 416


async def _stream_file_blocks(art: dict, media: str, head_only: bool, eff_range, base_headers) -> Response:
    try:
        if head_only or eff_range:
            known_size = art.get("size_bytes")
            used_known_size = False
            if not head_only and isinstance(known_size, int) and known_size > 0:
                total_size = known_size
                used_known_size = True
            else:
                total_size = await stat_artifact(art["uri"])
            if head_only:
                return Response(
                    b"",
                    status_code=200,
                    media_type=media,
                    headers={**base_headers, "Content-Length": str(total_size)},
                )
            parsed_range = _parse_byte_range(eff_range, total_size)
            if parsed_range == "unsatisfiable" and used_known_size:
                total_size = await stat_artifact(art["uri"])
                parsed_range = _parse_byte_range(eff_range, total_size)
            if parsed_range == "unsatisfiable":
                return Response(
                    b"",
                    status_code=416,
                    headers={
                        "Content-Range": f"bytes */{total_size}",
                        "Accept-Ranges": "bytes",
                        "Cache-Control": "private, no-store",
                    },
                )
            if parsed_range is not None:
                start, end = parsed_range
                try:
                    blocks = await open_artifact_range(art["uri"], start, end)
                except Exception as exc:
                    if not (used_known_size and _is_s3_invalid_range(exc)):
                        raise
                    total_size = await stat_artifact(art["uri"])
                    parsed_range = _parse_byte_range(eff_range, total_size)
                    if parsed_range == "unsatisfiable":
                        return Response(
                            b"",
                            status_code=416,
                            headers={
                                "Content-Range": f"bytes */{total_size}",
                                "Accept-Ranges": "bytes",
                                "Cache-Control": "private, no-store",
                            },
                        )
                    if parsed_range is None:
                        size, blocks = await open_artifact(art["uri"])
                        return StreamingResponse(
                            blocks,
                            media_type=media,
                            headers={**base_headers, "Content-Length": str(size)},
                        )
                    start, end = parsed_range
                    blocks = await open_artifact_range(art["uri"], start, end)
                return StreamingResponse(
                    blocks,
                    status_code=206,
                    media_type=media,
                    headers={
                        **base_headers,
                        "Content-Range": f"bytes {start}-{end}/{total_size}",
                        "Content-Length": str(end - start + 1),
                    },
                )
        size, blocks = await open_artifact(art["uri"])
    except (OutsideStorageError, FileNotFoundError) as exc:
        raise HTTPException(404, "artifact content unavailable") from exc
    return StreamingResponse(blocks, media_type=media, headers={**base_headers, "Content-Length": str(size)})


async def _send_artifact(
    art: dict,
    data: bytes | None,
    media: str,
    headers: dict[str, str],
    *,
    range_header: str | None = None,
    if_range: str | None = None,
    head_only: bool = False,
) -> Response:
    eff_range = None if (if_range and if_range.strip()) else range_header
    base_headers = {**headers, "Accept-Ranges": "bytes"}
    if data is not None:
        total_size = len(data)
        if head_only:
            return Response(
                b"",
                status_code=200,
                media_type=media,
                headers={**base_headers, "Content-Length": str(total_size)},
            )
        parsed_range = _parse_byte_range(eff_range, total_size)
        if parsed_range == "unsatisfiable":
            return Response(
                b"",
                status_code=416,
                headers={
                    "Content-Range": f"bytes */{total_size}",
                    "Accept-Ranges": "bytes",
                    "Cache-Control": "private, no-store",
                },
            )
        if parsed_range is not None:
            start, end = parsed_range
            chunk = data[start : end + 1]
            return Response(
                chunk,
                status_code=206,
                media_type=media,
                headers={
                    **base_headers,
                    "Content-Range": f"bytes {start}-{end}/{total_size}",
                    "Content-Length": str(len(chunk)),
                },
            )
        return Response(
            data,
            media_type=media,
            headers={**base_headers, "Content-Length": str(total_size)},
        )

    return await _stream_file_blocks(art, media, head_only, eff_range, base_headers)


@router.head("/api/artifacts/{artifact_id}")
async def download_head(artifact_id: str, user: str = Depends(current_user)) -> Response:
    art, data, fname, media = await _authorized_artifact(artifact_id, user)
    return await _send_artifact(
        art,
        data,
        media,
        {
            "Content-Disposition": content_disposition("attachment", fname),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
        head_only=True,
    )


@router.get("/api/artifacts/{artifact_id}")
async def download(artifact_id: str, request: Request, user: str = Depends(current_user)) -> Response:
    art, data, fname, media = await _authorized_artifact(artifact_id, user)
    return await _send_artifact(
        art,
        data,
        media,
        {
            "Content-Disposition": content_disposition("attachment", fname),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
        range_header=request.headers.get("range"),
        if_range=request.headers.get("if-range"),
    )


def _inline_content_headers(fname: str, media: str) -> dict[str, str]:
    headers = {
        "Content-Disposition": content_disposition("inline", fname),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    if _needs_sandbox(media):
        headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return headers


@router.head("/api/artifacts/{artifact_id}/content")
async def artifact_inline_content_head(artifact_id: str, user: str = Depends(current_user)) -> Response:
    """Advertise Content-Length and Accept-Ranges for streaming PDF/media clients under the same auth & flow-check."""
    art, data, fname, media = await _authorized_artifact(artifact_id, user)
    return await _send_artifact(art, data, media, _inline_content_headers(fname, media), head_only=True)


@router.get("/api/artifacts/{artifact_id}/content")
async def artifact_inline_content(
    artifact_id: str, request: Request, user: str = Depends(current_user)
) -> Response:
    """Serve authorized artifact bytes inline (with RFC 9110 Range / 206 Partial Content support for streaming PDFs).

    Enforces membership, private-room joined_epoch, viewer_permitted, and live flow-check; forces a
    sandboxed `default-src 'none'` CSP on all but PDFs and pictures so direct navigation can never run script in Edge's origin.
    """
    art, data, fname, media = await _authorized_artifact(artifact_id, user)
    return await _send_artifact(
        art,
        data,
        media,
        _inline_content_headers(fname, media),
        range_header=request.headers.get("range"),
        if_range=request.headers.get("if-range"),
    )
