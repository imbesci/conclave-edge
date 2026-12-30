"""ASGI safety middlewares (upload size limits, JSON depth/constant guards) and error redaction."""

from __future__ import annotations

import asyncio
import gzip
import json
import math
import re
from typing import Any
from urllib.parse import unquote, urlparse

from fastapi.responses import JSONResponse

from .deps import request_space_cache
from .uploads import MAX_UPLOAD_BYTES, MAX_ZIP_UPLOAD_BYTES

_UPLOAD_PATH_RE = re.compile(
    r"^(?:/api/spaces/[^/]+/(?:files(?:/zip)?|artifacts/[^/]+/versions)|/api/slide-packs(?:/[^/]+)?)$"
)
_SLIDE_PACK_UPLOAD_RE = re.compile(r"^/api/slide-packs(?:/[^/]+)?$")
_MAX_UPLOAD_HTTP_BYTES = MAX_UPLOAD_BYTES + 262_144
_MAX_ZIP_HTTP_BYTES = MAX_ZIP_UPLOAD_BYTES + 262_144
_MAX_SLIDE_PACK_HTTP_BYTES = 25 * 1024 * 1024  # M10: slide packs have a 9.5 MB asset cap + multipart headroom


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
        if not accepts_encoding(ae, "gzip") or b"range" in req_headers or _ARTIFACT_BYTES_PATH_RE.fullmatch(path):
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
                    # Avoid buffering large streaming bodies (> 4 MB); flush uncompressed if streamed.
                    if sum(len(c) for c in body_chunks) > 4 * 1024 * 1024:
                        passthrough = True
                        await send(start_message)
                        await send({"type": "http.response.body", "body": b"".join(body_chunks), "more_body": True})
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


class _UploadSizeLimitMiddleware:
    """Reject oversized file uploads before Starlette/python-multipart spools them to /tmp (M6)."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        path = scope.get("path", "")
        if scope["type"] != "http" or scope.get("method") not in ("POST", "PATCH") or not _UPLOAD_PATH_RE.match(path):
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


_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# Called from outside the app on purpose; each carries its own proof (a signature, or the token in the email).
_CROSS_SITE_RE = re.compile(r"^/api/(?:bridges/[^/]+/webhook|events/ingest/[^/]+|notifications/unsubscribe)$")


def same_host(origin: str, host: str) -> bool:
    netloc = urlparse(origin).netloc
    return bool(netloc) and netloc.lower() == host.lower()


class _SameSiteMiddleware:
    """Refuse changes that a page on another website makes a signed-in browser send.

    Behind the load balancer a person is known by a cookie that browsers also send with such requests. Browsers say where
    a request comes from in ``Sec-Fetch-Site`` (on https and localhost), and in ``Origin`` otherwise.
    """

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if (
            scope["type"] == "http"
            and scope.get("method") not in _SAFE_METHODS
            and not _CROSS_SITE_RE.match(scope.get("path", ""))
        ):
            headers = {k.lower(): v.decode("latin-1").strip() for k, v in scope.get("headers", [])}
            site, origin = headers.get(b"sec-fetch-site"), headers.get(b"origin")
            if site:
                refused = site.lower() not in ("same-origin", "none")
            else:
                refused = origin is not None and not same_host(origin, headers.get(b"host", ""))
            if refused:
                resp = JSONResponse({"detail": "This request came from another website."}, status_code=403)
                await resp(scope, receive, send)
                return
        await self.app(scope, receive, send)


class _RequestScopeMiddleware:
    """Bind a fresh per-HTTP-request space memoization cache (never shared across requests or WebSockets)."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        with request_space_cache():
            await self.app(scope, receive, send)


class _PlainPathMiddleware:
    """Answer 404 to paths whose parts could change meaning when they are put into the address of an internal service."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if any(c in path for c in "?#\\%") or any(part in (".", "..") for part in path.split("/")):
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 4404})
                    return
                await JSONResponse({"detail": "Not Found"}, status_code=404)(scope, receive, send)
                return
        await self.app(scope, receive, send)


MAX_JSON_DEPTH = 32
MAX_JSON_BODY_BYTES = 8 * 1024 * 1024


def _reject_json_constant(token: str) -> Any:
    raise ValueError(f"non-finite JSON constant not permitted: {token}")


def _validate_json_tree(value: Any, *, check_strings: bool = True) -> str | None:
    """Reject NUL bytes, lone UTF-16 surrogates, non-finite floats, extreme depth (>32), and huge trees (B3/MEDIUM-4/M13)."""
    stack: list[tuple[Any, int]] = [(value, 0)]
    steps = 0
    while stack:
        cur, depth = stack.pop()
        if depth > MAX_JSON_DEPTH:
            return f"JSON payload exceeds maximum nesting depth ({MAX_JSON_DEPTH})"
        steps += 1
        if steps > 100_000:
            return "JSON payload exceeds maximum complexity"
        if isinstance(cur, str):
            if check_strings:
                if "\x00" in cur:
                    return "NUL bytes are not permitted in text fields"
                if not cur.isascii():
                    try:
                        cur.encode("utf-8")
                    except UnicodeEncodeError:
                        return "invalid Unicode surrogate in text field"
        elif isinstance(cur, float):
            if not math.isfinite(cur):
                return "non-finite float (NaN/Infinity) is not permitted in JSON"
        elif isinstance(cur, dict):
            if cur:
                nd = depth + 1
                if nd > MAX_JSON_DEPTH:
                    return f"JSON payload exceeds maximum nesting depth ({MAX_JSON_DEPTH})"
                if check_strings:
                    for k, v in cur.items():
                        stack.append((k, nd))
                        stack.append((v, nd))
                else:
                    for v in cur.values():
                        steps += 1  # key
                        if isinstance(v, (dict, list, float)):
                            stack.append((v, nd))
                        else:
                            steps += 1
                    if steps > 100_000:
                        return "JSON payload exceeds maximum complexity"
        elif isinstance(cur, list) and cur:
            nd = depth + 1
            if nd > MAX_JSON_DEPTH:
                return f"JSON payload exceeds maximum nesting depth ({MAX_JSON_DEPTH})"
            if check_strings:
                for item in cur:
                    stack.append((item, nd))
            else:
                for item in cur:
                    if isinstance(item, (dict, list, float)):
                        stack.append((item, nd))
                    else:
                        steps += 1
                if steps > 100_000:
                    return "JSON payload exceeds maximum complexity"
    return None


class _JsonSafetyMiddleware:
    """Reject NUL bytes in path/query and NaN/Infinity, NUL, lone surrogates, or deep nesting (>32) in JSON bodies."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        raw_path = unquote(scope.get("path", ""))
        raw_qs = unquote(scope.get("query_string", b"").decode("latin-1"))
        if "\x00" in raw_path or "\x00" in raw_qs:
            resp = JSONResponse({"detail": "NUL bytes are not permitted in request path or query"}, status_code=400)
            await resp(scope, receive, send)
            return
        if scope.get("method") not in ("POST", "PUT", "PATCH"):
            await self.app(scope, receive, send)
            return
        # Public webhook ingest enforces its own 256 KB streaming cap and parses JSON in core only AFTER
        # cryptographic HMAC/bearer authentication (L3: avoid unauthenticated 8 MB JSON parsing pre-auth).
        if scope.get("path", "").startswith("/api/events/ingest/"):
            await self.app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        ct = headers.get(b"content-type", b"").decode("latin-1").split(";", 1)[0].strip().lower()
        if ct != "application/json" and not ct.endswith("+json"):
            await self.app(scope, receive, send)
            return
        chunks: list[bytes] = []
        total = 0
        more = True
        while more:
            msg = await receive()
            if msg.get("type") != "http.request":
                break
            part = msg.get("body", b"")
            if part:
                total += len(part)
                if total > MAX_JSON_BODY_BYTES:
                    resp = JSONResponse({"detail": "JSON request body exceeds 8 MB limit"}, status_code=413)
                    await resp(scope, receive, send)
                    return
                chunks.append(part)
            more = bool(msg.get("more_body", False))
        raw = b"".join(chunks)
        if raw:
            try:
                parsed = json.loads(raw, parse_constant=_reject_json_constant)
            except (ValueError, RecursionError) as exc:
                if isinstance(exc, json.JSONDecodeError):
                    pass
                else:
                    resp = JSONResponse({"detail": str(exc) or "invalid JSON payload"}, status_code=400)
                    await resp(scope, receive, send)
                    return
            else:
                # Include b"\xed" because json.loads(bytes) uses surrogatepass (raw UTF-8 surrogates start with 0xED),
                # and b"\x00" also covers UTF-16/UTF-32 JSON payloads.
                needs_str_check = (b"\x00" in raw) or (b"\\u" in raw) or (b"\xed" in raw)
                err = _validate_json_tree(parsed, check_strings=needs_str_check)
                if err:
                    resp = JSONResponse({"detail": err}, status_code=400)
                    await resp(scope, receive, send)
                    return

        sent = False

        async def _replay_receive():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": raw, "more_body": False}
            return {"type": "http.request", "body": b"", "more_body": False}

        await self.app(scope, _replay_receive, send)




def _scrub_surrogates(val: Any) -> Any:
    if isinstance(val, str):
        return val.encode("utf-8", errors="backslashreplace").decode("utf-8")
    if isinstance(val, dict):
        return {_scrub_surrogates(k): _scrub_surrogates(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_scrub_surrogates(x) for x in val]
    if isinstance(val, tuple):
        return tuple(_scrub_surrogates(x) for x in val)
    return val


_SENSITIVE_FIELDS = frozenset({"api_key", "secret", "password", "token", "signing_secret"})
_SENSITIVE_PATH_PARTS = ("provider-secrets", "/auth/", "/scim/", "channel-bindings", "event-sources", "my-token", "/secret")


def _redact_validation_errors(errs: Any, path: str = "") -> Any:
    if not isinstance(errs, list):
        return errs
    sensitive_route = any(part in path for part in _SENSITIVE_PATH_PARTS)
    out = []
    for err in errs:
        if isinstance(err, dict):
            loc = err.get("loc") or ()
            is_body_root = tuple(str(p).lower() for p in loc) == ("body",)
            if (
                sensitive_route
                or is_body_root
                or any(str(part).lower() in _SENSITIVE_FIELDS for part in loc)
            ):
                err = {k: ("[REDACTED]" if k == "input" else v) for k, v in err.items()}
            elif isinstance(err.get("input"), dict):
                err = {
                    **err,
                    "input": {
                        k: ("[REDACTED]" if str(k).lower() in _SENSITIVE_FIELDS else v)
                        for k, v in err["input"].items()
                    },
                }
        out.append(err)
    return out
