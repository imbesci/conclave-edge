from __future__ import annotations

from typing import Any, Literal

from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.scenarios.router import _CALC_CHK, _PROMO_CHK, _SCEN_CHK, router
from edge_api.routes.scenarios.schemas import (
    InstantiateCalculatorBody,
    PatchLibraryCalculatorBody,
    UpdateApprovalPolicyBody,
    ValidateCalculatorBody,
)

register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/scenarios/templates", guard="active", response_model=list[dict[str, Any]]),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/scenarios",
            guard="space",
            user_key="viewer",
            query={"q": (str | None, None), "limit": (int, 50)},
            query_clamp={"limit": (1, 100)},
            omit_falsy=("q",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec("GET", "/api/scenarios/{scenario_id}", id_checks=_SCEN_CHK, user_key="viewer"),
        ProxySpec(
            "DELETE", "/api/scenarios/{scenario_id}", guard="active", id_checks=_SCEN_CHK, user_key="actor"
        ),
        ProxySpec(
            "GET",
            "/api/calculators",
            guard="active",
            user_key="viewer",
            query={
                "scope": (str | None, None),
                "q": (str | None, None),
                "agent_discoverable": (bool | None, None),
                "include_archived": (bool, False),
            },
            omit_falsy=("scope", "q", "include_archived"),
            bool_as_str=True,
        ),
        ProxySpec("GET", "/api/calculators/targets", guard="active", user_key="viewer"),
        ProxySpec(
            "POST", "/api/calculators/validate", guard="active", body=ValidateCalculatorBody, user_key="actor"
        ),
        ProxySpec(
            "GET",
            "/api/calculators/approval-policies",
            guard="active",
            user_key="viewer",
            response_model=list[dict[str, Any]],
        ),
        ProxySpec(
            "PUT",
            "/api/calculators/approval-policies/{target_scope}",
            guard="active",
            path_types={"target_scope": Literal["space", "group", "division", "global"]},
            body=UpdateApprovalPolicyBody,
            user_key="actor",
        ),
        ProxySpec(
            "GET", "/api/calculators/{calc_id}", guard="active", id_checks=_CALC_CHK, user_key="viewer"
        ),
        ProxySpec(
            "PATCH",
            "/api/calculators/{calc_id}",
            guard="active",
            id_checks=_CALC_CHK,
            body=PatchLibraryCalculatorBody,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec(
            "DELETE", "/api/calculators/{calc_id}", guard="active", id_checks=_CALC_CHK, user_key="actor"
        ),
        ProxySpec(
            "POST",
            "/api/calculators/{calc_id}/instantiate",
            status_code=201,
            id_checks=_CALC_CHK,
            body=InstantiateCalculatorBody,
            exclude_none=True,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/calculator-promotions/count",
            core_path="/v1/calculator-promotions/pending-count",
            guard="active",
            user_key="viewer",
            response_model=dict[str, int],
        ),
        ProxySpec(
            "GET",
            "/api/calculator-promotions",
            guard="active",
            user_key="viewer",
            query={"status": (str | None, None)},
            omit_falsy=("status",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec(
            "GET",
            "/api/calculator-promotions/{request_id}",
            guard="active",
            id_checks=_PROMO_CHK,
            user_key="viewer",
        ),
    ],
)
