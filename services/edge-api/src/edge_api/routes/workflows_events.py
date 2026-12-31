"""Edge API routes for Autonomous Workflow Agents, Adaptable Event Bus, Per-User OAuth Connections, and Daily Digest."""

from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import svc
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.admin_bridges.webhooks import _read_capped_body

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


class EventSourceSecretBody(BaseModel):
    secret: str = Field(min_length=8, max_length=2048)


class MyConnectorTokenBody(BaseModel):
    token: str = Field(min_length=4, max_length=4096)
    expires_at: str | None = None


class DigestPatchBody(BaseModel):
    status: str = Field(pattern="^(active|saved|dismissed|acted)$")


@router.post("/api/events/ingest/{source_id}")
async def ingest_event_webhook(source_id: str, request: Request) -> dict:
    """Public authenticated webhook ingress: enforces 256 KB stream cap and forwards raw bytes + signature headers to core."""
    raw_bytes = await _read_capped_body(request, _MAX_INGEST_BYTES, "webhook payload exceeds 256 KB limit")
    fwd_headers: dict[str, str] = {}
    for k, v in request.headers.items():
        if k.lower() in _DROP_INGEST_HEADERS or len(k) > 128 or len(v) > 4096:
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


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/event-sources", user_key="viewer", response_model=list[dict]),
        ProxySpec("POST", "/api/event-sources", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/event-sources/{source_id}", user_key="actor"),
        ProxySpec(
            "PUT", "/api/event-sources/{source_id}/secret", body=EventSourceSecretBody, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/event-sources/{source_id}/secret", user_key="actor"),
        ProxySpec(
            "GET",
            "/api/bus-events",
            user_key="viewer",
            query={"event_type": (str | None, None), "source_id": (str | None, None), "limit": (int, 50)},
            omit_falsy=("event_type", "source_id"),
            str_query=True,
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/workflows",
            user_key="viewer",
            query={"scope": (str | None, None), "space_id": (str | None, None)},
            omit_falsy=("scope", "space_id"),
            response_model=list[dict],
        ),
        ProxySpec("POST", "/api/workflows", status_code=201, body=dict, user_key="actor"),
        ProxySpec("PATCH", "/api/workflows/{workflow_id}", body=dict, user_key="actor"),
        ProxySpec("DELETE", "/api/workflows/{workflow_id}", user_key="actor"),
        ProxySpec(
            "POST", "/api/workflows/{workflow_id}/instantiate", status_code=201, body=dict, user_key="actor"
        ),
        ProxySpec("POST", "/api/workflows/{workflow_id}/run", status_code=201, body=dict, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/workflows/{workflow_id}/runs",
            user_key="viewer",
            query={"limit": (int, 25)},
            str_query=True,
            response_model=list[dict],
        ),
        ProxySpec("GET", "/api/workflows/{workflow_id}/state", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "GET",
            "/api/connectors/my-connections",
            core_path="/v1/principals/{user}/connector-connections",
            response_model=list[dict],
        ),
        ProxySpec(
            "DELETE",
            "/api/connectors/{server_id}/my-token",
            core_path="/v1/connectors/{server_id}/user-secret",
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/digest",
            user_key="viewer",
            query={"min_score": (int | None, None), "status": (str, "active"), "limit": (int, 40)},
            str_query=True,
        ),
        ProxySpec("PATCH", "/api/digest/{item_id}", body=DigestPatchBody, user_key="actor"),
    ],
)


@router.put("/api/connectors/{server_id}/my-token")
async def put_my_connector_token(
    server_id: str, body: MyConnectorTokenBody, user: str = Depends(current_user)
) -> dict:
    payload: dict[str, str] = {"actor": user, "token": body.token}
    if body.expires_at:
        payload["expires_at"] = body.expires_at
    return await svc.core("PUT", f"/v1/connectors/{quote(server_id, safe='')}/user-secret", json=payload)
