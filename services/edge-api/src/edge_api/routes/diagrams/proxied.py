from __future__ import annotations

from typing import Any

from edge_api.deps import _ART_ID_RE
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.diagrams.router import router
from edge_api.routes.diagrams.schemas import CreateDiagramBody, SaveDiagramVersionBody

register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/diagrams/templates", guard="active", response_model=list[dict[str, Any]]),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/diagrams",
            guard="space",
            user_key="viewer",
            query={"q": (str | None, None), "limit": (int, 50)},
            query_clamp={"limit": (1, 100)},
            omit_falsy=("q",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/diagrams",
            status_code=201,
            guard="space",
            user_key="created_by",
            body=CreateDiagramBody,
            exclude_none=True,
        ),
        ProxySpec(
            "GET",
            "/api/diagrams/{diagram_id}",
            id_checks={"diagram_id": (_ART_ID_RE, 404, "diagram not found")},
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/diagrams/{diagram_id}/versions",
            status_code=201,
            id_checks={"diagram_id": (_ART_ID_RE, 404, "diagram not found")},
            user_key="saved_by",
            body=SaveDiagramVersionBody,
            exclude_none=True,
        ),
    ],
)
