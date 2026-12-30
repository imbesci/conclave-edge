"""The board: a person's widgets, and reading the data behind them again.

A widget is a recipe that core checks, never code. The reads go through the agents API, which uses the person's own access
and no model; what comes back is stored by core, so this only passes on the board as core shows it.
"""

from __future__ import annotations

import re
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import _require_active_user, svc
from ..proxy import ProxySpec, register_proxy_routes
from .features import require_feature

router = APIRouter(dependencies=[Depends(require_feature("board"))])

_WIDGET_CHK = {"widget_id": (re.compile(r"^wg_[a-zA-Z0-9]{4,64}$"), 404, "widget not found")}


class WidgetBody(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    spec: dict[str, Any]
    size: Literal["s", "m", "l"] = "m"
    refresh_minutes: Literal[15, 60, 1440] = 15


class WidgetPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=80)
    spec: dict[str, Any] | None = None
    size: Literal["s", "m", "l"] | None = None
    refresh_minutes: Literal[15, 60, 1440] | None = None


class DraftsBody(BaseModel):
    message_id: str | None = Field(default=None, max_length=120)
    task_id: str | None = Field(default=None, max_length=120)
    object_ref: str | None = Field(default=None, max_length=256)


class OrderBody(BaseModel):
    widget_ids: list[str] = Field(max_length=100)


class RefreshBody(BaseModel):
    widget_ids: list[str] | None = Field(default=None, max_length=100)
    force: bool = False


class PreviewBody(BaseModel):
    spec: dict[str, Any]


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/board", user_key="viewer"),
        ProxySpec("PUT", "/api/board/order", body=OrderBody, user_key="actor"),
        ProxySpec("GET", "/api/widget-sources", user_key="viewer"),
        ProxySpec("POST", "/api/widget-drafts", body=DraftsBody, exclude_none=True, user_key="viewer"),
        ProxySpec("POST", "/api/widgets", body=WidgetBody, user_key="actor", status_code=201),
        ProxySpec("PATCH", "/api/widgets/{widget_id}", id_checks=_WIDGET_CHK, body=WidgetPatch, exclude_none=True, user_key="actor"),
        ProxySpec("DELETE", "/api/widgets/{widget_id}", id_checks=_WIDGET_CHK, user_key="actor"),
    ],
)


@router.post("/api/board/refresh")
async def refresh(body: RefreshBody, user: str = Depends(current_user)) -> dict[str, Any]:
    """Read the widgets that are due again, or the ones named, and return the board."""
    await svc.agents_call("POST", "/v1/widgets/refresh", json={"viewer": user, **body.model_dump(exclude_none=True)})
    return await svc.core("GET", "/v1/board", params={"viewer": user})


@router.post("/api/board/preview")
async def preview(body: PreviewBody, user: str = Depends(current_user)) -> dict[str, Any]:
    """What a widget would show, before it is saved. Nothing is stored."""
    await _require_active_user(user)
    out = await svc.agents_call("POST", "/v1/widgets/refresh", json={"viewer": user, "preview": body.spec})
    got = out.get("preview") or {}
    return {"rows": got.get("rows"), "error": got.get("error")}
