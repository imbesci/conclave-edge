"""ASGI safety middlewares (upload size limits, JSON depth/constant guards) and error redaction."""

from __future__ import annotations

import asyncio
import gzip
import re
from typing import Any

_GZIP_CONTENT_TYPES = (
    "application/json",
    "text/plain",
    "text/html",
    "text/css",
    "text/javascript",
    "application/javascript",
    "image/svg+xml",
    "application/wasm",
)


def accepts_encoding(header: str, encoding: str) -> bool:
    """RFC 9110 Accept-Encoding check respecting q-values (e.g. ``br;q=0`` rejects Brotli)."""
    if not header:
        return False
    want = encoding.lower()
    wildcard_q: float | None = None
    for part in header.split(","):
        tok = part.strip()
        if not tok:
            continue
        segs = [s.strip() for s in tok.split(";")]
        name = segs[0].lower()
        q = 1.0
        for param in segs[1:]:
            if param.lower().startswith("q="):
                try:
                    q = float(param[2:].strip())
                except ValueError:
                    q = 0.0
        if name == want:
            return q > 0.0
        if name == "*":
            wildcard_q = q
    return bool(wildcard_q is not None and wildcard_q > 0.0)


_ARTIFACT_BYTES_PATH_RE = re.compile(r"^/api/artifacts/[^/]+(?:/content)?$")


class _SafeGZipMiddleware:
    """Gzip-compress compressible responses >= 1 KB while never buffering SSE streams, Range/206 responses,
    artifact download/content streams, or pre-compressed static assets (which already set Content-Encoding)."""

    def __init__(self, asgi_app, *, minimum_size: int = 1024) -> None:
        self.app = asgi_app
        self.minimum_size = minimum_size

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope.get("method") == "HEAD":
            await self.app(scope, receive, send)
            return
        req_headers = {k.lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        ae = req_headers.get(b"accept-encoding", "")
        path = scope.get("path", "")
        if (
            not accepts_encoding(ae, "gzip")
            or b"range" in req_headers
            or _ARTIFACT_BYTES_PATH_RE.fullmatch(path)
        ):
            await self.app(scope, receive, send)
            return

        start_message: dict[str, Any] | None = None
        passthrough = False
        body_chunks: list[bytes] = []

        async def _send(message: dict[str, Any]) -> None:
            nonlocal start_message, passthrough
            mtype = message.get("type")
            if mtype == "http.response.start":
                status = int(message.get("status", 200))
                hdrs = {k.lower(): v.decode("latin-1") for k, v in message.get("headers", [])}
                ctype = hdrs.get(b"content-type", "").split(";", 1)[0].strip().lower()
                already_encoded = b"content-encoding" in hdrs
                compressible = (
                    status == 200
                    and not already_encoded
                    and ctype != "text/event-stream"
                    and (ctype.startswith(_GZIP_CONTENT_TYPES) or ctype.endswith("+json"))
                )
                if not compressible:
                    passthrough = True
                    await send(message)
                    return
                start_message = message
                return

            if mtype == "http.response.body":
                if passthrough or start_message is None:
                    await send(message)
                    return
                chunk = message.get("body", b"")
                if chunk:
                    body_chunks.append(chunk)
                if message.get("more_body", False):
                    if sum(len(c) for c in body_chunks) > 4 * 1024 * 1024:
                        passthrough = True
                        await send(start_message)
                        await send(
                            {"type": "http.response.body", "body": b"".join(body_chunks), "more_body": True}
                        )
                        body_chunks.clear()
                    return

                raw = b"".join(body_chunks)
                body_chunks.clear()
                orig_headers = list(start_message.get("headers", []))
                if len(raw) < self.minimum_size:
                    await send(start_message)
                    await send({"type": "http.response.body", "body": raw, "more_body": False})
                    return
                compressed = (
                    await asyncio.to_thread(gzip.compress, raw, 1)
                    if len(raw) >= 65_536
                    else gzip.compress(raw, compresslevel=1)
                )
                if len(compressed) >= len(raw):
                    await send(start_message)
                    await send({"type": "http.response.body", "body": raw, "more_body": False})
                    return

                new_headers: list[tuple[bytes, bytes]] = []
                has_vary = False
                for k, v in orig_headers:
                    lk = k.lower()
                    if lk in (b"content-length", b"accept-ranges"):
                        continue
                    if lk == b"etag" and not v.startswith(b"W/"):
                        v = b"W/" + v
                    if lk == b"vary":
                        has_vary = True
                        if b"accept-encoding" not in v.lower():
                            v = v + b", Accept-Encoding"
                    new_headers.append((k, v))
                new_headers.append((b"content-encoding", b"gzip"))
                new_headers.append((b"content-length", str(len(compressed)).encode("ascii")))
                if not has_vary:
                    new_headers.append((b"vary", b"Accept-Encoding"))
                await send({**start_message, "headers": new_headers})
                await send({"type": "http.response.body", "body": compressed, "more_body": False})
                return

            await send(message)

        await self.app(scope, receive, _send)
