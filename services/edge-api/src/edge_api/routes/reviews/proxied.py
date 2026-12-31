from __future__ import annotations

from edge_api.background.review_worker import wake_review_worker
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.reviews.id_checks import _ART_CHK, _ART_CMT_CHK, _MSG_CHK, _RVW_CHK
from edge_api.routes.reviews.router import router
from edge_api.routes.reviews.schemas import CompareDraftIn

register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/comments",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "DELETE",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
            guard="space",
            id_checks=_ART_CMT_CHK,
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/reviews",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/reviews/{review_id}",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/reviews/{review_id}/cancel",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/reviews/{review_id}/reapply",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="actor",
            after=lambda _res: wake_review_worker(),
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/source-documents",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/compare",
            guard="space",
            id_checks=_ART_CHK,
            body=CompareDraftIn,
            user_key="viewer",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages/{message_id}",
            guard="space",
            id_checks=_MSG_CHK,
            user_key="viewer",
        ),
    ],
)
