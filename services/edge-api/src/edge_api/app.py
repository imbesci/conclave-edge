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
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

from .auth import auth, bind_core_call
from .clients import Upstream
from .deps import svc
from .doc_worker import disable_process_dumpable
from .file_reader import start_file_reader, stop_file_reader
from .middleware import (
    _JsonSafetyMiddleware,
    _PlainPathMiddleware,
    _redact_validation_errors,
    _SameSiteMiddleware,
    _scrub_surrogates,
    _UploadSizeLimitMiddleware,
)
from .review_worker import start_review_worker
from .routes import (
    access,
    admin_bridges,
    artifacts_files,
    compliance,
    diagrams,
    features,
    file_sources,
    grids,
    memory_skills,
    messages_live,
    monitors,
    notifications,
    reviews,
    runs_approvals,
    scenarios,
    search,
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
        evict_task = (
            asyncio.create_task(_auth_eviction_loop())
            if os.environ.get("CONCLAVE_AUTH_EVICT_STREAM", "1") != "0"
            else None
        )
        try:
            yield
        finally:
            if evict_task is not None:
                evict_task.cancel()
                try:
                    await evict_task
                except asyncio.CancelledError:
                    pass
            auth().close()
            await stop_file_reader()
            await stop_worker()


app = FastAPI(title="conclave-edge", docs_url=None, redoc_url=None, lifespan=_lifespan)
app.add_middleware(_UploadSizeLimitMiddleware)
app.add_middleware(_JsonSafetyMiddleware)
app.add_middleware(_SameSiteMiddleware)
app.add_middleware(_PlainPathMiddleware)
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


@app.get("/healthz")
def healthz() -> dict:
    return {"ok": True}


@app.get("/api/auth/config")
def auth_config() -> dict:
    """Public auth mode hint for the SPA sign-in screen (contains zero secrets)."""
    return {"mode": auth().mode}


app.include_router(spaces.router)
app.include_router(messages_live.router)
app.include_router(runs_approvals.router)
app.include_router(artifacts_files.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(file_sources.router, dependencies=[Depends(features.require_feature("external_file_sources"))])
app.include_router(access.router)
app.include_router(features.router)
app.include_router(compliance.router)
app.include_router(memory_skills.router)
app.include_router(admin_bridges.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(grids.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(verification.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(search.router)
app.include_router(monitors.router, dependencies=[Depends(features.require_feature("automations.monitors"))])
app.include_router(notifications.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(reviews.router, dependencies=[Depends(features.require_feature_by_path)])
app.include_router(scenarios.router, dependencies=[Depends(features.require_feature("calculators"))])
app.include_router(diagrams.router, dependencies=[Depends(features.require_feature("diagrams"))])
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
    live = f" ws://{host} wss://{host}" if _HOST_RE.match(host) else ""
    policy = (
        "frame-src blob:; object-src 'none'; base-uri 'self'; img-src 'self' data: blob:; "
        "font-src 'self' data:; "
        f"connect-src 'self' blob:{live}"
    )
    return {**_SPA_INDEX_HEADERS, "Content-Security-Policy": policy}


WEB = Path(os.environ.get("CONCLAVE_WEB_DIR", Path(__file__).resolve().parents[4] / "web" / "dist" / "browser"))
if (WEB / "index.html").is_file():

    @app.get("/{path:path}", include_in_schema=False)
    async def web(path: str, request: Request) -> FileResponse:
        """The Angular app: real files as they are, 404 for missing static assets, CSP-hardened index.html for SPA routes."""
        if "\x00" in path:
            raise HTTPException(400, "invalid path")
        # HIGH 2: Always apply strict SPA CSP headers whether requested as `/`, `/index.html`, `/INDEX.HTML`, or any client route!
        norm = path.strip("/").lower()
        page_headers = _spa_headers(request.headers.get("host", ""))
        if norm == "api" or norm.startswith("api/"):
            raise HTTPException(404, "not found")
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
            return FileResponse(target, headers={"X-Content-Type-Options": "nosniff"})
        # H3: Never return index.html for missing .js/.wasm/.css worker or asset files!
        if Path(path).suffix.lower() in _STATIC_ASSET_EXTS:
            raise HTTPException(404, "asset not found")
        return FileResponse(WEB / "index.html", headers=page_headers)


def main() -> None:
    import uvicorn

    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8080")), proxy_headers=True)
