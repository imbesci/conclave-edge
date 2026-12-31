from __future__ import annotations

from urllib.parse import quote

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.deps import svc
from edge_api.routes.admin_bridges.router import router
from edge_api.routes.admin_bridges.schemas import ProviderSecretBody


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
