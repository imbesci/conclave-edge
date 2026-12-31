from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from edge_api.deps import MAX_ATTACHED_ARTIFACTS, ArtifactId, ThinkingLevel


class ArtifactCommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    anchor: dict = Field(default_factory=dict)
    reply_to: str | None = Field(default=None, max_length=120)


class ArtifactCommentPatchIn(BaseModel):
    status: Literal["open", "resolved"] | None = None
    body: str | None = Field(default=None, min_length=1, max_length=2000)


class SettleTrackedIn(BaseModel):
    decisions: dict[str, Literal["accept", "reject"]] = Field(default_factory=dict, max_length=2000)
    all: Literal["accept", "reject"] | None = None
    remove_comments: bool = False
    note: str = Field(default="", max_length=500)
    only_if_latest: bool = True


class ApplyCommentsIn(BaseModel):
    comment_ids: list[str] = Field(min_length=1, max_length=25)
    comments_on: str | None = Field(default=None, max_length=120)
    instruction: str = Field(default="", max_length=4000)
    role: Literal["lead", "analyst", "researcher", "reviewer"] = "lead"
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None


class DirectEditIn(BaseModel):
    content: str = Field(min_length=1, max_length=200_000)
    title: str | None = Field(default=None, max_length=160)
    note: str = Field(default="", max_length=500)
    overwrite: bool = False


class CompareDraftIn(BaseModel):
    content: str = Field(max_length=200_000)


class AddressIn(BaseModel):
    text: str = Field(default="", max_length=16_500)
    to: Literal["people", "agent"] = "people"
    role: Literal["lead", "analyst", "researcher", "reviewer"] | None = None
    thread_root_id: str | None = Field(default=None, max_length=120)
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)


class SendIn(BaseModel):
    text: str = Field(min_length=1, max_length=16_500)
    to: Literal["people", "agent"] = "people"
    role: Literal["lead", "analyst", "researcher", "reviewer"] | None = None
    thread_root_id: str | None = Field(default=None, max_length=120)
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    check_answer: bool = False
    can_ask: bool = False
