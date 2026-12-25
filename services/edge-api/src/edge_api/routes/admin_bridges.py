"""Admin configuration (platform, secrets, connectors, divisions, policies, playbooks) & Teams/Slack bridges."""

from __future__ import annotations

import json
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from ..auth import current_user
from ..clients import Upstream
from ..deps import _require_any_admin, _require_platform_or_compliance_user, _space_for, post_run_card, svc

router = APIRouter()


@router.get("/api/config/platform")
async def get_platform_config(user: str = Depends(current_user)) -> dict:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/config/platform")


@router.get("/api/config/platform/history")
async def get_platform_config_history(user: str = Depends(current_user)) -> list[dict]:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/config/platform/history")


@router.post("/api/config/platform")
async def update_platform_config(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/config/platform", json={**body, "actor": user})


class ProviderSecretBody(BaseModel):
    api_key: str = Field(min_length=8, max_length=512)
    reason: str = Field(default="Updated provider API key", min_length=3, max_length=500)


@router.get("/api/admin/provider-secrets")
async def get_provider_secrets(user: str = Depends(current_user)) -> dict:
    """Return masked status of configured LLM provider API keys (platform_admin only; NEVER plaintext)."""
    return await svc.core("GET", "/v1/config/provider-secrets", params={"actor": user})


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


class ConnectorSecretBody(BaseModel):
    token: str = Field(min_length=4, max_length=2048)
    reason: str = Field(default="Updated connector bearer secret", min_length=3, max_length=500)


@router.get("/api/connectors")
async def list_connectors(user: str = Depends(current_user)) -> list[dict]:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/connectors")


@router.post("/api/connectors")
async def upsert_connector(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/connectors", json={**body, "actor": user})


@router.delete("/api/connectors/{server_id}")
async def delete_connector(server_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/connectors/{quote(server_id, safe='')}", params={"actor": user})


@router.put("/api/connectors/{server_id}/secret")
async def set_connector_secret(
    server_id: str, body: ConnectorSecretBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "PUT",
        f"/v1/connectors/{quote(server_id, safe='')}/secret",
        json={"actor": user, "token": body.token, "reason": body.reason},
    )


@router.delete("/api/connectors/{server_id}/secret")
async def clear_connector_secret(server_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/connectors/{quote(server_id, safe='')}/secret", params={"actor": user})


@router.post("/api/connectors/{server_id}/refresh")
async def refresh_connector(server_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/connectors/{quote(server_id, safe='')}/refresh", json={"actor": user})


@router.get("/api/divisions")
async def list_divisions(user: str = Depends(current_user)) -> list[dict]:
    await _require_any_admin(user)
    return await svc.core("GET", "/v1/divisions", params={"viewer": user})


@router.patch("/api/divisions/{division_id}")
async def patch_division(division_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/divisions/{division_id}", json={**body, "actor": user})


@router.post("/api/divisions/{division_id}/spaces", status_code=201)
async def create_division_space(division_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/divisions/{division_id}/spaces", json={**body, "actor": user})


@router.post("/api/spaces/{space_id}/admission/preview")
async def preview_admission(space_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/spaces/{space_id}/admission/preview", json={**body, "actor": user})


@router.patch("/api/spaces/{space_id}/admission")
async def update_admission(space_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/spaces/{space_id}/admission", json={**body, "actor": user})


@router.get("/api/approval-policies")
async def list_approval_policies(user: str = Depends(current_user)) -> list[dict]:
    await _require_any_admin(user)
    return await svc.core("GET", "/v1/approval-policies", params={"viewer": user})


@router.post("/api/approval-policies", status_code=201)
async def upsert_approval_policy(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/approval-policies", json={**body, "actor": user})


@router.patch("/api/approval-policies/{policy_id}")
async def toggle_approval_policy(policy_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/approval-policies/{policy_id}", json={**body, "actor": user})


@router.delete("/api/approval-policies/{policy_id}")
async def delete_approval_policy(policy_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/approval-policies/{policy_id}", params={"actor": user})


@router.post("/api/policies/simulate-approval")
async def simulate_approval(body: dict, user: str = Depends(current_user)) -> dict:
    await _require_any_admin(user)
    return await svc.core("POST", "/v1/policies/simulate-approval", json={**body, "actor": user})


@router.get("/api/playbooks")
async def list_playbooks(
    division_id: str | None = None, space_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if division_id:
        params["division_id"] = division_id
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/playbooks", params=params)


def _schedule_id_for(pb: dict) -> str:
    div = pb.get("division_id")
    return f"conclave-playbook:div:{div}:{pb['slug']}" if div else f"conclave-playbook:global:{pb['slug']}"


async def _sync_schedule_best_effort(pb: dict) -> dict | None:
    try:
        return await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    except Upstream:
        return None


@router.post("/api/playbooks", status_code=201)
async def create_playbook(body: dict, user: str = Depends(current_user)) -> dict:
    created = await svc.core("POST", "/v1/playbooks", json={**body, "actor": user})
    # Always sync (including when schedule_cron was cleared on a new version, deleting any prior schedule — H5).
    await _sync_schedule_best_effort(created)
    return created


@router.patch("/api/playbooks/{playbook_id}/schedule")
async def toggle_playbook_schedule(playbook_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    updated = await svc.core("PATCH", f"/v1/playbooks/{playbook_id}/schedule", json={**body, "actor": user})
    await _sync_schedule_best_effort(updated)
    return updated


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
    """Immediately fire a playbook's Temporal Schedule (division_admin for that division or platform_admin)."""
    p = await _require_any_admin(user)
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    roles = p.get("roles", [])
    is_plat = any(r["role"] == "platform_admin" for r in roles)
    is_div = pb.get("division_id") and any(
        r["role"] == "division_admin" and r["scope_id"] in ("*", pb["division_id"]) for r in roles
    )
    if not (is_plat or is_div):
        raise HTTPException(403, "division_admin or platform_admin role required to trigger schedules")
    if not pb.get("schedule_cron"):
        raise HTTPException(400, "playbook has no schedule configured")
    if not pb.get("space_id"):
        raise HTTPException(400, "playbook has no target space_id")
    if not pb.get("schedule_enabled"):
        raise HTTPException(409, "playbook schedule is paused")
    # Ensure playbook_id is the latest version for (division_id, slug) so stale versions never overwrite live schedules (H4).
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
    # Ensure the schedule exists in Temporal before triggering.
    await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    sched_id = _schedule_id_for(pb)
    return await svc.agents_call("POST", f"/v1/schedules/{quote(sched_id, safe='')}/trigger")


@router.get("/api/playbooks/{playbook_id}/runs")
async def list_playbook_runs(
    playbook_id: str, limit: int = 20, user: str = Depends(current_user)
) -> list[dict]:
    return await svc.core(
        "GET", f"/v1/playbooks/{playbook_id}/runs", params={"viewer": user, "limit": str(limit)}
    )


class PlaybookRunBody(BaseModel):
    space_id: str | None = None
    input: str = Field(default="", max_length=4000)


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


# ---------------------------------------------------------------- Teams / Slack channel bridges & Adaptive Cards


@router.get("/api/admin/division-spaces")
async def list_admin_division_spaces(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/admin/division-spaces", params={"viewer": user})


@router.get("/api/channel-bindings")
async def list_channel_bindings(
    space_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/channel-bindings", params=params)


@router.post("/api/channel-bindings", status_code=201)
async def create_channel_binding(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/channel-bindings", json={**body, "actor": user})


@router.patch("/api/channel-bindings/{binding_id}")
async def patch_channel_binding(binding_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/channel-bindings/{binding_id}", json={**body, "actor": user})


@router.delete("/api/channel-bindings/{binding_id}")
async def delete_channel_binding(binding_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/channel-bindings/{binding_id}", params={"actor": user})


@router.post("/api/channel-bindings/{binding_id}/confirm-link")
async def confirm_channel_link(binding_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        f"/v1/channel-bindings/{binding_id}/confirm-link",
        json={"actor": user, "external_user_id": str(body.get("external_user_id") or "")},
    )


@router.post("/api/channel-bindings/{binding_id}/rotate-secret")
async def rotate_channel_secret(binding_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        f"/v1/channel-bindings/{binding_id}/rotate-secret",
        json={"actor": user},
    )


@router.get("/api/channel-bindings/{binding_id}/deliveries")
async def list_channel_deliveries(
    binding_id: str, limit: int = 25, user: str = Depends(current_user)
) -> list[dict]:
    return await svc.core(
        "GET", f"/v1/channel-bindings/{binding_id}/deliveries", params={"viewer": user, "limit": str(limit)}
    )


@router.post("/api/bridges/{provider}/webhook")
async def bridge_webhook(
    provider: str,
    request: Request,
    x_conclave_bridge_signature: str | None = Header(default=None),
    x_conclave_bridge_timestamp: str | None = Header(default=None),
) -> dict:
    """Inbound HMAC-verified Teams / Slack interactive Adaptive Card & channel webhook.

    Authenticates via HMAC-SHA256 signature + replay window (never trusts caller headers or display names),
    enforces conclave-core membership, epoch, barrier, and multi-stage SoD rules, and wakes Temporal on approvals.
    """
    if provider not in ("teams", "slack"):
        raise HTTPException(404, "unknown bridge provider")
    if not x_conclave_bridge_signature or not x_conclave_bridge_timestamp:
        raise HTTPException(401, "missing bridge webhook signature or timestamp")
    max_bridge_bytes = 262_144
    cl = request.headers.get("content-length")
    if cl:
        try:
            if int(cl) > max_bridge_bytes:
                raise HTTPException(413, "webhook payload exceeds 256 KB limit")
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bridge_bytes:
            raise HTTPException(413, "webhook payload exceeds 256 KB limit")
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)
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
