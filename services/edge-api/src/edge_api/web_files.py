from __future__ import annotations

import mimetypes
import os
import re
import time
from email.utils import formatdate
from pathlib import Path

from fastapi import Request
from fastapi.responses import FileResponse, Response, StreamingResponse

from edge_api.middleware.compression import accepts_encoding

_STATIC_ASSET_EXTS = frozenset(
    {
        ".js",
        ".mjs",
        ".cjs",
        ".wasm",
        ".css",
        ".map",
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".svg",
        ".webp",
        ".ico",
        ".woff",
        ".woff2",
        ".ttf",
        ".json",
    }
)


_SPA_INDEX_HEADERS = {
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


_HOST_RE = re.compile(r"^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$")


def _spa_headers(host: str) -> dict[str, str]:
    """The headers of the app's page. It loads pictures and data only from here, so nothing on it can send data away."""
    known = bool(_HOST_RE.match(host))
    live = f" ws://{host} wss://{host}" if known else ""
    pages = f" {host}/page-content/" if known else ""
    policy = (
        f"frame-src blob:{pages}; object-src 'none'; base-uri 'self'; img-src 'self' data: blob:; "
        "font-src 'self' data:; "
        f"connect-src 'self' blob:{live}"
    )
    return {**_SPA_INDEX_HEADERS, "Content-Security-Policy": policy}


_VITE_HASHED_BUNDLE_RE = re.compile(r"^assets/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]{1,8}$")


_VERSION_QUERY_RE = re.compile(r"^[a-f0-9]{8,32}$")


_STATIC_CACHEABLE_EXTS = frozenset(
    {
        ".wasm",
        ".woff",
        ".woff2",
        ".ttf",
        ".bcmap",
        ".icc",
        ".pfb",
        ".js",
        ".mjs",
        ".css",
        ".svg",
        ".png",
        ".webp",
    }
)


_BUILD_ID_CACHE: tuple[Path, float, int | None, str | None] | None = None


_BUILD_ID_CACHE_TTL = 30.0


def _web_build_id() -> str | None:
    global _BUILD_ID_CACHE
    bid_file = WEB / ".build-id"
    now = time.monotonic()
    cached = _BUILD_ID_CACHE
    if cached is not None and cached[0] == bid_file and (now - cached[1]) < _BUILD_ID_CACHE_TTL:
        return cached[3]
    try:
        st = bid_file.stat()
        mtime_ns = st.st_mtime_ns
    except OSError:
        _BUILD_ID_CACHE = (bid_file, now, None, None)
        return None
    if cached is not None and cached[0] == bid_file and cached[2] == mtime_ns:
        _BUILD_ID_CACHE = (bid_file, now, mtime_ns, cached[3])
        return cached[3]
    try:
        val = bid_file.read_text(encoding="utf-8").strip()
        parsed = val if _VERSION_QUERY_RE.fullmatch(val) else None
    except OSError:
        parsed = None
    _BUILD_ID_CACHE = (bid_file, now, mtime_ns, parsed)
    return parsed


def _static_cache_control(rel_path: str, query_v: str | None, *, build_id: str | None = None) -> str:
    """Immutable 1-year caching for top-level content-hashed Vite bundles and assets matching the deployed build ID
    (?v=<build_id>); ETag-validated no-cache for unversioned or mismatched-version viewer assets."""
    clean = rel_path.lstrip("/")
    if _VITE_HASHED_BUNDLE_RE.fullmatch(clean):
        return "public, max-age=31536000, immutable"
    expected_bid = build_id if build_id is not None else _web_build_id()
    if query_v and expected_bid and query_v == expected_bid and _VERSION_QUERY_RE.fullmatch(query_v):
        return "public, max-age=31536000, immutable"
    return "public, no-cache"


def _etag_matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    norm = etag.removeprefix("W/")
    for cand in if_none_match.split(","):
        c = cand.strip()
        if c == "*":
            return True
        if c.removeprefix("W/") == norm:
            return True
    return False


def _stream_file_chunks(path: Path, chunk_size: int = 65_536):
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(chunk_size)
            if not chunk:
                break
            yield chunk


def _serve_static_file(target: Path, rel_path: str, request: Request) -> Response:
    """Serve a static asset with pre-compressed Brotli/Gzip negotiation, ETag/304 validation, HEAD support,
    and clean headers (never advertising Accept-Ranges on encoded representations)."""
    cache_control = _static_cache_control(rel_path, request.query_params.get("v"))
    media_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    chosen = target
    encoding: str | None = None
    br_path = target.with_name(target.name + ".br")
    gz_path = target.with_name(target.name + ".gz")
    has_variants = br_path.is_file() or gz_path.is_file()
    if "range" not in request.headers:
        ae = request.headers.get("accept-encoding", "")
        if accepts_encoding(ae, "br") and br_path.is_file():
            chosen = br_path
            encoding = "br"
        elif accepts_encoding(ae, "gzip") and gz_path.is_file():
            chosen = gz_path
            encoding = "gzip"

    st = chosen.stat()
    raw_etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
    etag = f"W/{raw_etag}" if encoding else raw_etag
    last_modified = formatdate(st.st_mtime, usegmt=True)
    headers: dict[str, str] = {
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": cache_control,
        "ETag": etag,
        "Last-Modified": last_modified,
    }
    if encoding:
        headers["Content-Encoding"] = encoding
        headers["Vary"] = "Accept-Encoding"
    elif has_variants:
        headers["Vary"] = "Accept-Encoding"

    if _etag_matches(request.headers.get("if-none-match"), etag):
        return Response(b"", status_code=304, headers=headers)

    if request.method == "HEAD":
        head_headers = {**headers, "Content-Length": str(st.st_size)}
        if not encoding:
            head_headers["Accept-Ranges"] = "bytes"
        return Response(b"", status_code=200, media_type=media_type, headers=head_headers)

    if encoding:
        return StreamingResponse(
            _stream_file_chunks(chosen),
            status_code=200,
            media_type=media_type,
            headers={**headers, "Content-Length": str(st.st_size)},
        )
    return FileResponse(chosen, media_type=media_type, headers=headers)


WEB = Path(
    os.environ.get("CONCLAVE_WEB_DIR", Path(__file__).resolve().parents[4] / "web" / "dist" / "browser")
)
