"""Search everything (⌘K): forwards signed-in search requests to core without logging query text."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import svc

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


@router.post("/api/search")
async def search(body: SearchIn, user: str = Depends(current_user)) -> dict:
    """Search everything the signed-in person may see across their spaces."""
    return await svc.core(
        "POST",
        "/v1/search",
        params={"viewer": user},
        json=body.model_dump(exclude_none=True),
    )


@router.post("/api/search/people")
async def suggest_people(body: PeopleIn, user: str = Depends(current_user)) -> list[dict]:
    """People who share a space with the signed-in user, for ``from:`` suggestions."""
    return await svc.core(
        "POST",
        "/v1/search/people",
        params={"viewer": user},
        json=body.model_dump(),
    )
