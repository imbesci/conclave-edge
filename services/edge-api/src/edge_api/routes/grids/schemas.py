from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class KnownFilesBody(BaseModel):
    sha256s: list[str] = Field(min_length=1, max_length=1_000)


class QuestionSetBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    space_id: str | None = Field(default=None, max_length=120)


class GridCreateBody(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    from_set_ids: list[str] = Field(default_factory=list, max_length=10)
    artifact_ids: list[str] = Field(default_factory=list, max_length=1_000)


class GridRenameBody(BaseModel):
    title: str = Field(min_length=1, max_length=160)


class GridRowsBody(BaseModel):
    artifact_ids: list[str] = Field(min_length=1, max_length=1_000)


class GridColumnsBody(BaseModel):
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    from_set_ids: list[str] = Field(default_factory=list, max_length=10)


class GridColumnPatchBody(BaseModel):
    question: dict[str, Any]


class GridColumnsOrderBody(BaseModel):
    column_ids: list[str] = Field(min_length=1, max_length=40)


class GridAskAgainBody(BaseModel):
    row_ids: list[str] | None = Field(default=None, max_length=1_000)
    column_ids: list[str] | None = Field(default=None, max_length=40)
    only: Literal["all", "failed", "flagged", "not_stated"] = "all"
    replace_corrections: bool = False


class GridStopBody(BaseModel):
    row_ids: list[str] | None = Field(default=None, max_length=1_000)


class GridSourceBody(BaseModel):
    quote: str = Field(min_length=1, max_length=1000)
    page: int | None = Field(default=None, ge=1, le=100_000)


class GridCellChangeBody(BaseModel):
    action: Literal["correct", "confirm", "withdraw"] = "correct"
    stated: bool = True
    value: str | list[str] = Field(default="", max_length=4000)
    reason: str = Field(default="", max_length=500)
    answer_id: str | None = Field(default=None, max_length=120)
    agent_answer_id: str | None = Field(default=None, max_length=120)
    source: GridSourceBody | None = None
