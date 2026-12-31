"""The edge API: everything a signed-in person's browser does, checked against who they are.

The edge holds no data and makes no access decisions of its own beyond membership: core decides scope, filters
messages per viewer, runs the flow check on delivery and sharing, and keeps approvals; the agents API runs tasks.
A space you aren't in answers 404, the same as one that doesn't exist.
"""

from __future__ import annotations

import os
from pathlib import Path

from conclave_edge_obs import instrument_asgi_app, setup_telemetry
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response

from edge_api.auth.current import auth, bind_core_call
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.middleware.compression import _SafeGZipMiddleware
from edge_api.middleware.json_safety import (
    _JsonSafetyMiddleware,
    _redact_validation_errors,
    _scrub_surrogates,
)
from edge_api.middleware.request_scope import _PlainPathMiddleware, _RequestScopeMiddleware
from edge_api.middleware.same_site import _SameSiteMiddleware
from edge_api.middleware.upload_limits import _UploadSizeLimitMiddleware
from edge_api.routes import (
    access,
    admin_runs,
    agent_ops,
    board,
    compliance,
    features,
    file_sources,
    memory_skills,
    monitors,
    notifications,
    pages,
    runs_approvals,
    search,
    spaces,
    verification,
    workflows_events,
)
from edge_api.routes.admin_bridges import router as admin_bridges_router
from edge_api.routes.artifacts_files import router as artifacts_files_router
from edge_api.routes.diagrams import router as diagrams_router
from edge_api.routes.grids import router as grids_router
from edge_api.routes.messages_live import router as messages_live_router
from edge_api.routes.reviews import router as reviews_router
from edge_api.routes.scenarios import router as scenarios_router
from edge_api.routes.slide_packs import router as slide_packs_router
from edge_api.startup import _lifespan
from edge_api.web_files import _STATIC_ASSET_EXTS, WEB, _serve_static_file, _spa_headers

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


app.include_router(messages_live_router.router)


app.include_router(runs_approvals.router)


app.include_router(artifacts_files_router.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(
    file_sources.router, dependencies=[Depends(features.require_feature("external_file_sources"))]
)


app.include_router(access.router)


app.include_router(admin_runs.router)


app.include_router(features.router)


app.include_router(compliance.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(memory_skills.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(
    slide_packs_router.router, dependencies=[Depends(features.require_feature("office_deliverables"))]
)


app.include_router(admin_bridges_router.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(agent_ops.router)


app.include_router(grids_router.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(verification.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(search.router)


app.include_router(monitors.router, dependencies=[Depends(features.require_feature("monitors"))])


app.include_router(notifications.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(reviews_router.router, dependencies=[Depends(features.require_feature_by_path)])


app.include_router(scenarios_router.router, dependencies=[Depends(features.require_feature("calculators"))])


app.include_router(diagrams_router.router, dependencies=[Depends(features.require_feature("diagrams"))])


app.include_router(pages.router)


app.include_router(board.router)


app.include_router(workflows_events.router, dependencies=[Depends(features.require_feature_by_path)])


if (WEB / "index.html").is_file():

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def web(path: str, request: Request) -> Response:
        """The web app: real files as they are (with Brotli/Gzip + ETag/304 + caching), 404 for missing static assets
        or direct .br/.gz sidecars, CSP-hardened index.html for SPA routes."""
        if "\x00" in path:
            raise HTTPException(400, "invalid path")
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
