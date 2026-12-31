from __future__ import annotations

import re

from fastapi.responses import JSONResponse

from edge_api.uploads.limits import MAX_UPLOAD_BYTES, MAX_ZIP_UPLOAD_BYTES

_UPLOAD_PATH_RE = re.compile(
    r"^(?:/api/spaces/[^/]+/(?:files(?:/zip)?|artifacts/[^/]+/versions)|/api/slide-packs(?:/[^/]+)?)$"
)


_SLIDE_PACK_UPLOAD_RE = re.compile(r"^/api/slide-packs(?:/[^/]+)?$")


_MAX_UPLOAD_HTTP_BYTES = MAX_UPLOAD_BYTES + 262_144


_MAX_ZIP_HTTP_BYTES = MAX_ZIP_UPLOAD_BYTES + 262_144


_MAX_SLIDE_PACK_HTTP_BYTES = 25 * 1024 * 1024


class _UploadSizeLimitMiddleware:
    """Reject oversized file uploads before Starlette/python-multipart spools them to /tmp (M6)."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        path = scope.get("path", "")
        if (
            scope["type"] != "http"
            or scope.get("method") not in ("POST", "PATCH")
            or not _UPLOAD_PATH_RE.match(path)
        ):
            await self.app(scope, receive, send)
            return
        is_zip = path.endswith("/files/zip")
        is_pack = bool(_SLIDE_PACK_UPLOAD_RE.match(path))
        if is_pack:
            limit_bytes = _MAX_SLIDE_PACK_HTTP_BYTES
            limit_mb = _MAX_SLIDE_PACK_HTTP_BYTES // (1024 * 1024)
        elif is_zip:
            limit_bytes = _MAX_ZIP_HTTP_BYTES
            limit_mb = MAX_ZIP_UPLOAD_BYTES // (1024 * 1024)
        else:
            limit_bytes = _MAX_UPLOAD_HTTP_BYTES
            limit_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        cl = headers.get(b"content-length")
        if cl is not None:
            try:
                if int(cl) > limit_bytes:
                    resp = JSONResponse(
                        {"detail": f"file exceeds {limit_mb} MB limit"},
                        status_code=413,
                    )
                    await resp(scope, receive, send)
                    return
            except ValueError:
                pass

        received = 0
        exceeded = False

        async def _limited_receive():
            nonlocal received, exceeded
            msg = await receive()
            if msg.get("type") == "http.request":
                received += len(msg.get("body", b""))
                if received > limit_bytes:
                    exceeded = True
                    raise _UploadTooLargeError()
            return msg

        try:
            await self.app(scope, _limited_receive, send)
        except _UploadTooLargeError:
            if exceeded:
                resp = JSONResponse(
                    {"detail": f"file exceeds {limit_mb} MB limit"},
                    status_code=413,
                )
                await resp(scope, receive, send)


class _UploadTooLargeError(Exception):
    pass
