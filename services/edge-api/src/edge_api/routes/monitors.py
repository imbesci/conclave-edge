"""Monitors and watchlists: authenticated proxy from the browser to core's monitor endpoints."""

from __future__ import annotations

import re
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import _space_for, svc

router = APIRouter()

_MON_ID_RE = re.compile(r"^mon_[a-z0-9]+$")
_DRAFT_ID_RE = re.compile(r"^mdr_[a-z0-9]+$")


def _check_monitor_id(monitor_id: str) -> str:
    if not _MON_ID_RE.fullmatch(monitor_id):
        raise HTTPException(404, "unknown monitor")
    return monitor_id


def _check_draft_id(draft_id: str) -> str:
    if not _DRAFT_ID_RE.fullmatch(draft_id):
        raise HTTPException(404, "unknown draft")
    return draft_id


class FigurePayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=300)


class ConditionPayload(BaseModel):
    type: Literal["below", "above", "crosses", "change", "becomes", "any_change", "new_document"]
    subject: str | None = Field(default=None, max_length=120)
    figure: str | None = Field(default=None, max_length=120)
    limit: str | None = Field(default=None, max_length=40)
    margin: str | None = Field(default=None, max_length=40)
    by: str | None = Field(default=None, max_length=40)
    relative: bool = False
    since: Literal["last", "baseline"] = "last"
    direction: Literal["either", "up", "down"] = "either"
    value: str | None = Field(default=None, max_length=120)


class SchedulePayload(BaseModel):
    every: Literal["none", "hour", "day", "weekday", "week", "month"] = "none"
    time: str = Field(default="08:00", pattern=r"^([01]?\d|2[0-3]):[0-5]\d$")
    day: int = Field(default=1, ge=0, le=28)
    timezone: str = Field(default="America/New_York", max_length=64)


class MonitorBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    subjects: list[str] = Field(min_length=1, max_length=20)
    figures: list[FigurePayload] = Field(default_factory=list, max_length=8)
    conditions: list[ConditionPayload] = Field(min_length=1, max_length=20)
    schedule: SchedulePayload = Field(default_factory=SchedulePayload)
    on_changes: list[Literal["files", "documents", "data"]] = Field(default_factory=list, max_length=3)
    tell: Literal["people", "everyone"] = "people"
    tell_people: list[str] = Field(default_factory=list, max_length=50)
    post_in_room: bool = False
    daily_limit: int = Field(default=12, ge=1, le=48)


class MonitorCreateIn(MonitorBase):
    draft_id: str | None = Field(default=None, max_length=80)
    message_id: str | None = Field(default=None, max_length=80)


class MonitorEditIn(MonitorBase):
    restart: bool = False


class MonitorDraftIn(BaseModel):
    request: str = Field(default="", max_length=1000)
    message_id: str | None = Field(default=None, max_length=80)


@router.get("/api/monitors")
async def list_monitors(
    space_id: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=200),
    user: str = Depends(current_user),
) -> dict:
    params: dict[str, object] = {"viewer": user, "limit": limit}
    if space_id:
        await _space_for(space_id, user)
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/monitors", params=params)


@router.post("/api/spaces/{space_id}/monitors", status_code=201)
async def create_monitor(
    space_id: str,
    body: MonitorCreateIn,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    payload = {**body.model_dump(), "created_by": user}
    return await svc.core("POST", f"/v1/spaces/{quote(space_id, safe='')}/monitors", json=payload)


@router.get("/api/monitors/{monitor_id}")
async def get_monitor(
    monitor_id: str,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_monitor_id(monitor_id)
    return await svc.core("GET", f"/v1/monitors/{mid}", params={"viewer": user})


@router.put("/api/monitors/{monitor_id}")
async def edit_monitor(
    monitor_id: str,
    body: MonitorEditIn,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_monitor_id(monitor_id)
    payload = {**body.model_dump(), "actor": user}
    return await svc.core("PUT", f"/v1/monitors/{mid}", json=payload)


@router.delete("/api/monitors/{monitor_id}")
async def delete_monitor(
    monitor_id: str,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_monitor_id(monitor_id)
    return await svc.core("DELETE", f"/v1/monitors/{mid}", params={"actor": user})


@router.post("/api/monitors/{monitor_id}/{action}")
async def act_on_monitor(
    monitor_id: str,
    action: Literal["pause", "resume", "confirm", "check", "share", "follow", "unfollow"],
    user: str = Depends(current_user),
) -> dict:
    mid = _check_monitor_id(monitor_id)
    return await svc.core("POST", f"/v1/monitors/{mid}/{action}", json={"actor": user})


@router.post("/api/spaces/{space_id}/monitor-drafts", status_code=201)
async def create_monitor_draft(
    space_id: str,
    body: MonitorDraftIn,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    payload = {"requested_by": user, "request": body.request, "message_id": body.message_id}
    return await svc.core("POST", f"/v1/spaces/{quote(space_id, safe='')}/monitor-drafts", json=payload)


@router.get("/api/spaces/{space_id}/monitor-drafts/{draft_id}")
async def get_monitor_draft(
    space_id: str,
    draft_id: str,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    did = _check_draft_id(draft_id)
    return await svc.core(
        "GET",
        f"/v1/spaces/{quote(space_id, safe='')}/monitor-drafts/{did}",
        params={"viewer": user},
    )
