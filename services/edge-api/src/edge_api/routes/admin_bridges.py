"""Admin configuration (platform, secrets, connectors, divisions, policies, playbooks) & Teams bridges."""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from edge_api.auth import current_user
from edge_api.clients import Upstream
from edge_api.deps import ThinkingLevel, _require_any_admin, _space_for, holds, post_run_card, svc
from edge_api.proxy import ProxySpec, register_proxy_routes

router = APIRouter()


_MAX_MODELS_PER_PROVIDER = 10


class EnabledModelBody(BaseModel):
    id: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/+-]*$")
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    note: str = Field(default="", max_length=200)
    base_model: str = Field(default="", max_length=200)


def _pool_rules(pool: list[EnabledModelBody]) -> list[EnabledModelBody]:
    if len(pool) > _MAX_MODELS_PER_PROVIDER:
        raise ValueError(f"a provider can have at most {_MAX_MODELS_PER_PROVIDER} enabled models")
    if len({m.id for m in pool}) != len(pool):
        raise ValueError("the same model is listed twice")
    return pool


class PlatformConfigBody(BaseModel):
    """The models and subagent limits are checked here too. Core checks the rest, and that the defaults are enabled."""

    model_config = ConfigDict(extra="allow")

    model_pools: (
        dict[Literal["openrouter", "bedrock"], Annotated[list[EnabledModelBody], AfterValidator(_pool_rules)]]
        | None
    ) = None
    max_subagent_turns: int | None = Field(default=None, ge=5, le=80)
    max_concurrent_subagents: int | None = Field(default=None, ge=1, le=10)
    lead_thinking_level: ThinkingLevel | None = None
    subagent_thinking_level: ThinkingLevel | None = None


class ProviderSecretBody(BaseModel):
    api_key: str = Field(min_length=8, max_length=512)
    reason: str = Field(default="Updated provider API key", min_length=3, max_length=500)


class ConnectorSecretBody(BaseModel):
    token: str = Field(min_length=4, max_length=2048)
    reason: str = Field(default="Updated connector bearer secret", min_length=3, max_length=500)


class PlaybookRunBody(BaseModel):
    space_id: str | None = None
    input: str = Field(default="", max_length=4000)


class ToolApprovalEntryOut(BaseModel):
    tool: str
    server_id: str
    server_label: str
    label: str
    description: str = ""
    default_mode: Literal["required", "none"]
    override_mode: Literal["required", "none"] | None = None
    effective_mode: Literal["required", "none"]
    overridden: bool
    uses_temporal: bool = False
    reason: str = ""
    updated_by: str | None = None
    updated_at: Any | None = None
    can_toggle: bool
    required_permissions: list[str] = Field(default_factory=list)


class ToolApprovalMutationOut(BaseModel):
    tool: str
    default_mode: Literal["required", "none"]
    override_mode: Literal["required", "none"] | None = None
    effective_mode: Literal["required", "none"]
    overridden: bool
    reason: str = ""
    updated_by: str | None = None
    updated_at: Any | None = None


class ToolApprovalBatchOut(BaseModel):
    updated: list[ToolApprovalMutationOut]
    count: int


def _schedule_id_for(pb: dict) -> str:
    div = pb.get("division_id")
    return f"conclave-playbook:div:{div}:{pb['slug']}" if div else f"conclave-playbook:global:{pb['slug']}"


async def _sync_schedule_best_effort(pb: dict) -> dict | None:
    try:
        return await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    except Upstream:
        return None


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


@router.put("/api/admin/provider-secrets/{provider}")
async def set_provider_secret(
    provider: str, body: ProviderSecretBody, user: str = Depends(current_user)
) -> dict:
    if provider != "openrouter":
        raise HTTPException(400, f"unsupported provider {provider!r}")
    return await svc.core(
        "PUT",
        f"/v1/config/provider-secrets/{provider}",
        json={"actor": user, "api_key": body.api_key, "reason": body.reason},
    )


@router.delete("/api/admin/provider-secrets/{provider}")
async def clear_provider_secret(provider: str, user: str = Depends(current_user)) -> dict:
    if provider != "openrouter":
        raise HTTPException(400, f"unsupported provider {provider!r}")
    return await svc.core("DELETE", f"/v1/config/provider-secrets/{provider}", params={"actor": user})


@router.post("/api/channel-bindings/{binding_id}/confirm-link")
async def confirm_channel_link(binding_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        f"/v1/channel-bindings/{quote(binding_id, safe='')}/confirm-link",
        json={"actor": user, "external_user_id": str(body.get("external_user_id") or "")},
    )


@router.get("/api/schedules")
async def list_schedules(user: str = Depends(current_user)) -> list[dict]:
    """Return live Temporal Schedule states filtered strictly to playbooks the caller can view."""
    await _require_any_admin(user)
    pbs = await svc.core("GET", "/v1/playbooks", params={"viewer": user})
    visible_ids = sorted({_schedule_id_for(pb) for pb in pbs})
    if not visible_ids:
        return []
    try:
        all_scheds = await svc.agents_call("GET", "/v1/schedules", params={"ids": ",".join(visible_ids)})
    except Upstream:
        return []
    visible_set = set(visible_ids)
    return [s for s in all_scheds if s.get("schedule_id") in visible_set]


@router.post("/api/playbooks/{playbook_id}/trigger-schedule", status_code=202)
async def trigger_playbook_schedule_now(playbook_id: str, user: str = Depends(current_user)) -> dict:
    """Immediately fire a playbook's Temporal Schedule (whoever manages automations there)."""
    p = await _require_any_admin(user)
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    if not holds(p, "automations.manage", division_id=pb.get("division_id")):
        raise HTTPException(403, "you need the 'manage automations' permission to start a schedule")
    if not pb.get("schedule_cron"):
        raise HTTPException(400, "playbook has no schedule configured")
    if not pb.get("space_id"):
        raise HTTPException(400, "playbook has no target space_id")
    if not pb.get("schedule_enabled"):
        raise HTTPException(409, "playbook schedule is paused")
    latest_list = await svc.core("GET", "/v1/playbooks", params={"viewer": user})
    latest = next(
        (
            x
            for x in latest_list
            if x.get("division_id") == pb.get("division_id") and x.get("slug") == pb.get("slug")
        ),
        None,
    )
    if latest and latest["playbook_id"] != pb["playbook_id"]:
        raise HTTPException(409, "cannot trigger schedule for a superseded playbook version")
    await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    return await svc.agents_call("POST", f"/v1/schedules/{quote(_schedule_id_for(pb), safe='')}/trigger")


@router.post("/api/playbooks/{playbook_id}/run", status_code=201)
async def run_playbook(playbook_id: str, body: PlaybookRunBody, user: str = Depends(current_user)) -> dict:
    """Instantiate a declarative playbook as a tracked playbook_run + live task (with automatic diffing)."""
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    if pb.get("space_id") and body.space_id and body.space_id != pb["space_id"]:
        raise HTTPException(403, "cannot override pinned playbook space_id")
    target_space = body.space_id or pb.get("space_id")
    if not target_space:
        raise HTTPException(400, "space_id is required")
    await _space_for(target_space, user)
    return await svc.agents_call(
        "POST",
        f"/v1/playbooks/{playbook_id}/run",
        json={"space_id": target_space, "requested_by": user, "input": body.input},
    )


async def _read_capped_body(request: Request, max_bytes: int, err_msg: str) -> bytes:
    cl = request.headers.get("content-length")
    if cl:
        try:
            if int(cl) > max_bytes:
                raise HTTPException(413, err_msg)
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(413, err_msg)
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/api/bridges/{provider}/webhook")
async def bridge_webhook(
    provider: str,
    request: Request,
    x_conclave_bridge_signature: str | None = Header(default=None),
    x_conclave_bridge_timestamp: str | None = Header(default=None),
) -> dict[str, Any]:
    """Inbound HMAC-verified Teams interactive Adaptive Card & channel webhook."""
    if provider != "teams":
        raise HTTPException(404, "unknown bridge provider")
    if not x_conclave_bridge_signature or not x_conclave_bridge_timestamp:
        raise HTTPException(401, "missing bridge webhook signature or timestamp")
    raw_bytes = await _read_capped_body(request, 262_144, "webhook payload exceeds 256 KB limit")
    try:
        raw_text = raw_bytes.decode("utf-8")
        payload = json.loads(raw_text)
    except Exception as exc:
        raise HTTPException(400, "invalid JSON payload") from exc
    if not isinstance(payload, dict) or not payload.get("binding_id") or not payload.get("external_user_id"):
        raise HTTPException(400, "binding_id and external_user_id are required")

    res = await svc.core(
        "POST",
        f"/v1/bridges/{provider}/callback",
        json={
            "binding_id": payload["binding_id"],
            "timestamp": x_conclave_bridge_timestamp,
            "signature": x_conclave_bridge_signature,
            "raw_body": raw_text,
        },
    )
    decided_id = (res.get("approval") or {}).get("approval_id")
    if res.get("action") == "approval_decide" and res.get("wake_agents") and decided_id:
        try:
            await svc.agents_call("POST", f"/v1/approvals/{decided_id}/decided")
        except Upstream:
            pass
    elif res.get("action") == "ask":
        run = await svc.agents_call(
            "POST",
            "/v1/runs",
            json={
                "space_id": res["space_id"],
                "requested_by": res["principal_id"],
                "prompt": res["prompt"],
                "role": "lead",
            },
        )
        await post_run_card(
            res["space_id"],
            run,
            {
                "author": res["principal_id"],
                "kind": "task",
                "body": {"prompt": res["prompt"], "role": "lead", "via_bridge": provider},
                "task_id": run["task_id"],
            },
        )
        res["run"] = run
    return res
