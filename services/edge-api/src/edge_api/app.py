"""The edge API: everything a signed-in person's browser does, checked against who they are.

The edge holds no data and makes no access decisions of its own beyond membership: core decides scope, filters
messages per viewer, runs the flow check on delivery and sharing, and keeps approvals; the agents API runs tasks.
A space you aren't in answers 404, the same as one that doesn't exist.
"""

from __future__ import annotations

import asyncio
import logging
import mimetypes
import os
import re
import time
from contextlib import asynccontextmanager
from email.utils import formatdate
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

from .auth import auth, bind_core_call, close_auth_http_clients
from .clients import Upstream
from .deps import svc
from .doc_worker import disable_process_dumpable, shutdown_doc_worker_pool, warm_doc_worker_pool
from .file_reader import start_file_reader, stop_file_reader
from .file_sources import close_file_sources_clients
from .middleware import (
    _JsonSafetyMiddleware,
    _PlainPathMiddleware,
    _redact_validation_errors,
    _RequestScopeMiddleware,
    _SafeGZipMiddleware,
    _SameSiteMiddleware,
    _scrub_surrogates,
    _UploadSizeLimitMiddleware,
    accepts_encoding,
)
from .review_worker import start_review_worker
from .routes import (
    access,
    admin_bridges,
    admin_runs,
    agent_ops,
    artifacts_files,
    board,
    compliance,
    diagrams,
    features,
    file_sources,
    grids,
    memory_skills,
    messages_live,
    monitors,
    notifications,
    pages,
    reviews,
    runs_approvals,
    scenarios,
    search,
    slide_packs,
    spaces,
    verification,
    workflows_events,
)

# Ensure self-hosted Extend-HQ WASM binaries always serve with application/wasm.
mimetypes.add_type("application/wasm", ".wasm")


log = logging.getLogger("conclave.edge.app")


async def _auth_eviction_loop() -> None:
    """Subscribe to core's cluster-wide auth eviction SSE stream so SCIM revocations drop L1 across all pods immediately."""
    backoff = 0.5
    seen_ready = False
    while True:
        try:
            async for ev in svc.core_sse("/v1/auth/evictions/stream"):
                backoff = 0.5
                if not isinstance(ev, dict):
                    continue
                etype = ev.get("type")
                if etype == "ready":
                    # M-2: On every reconnect, flush L1 so any eviction missed while disconnected cannot linger.
                    auth().set_eviction_stream_connected(True, reconnected=seen_ready)
                    if seen_ready:
                        auth().evict_all()
                    seen_ready = True
                elif etype == "auth_evict":
                    auth().evict_oid(
                        external_oid=ev.get("external_oid"),
                        principal_id=ev.get("principal_id"),
                    )
            # M-3: Clean EOF from upstream must still back off instead of tight-spinning.
            auth().set_eviction_stream_connected(False)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2.0, 10.0)
        except asyncio.CancelledError:
            auth().set_eviction_stream_connected(False)
            return
        except Exception as exc:  # noqa: BLE001 - M-3: catch all stream errors (e.g. httpx.StreamError) so loop never dies
            auth().set_eviction_stream_connected(False)
            log.warning("auth eviction SSE reconnecting in %.1fs: %s", backoff, exc)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2.0, 10.0)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    # Prevent same-UID child parser processes from inspecting /proc/<ppid>/environ on Linux (H3).
    disable_process_dumpable()
    # Validate auth configuration eagerly at startup rather than failing lazily on ready pods (H4).
    auth()
    async with svc.connected():
        stop_worker = start_review_worker()
        start_file_reader()
        warm_task = asyncio.create_task(warm_doc_worker_pool(1))
        evict_task = (
            asyncio.create_task(_auth_eviction_loop())
            if os.environ.get("CONCLAVE_AUTH_EVICT_STREAM", "1") != "0"
            else None
        )
        try:
            yield
        finally:
            if not warm_task.done():
                warm_task.cancel()
                try:
                    await warm_task
                except asyncio.CancelledError:
                    pass
            if evict_task is not None:
                evict_task.cancel()
                try:
                    await evict_task
                except asyncio.CancelledError:
                    pass
            auth().close()
            await stop_file_reader()
            await stop_worker()
            await shutdown_doc_worker_pool()
            await close_file_sources_clients()
            await close_auth_http_clients()


from conclave_edge_obs import instrument_asgi_app, setup_telemetry

_EDGE_SERVICE = os.environ.get("OTEL_SERVICE_NAME") or "conclave-edge-api"
setup_telemetry(_EDGE_SERVICE)

app = FastAPI(
    title="conclave-edge",
    docs_url=None,
    redoc_url=None,
    lifespan=_lifespan,
    telemetry={"tracing": False, "operation_spans": False, "logs": False, "metrics": False},
)
app.add_middleware(_RequestScopeMiddleware)
app.add_middleware(_SafeGZipMiddleware)
app.add_middleware(_UploadSizeLimitMiddleware)
app.add_middleware(_JsonSafetyMiddleware)
app.add_middleware(_SameSiteMiddleware)
app.add_middleware(_PlainPathMiddleware)
instrument_asgi_app(app, service_name=_EDGE_SERVICE)
bind_core_call(svc.core)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc: RequestValidationError):
    errs = _redact_validation_errors(
        _scrub_surrogates(jsonable_encoder(_scrub_surrogates(exc.errors()))),
        path=str(request.url.path),
    )
    if any(isinstance(e, dict) and e.get("type") == "string_unicode" for e in errs):
        return JSONResponse({"detail": "invalid unicode surrogate in request body"}, status_code=400)
    return JSONResponse({"detail": errs}, status_code=422)


@app.exception_handler(Upstream)
async def upstream_error(_request, exc: Upstream):
    status = exc.status if exc.status in (400, 401, 403, 404, 409, 413, 422, 429) else 502
    return JSONResponse({"detail": exc.detail}, status_code=status)


@app.api_route("/healthz", methods=["GET", "HEAD"])
def healthz() -> dict:
    return {"ok": True}


@app.get("/api/auth/config")
def auth_config() -> dict:
    """Public auth mode hint for the SPA sign-in screen (contains zero secrets)."""
    return {"mode": auth().mode}


app.include_router(spaces.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(messages_live.router)
app.include_router(runs_approvals.router)
app.include_router(artifacts_files.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(file_sources.router, dependencies=[Depends(features.require_feature("external_file_sources"))])
app.include_router(access.router)
app.include_router(admin_runs.router)
app.include_router(features.router)
app.include_router(compliance.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(memory_skills.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(slide_packs.router, dependencies=[Depends(features.require_feature("office_deliverables"))])
app.include_router(admin_bridges.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(agent_ops.router)
app.include_router(grids.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(verification.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(search.router)
app.include_router(monitors.router, dependencies=[Depends(features.require_feature("monitors"))])
app.include_router(notifications.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(reviews.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(scenarios.router, dependencies=[Depends(features.require_feature("calculators"))])
app.include_router(diagrams.router, dependencies=[Depends(features.require_feature("diagrams"))])
app.include_router(pages.router)
app.include_router(board.router)
app.include_router(workflows_events.router, dependencies=[Depends(features.require_feature_by_path)])


# ---------------------------------------------------------------- the web app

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
# H2: Strict frame-src on the parent SPA blocks sandboxed srcdoc iframes from exfiltrating via location= or meta-refresh
# to ANY http/https origin while still permitting about:srcdoc previews and blob: PDF viewers.
_SPA_INDEX_HEADERS = {
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}

_HOST_RE = re.compile(r"^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$")


def _spa_headers(host: str) -> dict[str, str]:
    """The headers of the app's page. It loads pictures and data only from here, so nothing on it can send data away."""
    # Older Safari doesn't count this host's WebSocket as 'self'.
    known = bool(_HOST_RE.match(host))
    live = f" ws://{host} wss://{host}" if known else ""
    pages = f" {host}/page-content/" if known else ""  # published pages, sealed by their own headers
    policy = (
        f"frame-src blob:{pages}; object-src 'none'; base-uri 'self'; img-src 'self' data: blob:; "
        "font-src 'self' data:; "
        f"connect-src 'self' blob:{live}"
    )
    return {**_SPA_INDEX_HEADERS, "Content-Security-Policy": policy}


# Top-level Vite content-hashed chunks only (e.g. assets/index-XOh3_2KO.js); never matches unhashed subdirectory
# files like assets/pdf/cmaps/78-RKSJ-H.bcmap or assets/excalidraw/fonts/Assistant-Regular.woff2.
_VITE_HASHED_BUNDLE_RE = re.compile(r"^assets/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]{1,8}$")
_VERSION_QUERY_RE = re.compile(r"^[a-f0-9]{8,32}$")
_STATIC_CACHEABLE_EXTS = frozenset({".wasm", ".woff", ".woff2", ".ttf", ".bcmap", ".icc", ".pfb", ".js", ".mjs", ".css", ".svg", ".png", ".webp"})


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
        # Stream pre-compressed variant without Starlette FileResponse's unconditional Accept-Ranges header.
        return StreamingResponse(
            _stream_file_chunks(chosen),
            status_code=200,
            media_type=media_type,
            headers={**headers, "Content-Length": str(st.st_size)},
        )
    return FileResponse(chosen, media_type=media_type, headers=headers)


WEB = Path(os.environ.get("CONCLAVE_WEB_DIR", Path(__file__).resolve().parents[4] / "web" / "dist" / "browser"))
if (WEB / "index.html").is_file():

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def web(path: str, request: Request) -> Response:
        """The web app: real files as they are (with Brotli/Gzip + ETag/304 + caching), 404 for missing static assets
        or direct .br/.gz sidecars, CSP-hardened index.html for SPA routes."""
        if "\x00" in path:
            raise HTTPException(400, "invalid path")
        # HIGH 2: Always apply strict SPA CSP headers whether requested as `/`, `/index.html`, `/INDEX.HTML`, or any client route!
        norm = path.strip("/").lower()
        page_headers = _spa_headers(request.headers.get("host", ""))
        if norm == "api" or norm.startswith("api/"):
            raise HTTPException(404, "not found")
        if norm.endswith((".br", ".gz")) or Path(norm).name.startswith("."):
            raise HTTPException(404, "asset not found")
        if not norm or norm == "index.html":
            return FileResponse(WEB / "index.html", headers=page_headers)
        web_root = WEB.resolve()
        try:
            target = (WEB / path).resolve()
        except (ValueError, OSError) as exc:
            raise HTTPException(400, "invalid path") from exc
        if target.is_file() and target.is_relative_to(web_root):
            if target.name.lower() == "index.html" and target.parent == web_root:
                return FileResponse(WEB / "index.html", headers=page_headers)
            if target.name == "sw.js" and target.parent == web_root:
                return FileResponse(
                    target, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache"}
                )
            return _serve_static_file(target, path, request)
        # H3: Never return index.html for missing .js/.wasm/.css worker or asset files!
        if Path(path).suffix.lower() in _STATIC_ASSET_EXTS:
            raise HTTPException(404, "asset not found")
        return FileResponse(WEB / "index.html", headers=page_headers)


def main() -> None:
    import uvicorn

    uvicorn.run(
        app,
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "8080")),
        proxy_headers=True,
        log_config=None,
    )
