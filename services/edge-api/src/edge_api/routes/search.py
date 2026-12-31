"""Search everything (⌘K): forwards signed-in search requests to core without logging query text."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from edge_api.proxy import ProxySpec, register_proxy_routes

router = APIRouter()

Id = Annotated[str, Field(min_length=1, max_length=120)]


class SearchIn(BaseModel):
    q: str = Field(default="", max_length=300)
    kinds: list[Id] = Field(default_factory=list, max_length=20)
    space_id: Id | None = None
    person_id: Id | None = None
    after: str | None = Field(default=None, max_length=20)
    before: str | None = Field(default=None, max_length=20)
    sort: Literal["best", "newest"] = "best"
    limit: int = Field(default=6, ge=1, le=50)
    cursor: str | None = Field(default=None, max_length=400)
    tz: str | None = Field(default=None, max_length=60)


class PeopleIn(BaseModel):
    q: str = Field(default="", max_length=80)
    limit: int = Field(default=8, ge=1, le=20)


register_proxy_routes(
    router,
    [
        ProxySpec(
            "POST", "/api/search", body=SearchIn, exclude_none=True, user_key="viewer", user_in="params"
        ),
        ProxySpec(
            "POST",
            "/api/search/people",
            body=PeopleIn,
            user_key="viewer",
            user_in="params",
            response_model=list[dict],
        ),
    ],
)
