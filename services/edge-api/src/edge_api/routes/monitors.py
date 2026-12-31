"""Monitors and watchlists: authenticated proxy from the browser to core's monitor endpoints."""

from __future__ import annotations

import re
from typing import Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from edge_api.proxy import ProxySpec, register_proxy_routes

router = APIRouter()

_MON_ID_RE = re.compile(r"^mon_[a-z0-9]+$")
_DRAFT_ID_RE = re.compile(r"^mdr_[a-z0-9]+$")
_MON_CHECK = {"monitor_id": (_MON_ID_RE, 404, "unknown monitor")}
_DRAFT_CHECK = {"draft_id": (_DRAFT_ID_RE, 404, "unknown draft")}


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


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/monitors",
            user_key="viewer",
            space_in_query=True,
            query={
                "space_id": (str | None, Query(default=None, max_length=120)),
                "limit": (int, Query(default=100, ge=1, le=200)),
            },
            omit_falsy=("space_id",),
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/monitors",
            status_code=201,
            guard="space",
            body=MonitorCreateIn,
            user_key="created_by",
        ),
        ProxySpec("GET", "/api/monitors/{monitor_id}", id_checks=_MON_CHECK, user_key="viewer"),
        ProxySpec(
            "PUT", "/api/monitors/{monitor_id}", id_checks=_MON_CHECK, body=MonitorEditIn, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/monitors/{monitor_id}", id_checks=_MON_CHECK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/monitors/{monitor_id}/{action}",
            id_checks=_MON_CHECK,
            path_types={
                "action": Literal["pause", "resume", "confirm", "check", "share", "follow", "unfollow"]
            },
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/monitor-drafts",
            status_code=201,
            guard="space",
            body=MonitorDraftIn,
            user_key="requested_by",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/monitor-drafts/{draft_id}",
            guard="space",
            id_checks=_DRAFT_CHECK,
            user_key="viewer",
        ),
    ],
)
