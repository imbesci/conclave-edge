from __future__ import annotations

from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.artifacts_files.router import _ART_404, router

register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts",
            guard="space",
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/files/{artifact_id}/scanned-pages",
            core_path="/v1/spaces/{space_id}/uploads/{artifact_id}/scanned-pages",
            guard="space",
            id_checks=_ART_404,
            user_key="viewer",
            query={"page": (int | None, None)},
        ),
    ],
)
