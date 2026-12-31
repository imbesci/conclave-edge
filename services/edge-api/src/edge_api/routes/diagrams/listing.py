from __future__ import annotations

from typing import Any

from fastapi import Depends

from edge_api.auth.current import current_user
from edge_api.deps import svc
from edge_api.routes.diagrams.router import router


async def list_my_space_resources(
    resource: str, user: str, *, q: str | None = None, limit: int = 100
) -> list[dict[str, Any]]:
    """List room-scoped resources across every active space the signed-in person belongs to, in one call to core."""
    params: dict[str, Any] = {"viewer": user, "limit": max(1, min(limit, 200))}
    if q:
        params["q"] = q
    return await svc.core("GET", f"/v1/{resource}", params=params)


@router.get("/api/diagrams")
async def list_my_diagrams(
    q: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    """List diagrams across every active room the signed-in person belongs to."""
    return await list_my_space_resources("diagrams", user, q=q, limit=limit)
