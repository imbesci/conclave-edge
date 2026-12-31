from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class CreateScenarioBody(BaseModel):
    template_id: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=160)
    document: dict[str, Any] | None = None
    post_message: bool = True


class SaveScenarioVersionBody(BaseModel):
    document: dict[str, Any] | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    defaults: dict[str, Any] | None = None
    cases: list[dict[str, Any]] | None = None
    note: str = Field(default="", max_length=500)
    post_message: bool = False
    base_version: int | None = Field(default=None, ge=1)
    overwrite_newer: bool = False


class ExportExcelBody(BaseModel):
    values: dict[str, Any] = Field(default_factory=dict)
    note: str = Field(default="", max_length=500)
    post_message: bool = True


class CreateLibraryCalculatorBody(BaseModel):
    slug: str | None = Field(default=None, max_length=48)
    title: str | None = Field(default=None, max_length=160)
    description: str = Field(default="", max_length=1000)
    when_to_use: str = Field(default="", max_length=400)
    category: str = Field(default="Custom", max_length=60)
    tags: list[str] = Field(default_factory=list, max_length=12)
    document: dict[str, Any] | None = None
    from_calc_id: str | None = Field(default=None, max_length=120)
    from_scenario_id: str | None = Field(default=None, max_length=120)
    test_cases: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    change_note: str = Field(default="Initial version", max_length=500)
    agent_discoverable: bool = False


class PatchLibraryCalculatorBody(BaseModel):
    slug: str | None = Field(default=None, max_length=48)
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    agent_discoverable: bool | None = None
    required_for: list[str] | None = Field(default=None, max_length=10)
    status: Literal["active", "deprecated", "archived"] | None = None


class SaveLibraryVersionBody(BaseModel):
    document: dict[str, Any]
    test_cases: list[dict[str, Any]] | None = Field(default=None, max_length=20)
    change_note: str = Field(default="", max_length=500)
    slug: str | None = Field(default=None, max_length=48)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    agent_discoverable: bool | None = None


class ValidateCalculatorBody(BaseModel):
    document: dict[str, Any]
    test_cases: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


class InstantiateCalculatorBody(BaseModel):
    space_id: str = Field(min_length=1, max_length=120)
    title: str | None = Field(default=None, max_length=160)
    post_message: bool = True


class CreatePromotionBody(BaseModel):
    request_kind: Literal["publish", "update", "enable_discovery"] = "publish"
    target_scope: Literal["space", "group", "division", "global"]
    target_space_id: str | None = Field(default=None, max_length=120)
    target_group_id: str | None = Field(default=None, max_length=120)
    target_division_id: str | None = Field(default=None, max_length=120)
    target_slug: str | None = Field(default=None, max_length=48)
    target_calc_id: str | None = Field(default=None, max_length=120)
    desired_agent_discoverable: bool = False
    desired_required_for: list[str] | None = Field(default=None, max_length=10)
    when_to_use: str | None = Field(default=None, max_length=400)
    category: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=12)
    rationale: str = Field(default="", max_length=1000)


class PromotionDecisionBody(BaseModel):
    allow: bool
    reason: str = Field(default="", max_length=1000)
    reviewed_sha256: str | None = Field(default=None, max_length=128)


class PromotionCancelBody(BaseModel):
    reason: str = Field(default="", max_length=500)


class ApprovalPolicyStageBody(BaseModel):
    kind: Literal["role", "permission", "group", "user", "room_peer"]
    id: str = ""
    label: str = ""


class UpdateApprovalPolicyBody(BaseModel):
    division_id: str | None = Field(default=None, max_length=120)
    stages: list[ApprovalPolicyStageBody] = Field(min_length=1, max_length=4)
    allow_self_approve: bool = False
    reminder_hours: int = Field(default=24, ge=1, le=720)
    ttl_hours: int = Field(default=168, ge=1, le=2160)
