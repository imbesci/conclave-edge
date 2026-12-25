"""Edge API routes for Autonomous Workflow Agents, Adaptable Event Bus, Per-User OAuth Connections, and Daily Digest."""

from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import svc

router = APIRouter()

_MAX_INGEST_BYTES = 262_144
_DROP_INGEST_HEADERS = frozenset(
    {
        "host",
        "content-length",
        "connection",
        "keep-alive",
        "te",
        "trailer",
        "upgrade",
        "proxy-authorization",
        "proxy-authenticate",
        "transfer-encoding",
        "cookie",
        "authorization",
        "x-conclave-service",
        "x-conclave-user",
        "x-conclave-webhook-authorization",
    }
)


# ---------------------------------------------------------------- Public source-agnostic webhook ingress


@router.post("/api/events/ingest/{source_id}")
async def ingest_event_webhook(source_id: str, request: Request) -> dict:
    """Public authenticated webhook ingress: enforces 256 KB stream cap and forwards raw bytes + signature headers to core."""
    cl = request.headers.get("content-length")
    if cl:
        try:
            if int(cl) > _MAX_INGEST_BYTES:
                raise HTTPException(413, "webhook payload exceeds 256 KB limit")
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > _MAX_INGEST_BYTES:
            raise HTTPException(413, "webhook payload exceeds 256 KB limit")
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)

    # Forward all non-dropped webhook headers (e.g., Stripe-Signature, Webhook-Signature, Svix-*, X-*)
    # so arbitrary external webhook providers authenticate cleanly without restricting to x-* (M7).
    fwd_headers: dict[str, str] = {}
    for k, v in request.headers.items():
        lk = k.lower()
        if lk in _DROP_INGEST_HEADERS or len(k) > 128 or len(v) > 4096:
            continue
        fwd_headers[k] = v
    ext_auth = request.headers.get("authorization")
    if ext_auth:
        fwd_headers["X-Conclave-Webhook-Authorization"] = ext_auth

    return await svc.core(
        "POST",
        f"/v1/events/ingest/{quote(source_id, safe='')}",
        content=raw_bytes,
        headers=fwd_headers,
    )


# ---------------------------------------------------------------- Event Bus sources & stream


class EventSourceSecretBody(BaseModel):
    secret: str = Field(min_length=8, max_length=2048)


@router.get("/api/event-sources")
async def list_event_sources(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/event-sources", params={"viewer": user})


@router.post("/api/event-sources")
async def upsert_event_source(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/event-sources", json={**body, "actor": user})


@router.delete("/api/event-sources/{source_id}")
async def delete_event_source(source_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/event-sources/{quote(source_id, safe='')}", params={"actor": user})


@router.put("/api/event-sources/{source_id}/secret")
async def set_event_source_secret(
    source_id: str, body: EventSourceSecretBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "PUT",
        f"/v1/event-sources/{quote(source_id, safe='')}/secret",
        json={"actor": user, "secret": body.secret},
    )


@router.delete("/api/event-sources/{source_id}/secret")
async def clear_event_source_secret(source_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "DELETE", f"/v1/event-sources/{quote(source_id, safe='')}/secret", params={"actor": user}
    )


@router.get("/api/bus-events")
async def list_bus_events(
    event_type: str | None = None,
    source_id: str | None = None,
    limit: int = 50,
    user: str = Depends(current_user),
) -> list[dict]:
    params: dict[str, str] = {"viewer": user, "limit": str(limit)}
    if event_type:
        params["event_type"] = event_type
    if source_id:
        params["source_id"] = source_id
    return await svc.core("GET", "/v1/bus-events", params=params)


# ---------------------------------------------------------------- Autonomous Workflow Agents


@router.get("/api/workflows")
async def list_workflows(
    scope: str | None = None,
    space_id: str | None = None,
    user: str = Depends(current_user),
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if scope:
        params["scope"] = scope
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/workflows", params=params)


@router.post("/api/workflows", status_code=201)
async def create_workflow(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/workflows", json={**body, "actor": user})


@router.patch("/api/workflows/{workflow_id}")
async def patch_workflow(workflow_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "PATCH", f"/v1/workflows/{quote(workflow_id, safe='')}", json={**body, "actor": user}
    )


@router.delete("/api/workflows/{workflow_id}")
async def delete_workflow(workflow_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "DELETE", f"/v1/workflows/{quote(workflow_id, safe='')}", params={"actor": user}
    )


@router.post("/api/workflows/{workflow_id}/instantiate", status_code=201)
async def instantiate_workflow(workflow_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST", f"/v1/workflows/{quote(workflow_id, safe='')}/instantiate", json={**body, "actor": user}
    )


@router.post("/api/workflows/{workflow_id}/run", status_code=201)
async def run_workflow_now(workflow_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST", f"/v1/workflows/{quote(workflow_id, safe='')}/run", json={**body, "actor": user}
    )


@router.get("/api/workflows/{workflow_id}/runs")
async def list_workflow_runs(
    workflow_id: str, limit: int = 25, user: str = Depends(current_user)
) -> list[dict]:
    return await svc.core(
        "GET",
        f"/v1/workflows/{quote(workflow_id, safe='')}/runs",
        params={"viewer": user, "limit": str(limit)},
    )


@router.get("/api/workflows/{workflow_id}/state")
async def list_workflow_state(workflow_id: str, user: str = Depends(current_user)) -> list[dict]:
    return await svc.core(
        "GET", f"/v1/workflows/{quote(workflow_id, safe='')}/state", params={"viewer": user}
    )


# ---------------------------------------------------------------- Per-User OAuth Connector Connections


class MyConnectorTokenBody(BaseModel):
    token: str = Field(min_length=4, max_length=4096)
    expires_at: str | None = None


@router.get("/api/connectors/my-connections")
async def list_my_connector_connections(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", f"/v1/principals/{quote(user, safe='')}/connector-connections")


@router.put("/api/connectors/{server_id}/my-token")
async def set_my_connector_token(
    server_id: str, body: MyConnectorTokenBody, user: str = Depends(current_user)
) -> dict:
    payload: dict = {"actor": user, "token": body.token}
    if body.expires_at:
        payload["expires_at"] = body.expires_at
    return await svc.core("PUT", f"/v1/connectors/{quote(server_id, safe='')}/user-secret", json=payload)


@router.delete("/api/connectors/{server_id}/my-token")
async def clear_my_connector_token(server_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "DELETE", f"/v1/connectors/{quote(server_id, safe='')}/user-secret", params={"actor": user}
    )


# ---------------------------------------------------------------- Daily Digest Feed


class DigestPatchBody(BaseModel):
    status: str = Field(pattern="^(active|saved|dismissed|acted)$")


@router.get("/api/digest")
async def get_digest(
    min_score: int | None = None,
    status: str = "active",
    limit: int = 40,
    user: str = Depends(current_user),
) -> dict:
    params: dict[str, str] = {"viewer": user, "status": status, "limit": str(limit)}
    if min_score is not None:
        params["min_score"] = str(min_score)
    return await svc.core("GET", "/v1/digest", params=params)


@router.patch("/api/digest/{item_id}")
async def patch_digest_item(
    item_id: str, body: DigestPatchBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "PATCH",
        f"/v1/digest/{quote(item_id, safe='')}",
        json={"actor": user, "status": body.status},
    )
