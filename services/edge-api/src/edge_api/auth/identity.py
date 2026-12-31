from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class EntraIdentity:
    principal_id: str
    display_name: str
    external_oid: str
    upn: str
    acg_groups: tuple[str, ...]
    barrier: str | None
    sync_barrier: bool
    roles: tuple[tuple[str, str], ...]
    sync_roles: bool
    allow_unknown_groups: bool
    token_iat: int
    token_exp: int
    claims_digest: str
    raw_groups: tuple[str, ...] = ()
    group_source: str = "jwt"


@dataclass(frozen=True)
class _VerifiedJwt:
    principal_id: str
    display_name: str
    external_oid: str
    upn: str
    token_iat: int
    token_exp: int
    has_overage: bool
    use_graph: bool
    inline_groups: tuple[str, ...] | None
    roles: tuple[tuple[str, str], ...]
    base_claims_digest: str


@dataclass(frozen=True)
class WsAuthSession:
    """Authenticated WebSocket session state kept for periodic group rechecks and instant eviction."""

    principal_id: str
    subprotocol: str | None
    token_exp: int | None
    external_oid: str | None = None
    verified: _VerifiedJwt | None = None
    headers: dict[str, str] | None = None


@dataclass(frozen=True)
class _L1Entry:
    principal_id: str | None
    raw_groups: tuple[str, ...]
    mapped_groups: tuple[str, ...]
    barrier: str | None
    roles: tuple[tuple[str, str], ...]
    max_seen_iat: int
    accepted_iats: frozenset[int]
    claims_digest: str
    source: str
    negative: bool
    negative_detail: str
    expires_at: float
    l2_expires_at: float
    entry_allowed: bool = True


CoreSyncFn = Callable[[str, str], Awaitable[Any]]
