from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from edge_api.deps import ThinkingLevel

_MAX_MODELS_PER_PROVIDER = 10


class EnabledModelBody(BaseModel):
    id: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/+-]*$")
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    note: str = Field(default="", max_length=200)
    base_model: str = Field(default="", max_length=200)


def _pool_rules(pool: list[EnabledModelBody]) -> list[EnabledModelBody]:
    if len(pool) > _MAX_MODELS_PER_PROVIDER:
        raise ValueError(f"a provider can have at most {_MAX_MODELS_PER_PROVIDER} enabled models")
    if len({m.id for m in pool}) != len(pool):
        raise ValueError("the same model is listed twice")
    return pool


class PlatformConfigBody(BaseModel):
    """The models and subagent limits are checked here too. Core checks the rest, and that the defaults are enabled."""

    model_config = ConfigDict(extra="allow")

    model_pools: (
        dict[Literal["openrouter", "bedrock"], Annotated[list[EnabledModelBody], AfterValidator(_pool_rules)]]
        | None
    ) = None
    max_subagent_turns: int | None = Field(default=None, ge=5, le=80)
    max_concurrent_subagents: int | None = Field(default=None, ge=1, le=10)
    lead_thinking_level: ThinkingLevel | None = None
    subagent_thinking_level: ThinkingLevel | None = None


class ProviderSecretBody(BaseModel):
    api_key: str = Field(min_length=8, max_length=512)
    reason: str = Field(default="Updated provider API key", min_length=3, max_length=500)


class ConnectorSecretBody(BaseModel):
    token: str = Field(min_length=4, max_length=2048)
    reason: str = Field(default="Updated connector bearer secret", min_length=3, max_length=500)


class PlaybookRunBody(BaseModel):
    space_id: str | None = None
    input: str = Field(default="", max_length=4000)


class ToolApprovalEntryOut(BaseModel):
    tool: str
    server_id: str
    server_label: str
    label: str
    description: str = ""
    default_mode: Literal["required", "none"]
    override_mode: Literal["required", "none"] | None = None
    effective_mode: Literal["required", "none"]
    overridden: bool
    uses_temporal: bool = False
    reason: str = ""
    updated_by: str | None = None
    updated_at: Any | None = None
    can_toggle: bool
    required_permissions: list[str] = Field(default_factory=list)


class ToolApprovalMutationOut(BaseModel):
    tool: str
    default_mode: Literal["required", "none"]
    override_mode: Literal["required", "none"] | None = None
    effective_mode: Literal["required", "none"]
    overridden: bool
    reason: str = ""
    updated_by: str | None = None
    updated_at: Any | None = None


class ToolApprovalBatchOut(BaseModel):
    updated: list[ToolApprovalMutationOut]
    count: int
