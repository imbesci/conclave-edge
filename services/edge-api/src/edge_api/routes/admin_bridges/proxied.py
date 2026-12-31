from __future__ import annotations

from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.admin_bridges.router import router
from edge_api.routes.admin_bridges.schedule_sync import _sync_schedule_best_effort
from edge_api.routes.admin_bridges.schemas import (
    ConnectorSecretBody,
    PlatformConfigBody,
    ToolApprovalBatchOut,
    ToolApprovalEntryOut,
    ToolApprovalMutationOut,
)

register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/config/platform", guard="platform_reader"),
        ProxySpec("GET", "/api/config/platform/history", guard="platform_reader", response_model=list[dict]),
        ProxySpec(
            "POST", "/api/config/platform", body=PlatformConfigBody, exclude_unset=True, user_key="actor"
        ),
        ProxySpec(
            "GET", "/api/admin/provider-secrets", core_path="/v1/config/provider-secrets", user_key="actor"
        ),
        ProxySpec("GET", "/api/connectors", guard="platform_reader", response_model=list[dict]),
        ProxySpec("POST", "/api/connectors", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/connectors/{server_id}", user_key="actor"),
        ProxySpec("PUT", "/api/connectors/{server_id}/secret", body=ConnectorSecretBody, user_key="actor"),
        ProxySpec("DELETE", "/api/connectors/{server_id}/secret", user_key="actor"),
        ProxySpec("POST", "/api/connectors/{server_id}/refresh", user_key="actor"),
        ProxySpec("GET", "/api/divisions", guard="any_admin", user_key="viewer", response_model=list[dict]),
        ProxySpec("PATCH", "/api/divisions/{division_id}", body=dict, user_key="actor"),
        ProxySpec("GET", "/api/divisions/{division_id}/choices", guard="any_admin", user_key="viewer"),
        ProxySpec(
            "GET",
            "/api/tool-catalog",
            guard="any_admin",
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec("GET", "/api/group-names", guard="any_admin", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "POST", "/api/divisions/{division_id}/spaces", status_code=201, body=dict, user_key="actor"
        ),
        ProxySpec("POST", "/api/spaces/{space_id}/admission/preview", body=dict, user_key="actor"),
        ProxySpec("PATCH", "/api/spaces/{space_id}/admission", body=dict, user_key="actor"),
        ProxySpec(
            "GET", "/api/approval-policies", guard="any_admin", user_key="viewer", response_model=list[dict]
        ),
        ProxySpec(
            "GET",
            "/api/approval-policies/roles",
            guard="any_admin",
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec("POST", "/api/approval-policies", status_code=201, body=dict, user_key="actor"),
        ProxySpec("PATCH", "/api/approval-policies/{policy_id}", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/approval-policies/{policy_id}", user_key="actor"),
        ProxySpec(
            "GET",
            "/api/tool-approvals",
            guard="any_admin",
            user_key="viewer",
            response_model=list[ToolApprovalEntryOut],
        ),
        ProxySpec(
            "PUT",
            "/api/tool-approvals/{tool}",
            body=dict,
            user_key="actor",
            response_model=ToolApprovalMutationOut,
        ),
        ProxySpec(
            "DELETE", "/api/tool-approvals/{tool}", user_key="actor", response_model=ToolApprovalMutationOut
        ),
        ProxySpec(
            "POST",
            "/api/tool-approvals/batch",
            body=dict,
            user_key="actor",
            response_model=ToolApprovalBatchOut,
        ),
        ProxySpec("POST", "/api/policies/simulate-approval", guard="any_admin", body=dict, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/playbooks",
            user_key="viewer",
            query={"division_id": (str | None, None), "space_id": (str | None, None)},
            omit_falsy=("division_id", "space_id"),
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/playbooks",
            status_code=201,
            body=dict,
            user_key="actor",
            after=_sync_schedule_best_effort,
        ),
        ProxySpec(
            "PATCH",
            "/api/playbooks/{playbook_id}/schedule",
            body=dict,
            user_key="actor",
            after=_sync_schedule_best_effort,
        ),
        ProxySpec(
            "GET",
            "/api/playbooks/{playbook_id}/runs",
            user_key="viewer",
            query={"limit": (int, 20)},
            str_query=True,
            response_model=list[dict],
        ),
        ProxySpec("GET", "/api/admin/division-spaces", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "GET",
            "/api/channel-bindings",
            user_key="viewer",
            query={"space_id": (str | None, None)},
            omit_falsy=("space_id",),
            response_model=list[dict],
        ),
        ProxySpec("POST", "/api/channel-bindings", status_code=201, body=dict, user_key="actor"),
        ProxySpec("PATCH", "/api/channel-bindings/{binding_id}", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/channel-bindings/{binding_id}", user_key="actor"),
        ProxySpec("POST", "/api/channel-bindings/{binding_id}/rotate-secret", user_key="actor"),
        ProxySpec(
            "GET",
            "/api/channel-bindings/{binding_id}/deliveries",
            user_key="viewer",
            query={"limit": (int, 25)},
            str_query=True,
            response_model=list[dict],
        ),
    ],
)
