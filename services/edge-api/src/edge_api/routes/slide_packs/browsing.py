from __future__ import annotations

from typing import Any

from edge_api.deps import svc
from edge_api.routes.slide_packs.form_fields import _USER, _check_pack_id
from edge_api.routes.slide_packs.router import router


@router.get("/api/slide-packs")
async def list_slide_packs(
    scope: str | None = None,
    space_id: str | None = None,
    q: str | None = None,
    user: str = _USER,
) -> dict[str, Any]:
    params: dict[str, Any] = {"viewer": user}
    if scope:
        params["scope"] = scope
    if space_id:
        params["space_id"] = space_id
    if q:
        params["q"] = q
    return await svc.core("GET", "/v1/slide-packs", params=params)


@router.get("/api/slide-packs/{pack_id}")
async def get_slide_pack(pack_id: str, user: str = _USER) -> dict[str, Any]:
    _check_pack_id(pack_id)
    return await svc.core("GET", f"/v1/slide-packs/{pack_id}", params={"viewer": user})
