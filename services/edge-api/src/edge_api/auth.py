"""Who is calling.

Supports three edge authentication modes via ``CONCLAVE_EDGE_AUTH``:
- ``entra``: Microsoft Entra ID (OIDC / Bearer JWT or reverse-proxy forwarded token) with RS256/384/512
  JWKS verification, optional required site-entry ACG group check on every HTTP and WebSocket call,
  2-tier multi-replica group caching (L1 in-replica memory + L2 shared cache in core/Postgres with
  15m soft stale-while-revalidate fenced leases and a strict 20m hard fail-closed cutoff), single-flight
  coalescing, delegated (``/me/...``) and app-only (``/users/{oid}/...``) Microsoft Graph support,
  fail-closed barrier enforcement, and atomic synchronization into ``conclave-core``.
- ``alb``: AWS Application Load Balancer OIDC (ES256 ``x-amzn-oidc-data``).
- ``dev``: Local header (``x-conclave-user`` or ``?as=`` on WebSockets); refused unless
  ``CONCLAVE_EDGE_DEV_AUTH_OK=1`` is explicitly set.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote, urlparse

import httpx
import jwt
from fastapi import HTTPException, Request, WebSocket

log = logging.getLogger("conclave.edge.auth")
_KID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_REGION_RE = re.compile(r"^[a-z]{2}-[a-z]+-\d+$")
_TENANT_RE = re.compile(r"^[A-Za-z0-9.-]{3,80}$")
_DIV_SCOPE_RE = re.compile(r"^[a-z0-9][a-z0-9_]{1,48}$")
_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
_ENTRA_ALGS = ("RS256", "RS384", "RS512")
_MAX_TOKEN_BYTES = 32_768
_MAX_OVERAGE_PAGES = 10
_MAX_OVERAGE_GROUPS = 2_000
_MAX_CACHE_ENTRIES = 2_048
_MAX_GROUP_CACHE_TTL = 1_200  # strict 20-minute ceiling
_CHECK_MEMBER_BATCH = 20
_FOLLOWER_POLL_STEPS = 20
_FOLLOWER_POLL_INTERVAL = 0.15
_MAX_ACCEPTED_IATS = 8

_DEFAULT_ROLE_MAP = {
    "Conclave.SuperAdmin": "super_admin",
    "Conclave.PlatformAdmin": "platform_admin",
    "Conclave.ComplianceAdmin": "compliance_admin",
}


def _parse_json_str_map(env_name: str, *, allowed_values: set[str] | None = None) -> dict[str, str]:
    raw = os.environ.get(env_name, "").strip()
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"{env_name} must be valid JSON: {exc}") from exc
    if not isinstance(parsed, dict) or not all(
        isinstance(k, str) and k.strip() and isinstance(v, str) and v.strip()
        for k, v in parsed.items()
    ):
        raise RuntimeError(f"{env_name} must be a JSON object mapping non-empty strings to strings")
    out = {k.strip(): v.strip() for k, v in parsed.items()}
    if allowed_values is not None:
        bad = {v for v in out.values() if v not in allowed_values}
        if bad:
            raise RuntimeError(
                f"{env_name} has invalid values {sorted(bad)}; expected subset of {sorted(allowed_values)}"
            )
    return out


def _validate_url(url: str, env_name: str, *, allow_insecure: bool) -> str:
    parsed = urlparse(url)
    allowed_schemes = ("https", "http") if allow_insecure else ("https",)
    if parsed.scheme not in allowed_schemes or not parsed.netloc:
        raise RuntimeError(f"{env_name} must be a valid {' or '.join(allowed_schemes)} URL")
    return url


def _derive_graph_me_url(graph_url: str) -> str:
    parsed = urlparse(graph_url)
    path = parsed.path
    for marker in ("/me/transitiveMemberOf", "/me/getMemberGroups", "/me/checkMemberGroups", "/me/"):
        if marker in path:
            me_path = path.split(marker, 1)[0] + "/me"
            break
    else:
        me_path = "/v1.0/me"
    return f"{parsed.scheme}://{parsed.netloc}{me_path}?$select=id,userPrincipalName"


def _graph_user_url(graph_url: str, external_oid: str) -> str:
    """Rewrite a delegated ``/me/...`` Graph URL to an app-only ``/users/{oid}/...`` URL."""
    parsed = urlparse(graph_url)
    safe_oid = quote(external_oid, safe="")
    path = parsed.path
    if "/me/" in path:
        new_path = path.replace("/me/", f"/users/{safe_oid}/", 1)
    elif path.endswith("/me"):
        new_path = path[:-3] + f"/users/{safe_oid}"
    else:
        new_path = path
    q = f"?{parsed.query}" if parsed.query else ""
    return f"{parsed.scheme}://{parsed.netloc}{new_path}{q}"


def _is_app_only_graph_token(graph_token: str) -> bool:
    """Detect an Entra app-only (client_credentials) JWT so we call /users/{oid}/... instead of /me."""
    if graph_token.count(".") != 2:
        return False
    try:
        claims = jwt.decode(graph_token, options={"verify_signature": False})
    except jwt.PyJWTError:
        return False
    if not isinstance(claims, dict):
        return False
    if str(claims.get("idtyp") or "").strip().lower() == "app":
        return True
    return bool(claims.get("roles") and not claims.get("scp") and not claims.get("upn") and not claims.get("oid"))


def _parse_role_spec(spec: str) -> dict[str, str] | None:
    if spec in ("super_admin", "platform_admin", "compliance_admin"):
        return {"role": spec, "scope_id": "*"}
    if spec.startswith("division_admin:"):
        scope = spec.split(":", 1)[1].strip()
        if _DIV_SCOPE_RE.fullmatch(scope):
            return {"role": "division_admin", "scope_id": scope}
    return None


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


CoreSyncFn = Callable[[str, str], Awaitable[Any]]


class Auth:
    def __init__(self) -> None:
        self.mode = os.environ.get("CONCLAVE_EDGE_AUTH", "dev").strip().lower()
        if self.mode not in ("dev", "alb", "entra"):
            raise RuntimeError(f"unsupported CONCLAVE_EDGE_AUTH mode: {self.mode!r}")
        self.region = os.environ.get("AWS_REGION", "us-east-1")
        self.alb_arn = os.environ.get("CONCLAVE_ALB_ARN", "").strip()
        self.allow_any_alb = os.environ.get("CONCLAVE_ALB_ARN_ALLOW_ANY") == "1"
        self.claim = os.environ.get("CONCLAVE_PRINCIPAL_CLAIM", "preferred_username").strip() or "preferred_username"
        raw_domains = os.environ.get("CONCLAVE_EMAIL_DOMAIN", "").strip().lower()
        self.email_domains = [d.strip() for d in raw_domains.split(",") if d.strip()]
        self.email_domain = self.email_domains[0] if self.email_domains else ""

        # Entra ID configuration
        self.entra_tenant_id = os.environ.get("CONCLAVE_ENTRA_TENANT_ID", "").strip()
        aud_raw = (
            os.environ.get("CONCLAVE_ENTRA_AUDIENCE", "").strip()
            or os.environ.get("CONCLAVE_ENTRA_CLIENT_ID", "").strip()
        )
        self.entra_audiences = [a.strip() for a in aud_raw.split(",") if a.strip()]
        allow_http = os.environ.get("CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP") == "1"
        self.entra_jwks_url = os.environ.get("CONCLAVE_ENTRA_JWKS_URL", "").strip()
        iss_raw = os.environ.get("CONCLAVE_ENTRA_ISSUERS", "").strip()
        self.entra_issuers = [x.strip() for x in iss_raw.split(",") if x.strip()]
        hdr_raw = os.environ.get(
            "CONCLAVE_ENTRA_TOKEN_HEADERS",
            "authorization,x-ms-token-aad-id-token,x-forwarded-access-token",
        )
        self.entra_token_headers = [h.strip().lower() for h in hdr_raw.split(",") if h.strip()]
        self.entra_graph_token_header = (
            os.environ.get("CONCLAVE_ENTRA_GRAPH_TOKEN_HEADER", "x-ms-token-aad-access-token").strip().lower()
        )
        self.entra_graph_url = os.environ.get(
            "CONCLAVE_ENTRA_GRAPH_URL",
            "https://graph.microsoft.com/v1.0/me/getMemberGroups",
        ).strip()
        self.entra_graph_me_url = os.environ.get("CONCLAVE_ENTRA_GRAPH_ME_URL", "").strip() or _derive_graph_me_url(
            self.entra_graph_url
        )
        self.entra_graph_mode = os.environ.get("CONCLAVE_ENTRA_GRAPH_MODE", "auto").strip() or "auto"
        if self.entra_graph_mode not in ("auto", "getMemberGroups", "checkMemberGroups", "transitiveMemberOf"):
            raise RuntimeError(f"unsupported CONCLAVE_ENTRA_GRAPH_MODE: {self.entra_graph_mode!r}")
        # M-4: Default securityEnabledOnly=false so existing M365/non-security groups are never silently dropped.
        self.entra_graph_security_only = os.environ.get("CONCLAVE_ENTRA_GRAPH_SECURITY_ONLY", "0").strip() == "1"

        # Optional Edge app-only client credentials for Microsoft Graph (H-3).
        self.entra_graph_client_id = os.environ.get("CONCLAVE_ENTRA_GRAPH_CLIENT_ID", "").strip()
        self.entra_graph_client_secret = os.environ.get("CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET", "").strip()
        self.entra_graph_token_url = os.environ.get("CONCLAVE_ENTRA_GRAPH_TOKEN_URL", "").strip()

        entry_raw = os.environ.get("CONCLAVE_ENTRA_ENTRY_GROUPS", "").strip()
        self.entra_entry_groups: tuple[str, ...] = tuple(
            dict.fromkeys(g.strip() for g in entry_raw.split(",") if g.strip())
        )
        if self.entra_entry_groups and self.mode != "entra":
            raise RuntimeError("CONCLAVE_ENTRA_ENTRY_GROUPS requires CONCLAVE_EDGE_AUTH=entra")

        # H-2: When CONCLAVE_ENTRA_ENTRY_GROUPS is set and GROUP_SOURCE is unset, default to 'graph'
        # so the 20-minute Graph-backed group cache and hard cutoff apply automatically.
        raw_group_source = os.environ.get("CONCLAVE_ENTRA_GROUP_SOURCE", "").strip().lower()
        if raw_group_source:
            self.entra_group_source = raw_group_source
        elif self.entra_entry_groups:
            self.entra_group_source = "graph"
        else:
            self.entra_group_source = "auto"
        if self.entra_group_source not in ("auto", "graph", "jwt"):
            raise RuntimeError(f"unsupported CONCLAVE_ENTRA_GROUP_SOURCE: {self.entra_group_source!r}")

        self.entra_group_map = _parse_json_str_map("CONCLAVE_ENTRA_GROUP_MAP")
        self.entra_acg_prefix = os.environ.get("CONCLAVE_ENTRA_ACG_PREFIX", "").strip()
        self.entra_barrier_groups = _parse_json_str_map(
            "CONCLAVE_ENTRA_BARRIER_GROUPS", allowed_values={"public", "private"}
        )
        raw_role_map = _parse_json_str_map("CONCLAVE_ENTRA_ROLE_MAP")
        for k, v in raw_role_map.items():
            if _parse_role_spec(v) is None:
                raise RuntimeError(f"CONCLAVE_ENTRA_ROLE_MAP entry {k!r} -> {v!r} is not a valid Conclave role")
        self.entra_role_map = {**_DEFAULT_ROLE_MAP, **raw_role_map}
        sync_roles_env = os.environ.get("CONCLAVE_ENTRA_SYNC_ROLES", "").strip()
        self.entra_sync_roles = (sync_roles_env == "1") if sync_roles_env != "" else bool(raw_role_map)
        self.entra_allow_unknown_groups = os.environ.get("CONCLAVE_ENTRA_ALLOW_UNKNOWN_GROUPS") == "1"

        # 2-tier caching TTLs (hard ceiling capped at 20 minutes = 1200s):
        raw_sync_ttl = os.environ.get("CONCLAVE_ENTRA_SYNC_CACHE_TTL", "").strip()
        self.entra_sync_cache_ttl = max(0.0, min(300.0, float(raw_sync_ttl or "60")))
        raw_group_ttl = os.environ.get("CONCLAVE_ENTRA_GROUP_CACHE_TTL", "").strip()
        if raw_group_ttl != "":
            self.entra_group_cache_ttl = max(0, min(_MAX_GROUP_CACHE_TTL, int(float(raw_group_ttl))))
        elif raw_sync_ttl == "0":
            self.entra_group_cache_ttl = 0
        else:
            self.entra_group_cache_ttl = _MAX_GROUP_CACHE_TTL
        raw_refresh_after = os.environ.get("CONCLAVE_ENTRA_GROUP_REFRESH_AFTER", "").strip()
        default_soft = min(900, self.entra_group_cache_ttl)
        self.entra_group_refresh_after = (
            max(0, min(self.entra_group_cache_ttl, int(float(raw_refresh_after))))
            if raw_refresh_after != ""
            else default_soft
        )
        raw_neg_ttl = os.environ.get("CONCLAVE_ENTRA_NEGATIVE_CACHE_TTL", "").strip()
        default_neg = 0.0 if self.entra_group_cache_ttl == 0 else 30.0
        self.entra_negative_cache_ttl = max(
            0.0, min(300.0, float(raw_neg_ttl) if raw_neg_ttl != "" else default_neg)
        )
        self.entra_graph_lease_seconds = max(
            5, min(120, int(os.environ.get("CONCLAVE_ENTRA_GRAPH_LEASE_SECONDS", "30")))
        )
        self.entra_jwks_ttl = max(60.0, min(3600.0, float(os.environ.get("CONCLAVE_ENTRA_JWKS_TTL", "900"))))
        self.entra_clock_skew = max(0, min(120, int(os.environ.get("CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS", "30"))))

        # Runtime caches, eviction generations, live WS callbacks & single-flight state (async-safe)
        self._jwks_lock = asyncio.Lock()
        self._jwks_keys: dict[str, Any] = {}
        self._jwks_fetched_at = 0.0
        self._jwks_last_forced_refresh = 0.0
        self._app_token_lock = asyncio.Lock()
        self._app_token: str = ""
        self._app_token_expires_at = 0.0
        self._l1_cache: dict[str, _L1Entry] = {}
        self._failure_cache: dict[str, tuple[int, str, float]] = {}
        self._global_evict_gen = 0
        self._oid_evict_gen: dict[str, int] = {}
        self._live_sessions: dict[int, tuple[str, str | None, Callable[[], None]]] = {}
        self._next_live_id = 0
        self._oid_locks: dict[str, asyncio.Lock] = {}
        self._graph_me_verified: dict[tuple[str, str], float] = {}
        self._graph_retry_after = 0.0
        self._bg_tasks: set[asyncio.Task[Any]] = set()
        self._eviction_stream_connected = False
        self._eviction_stream_reconnects = 0
        self._stats: dict[str, int] = {
            "l1_hits": 0,
            "l1_negative_hits": 0,
            "l2_fresh_hits": 0,
            "l2_stale_hits": 0,
            "bg_refreshes": 0,
            "sync_refreshes": 0,
            "graph_calls": 0,
            "graph_429s": 0,
            "graph_errors": 0,
            "entry_denied": 0,
            "evictions": 0,
            "ws_rechecks": 0,
        }

        if self.mode == "dev" and os.environ.get("CONCLAVE_EDGE_DEV_AUTH_OK") != "1":
            raise RuntimeError("dev sign-in is for local use only; set CONCLAVE_EDGE_DEV_AUTH_OK=1 to allow it")
        if self.mode == "alb":
            if not _REGION_RE.fullmatch(self.region):
                raise RuntimeError(f"invalid AWS_REGION: {self.region!r}")
            if not self.alb_arn and not self.allow_any_alb:
                raise RuntimeError(
                    "CONCLAVE_ALB_ARN must be set in alb auth mode (or temporarily set oidc.allowAnyAlbBootstrap=true during first deploy)"
                )
            if not self.email_domains:
                raise RuntimeError("CONCLAVE_EMAIL_DOMAIN must be set in alb auth mode (e.g. 'firm.example.com')")
            if not self.alb_arn and self.allow_any_alb:
                log.warning(
                    "CONCLAVE_ALB_ARN_ALLOW_ANY=1 is enabled; pin CONCLAVE_ALB_ARN to the Ingress ALB ARN immediately after first deploy"
                )
        if self.mode == "entra":
            if self.claim.lower() == "email":
                raise RuntimeError(
                    "CONCLAVE_PRINCIPAL_CLAIM cannot be 'email' in entra auth mode (mutable claim); use 'preferred_username' or 'upn'"
                )
            if not self.entra_tenant_id or not _TENANT_RE.fullmatch(self.entra_tenant_id):
                raise RuntimeError("CONCLAVE_ENTRA_TENANT_ID must be set to a valid Entra tenant ID in entra auth mode")
            if not self.entra_audiences:
                raise RuntimeError(
                    "CONCLAVE_ENTRA_AUDIENCE (or CONCLAVE_ENTRA_CLIENT_ID) must be set in entra auth mode"
                )
            if not self.email_domains:
                raise RuntimeError(
                    "CONCLAVE_EMAIL_DOMAIN must be set in entra auth mode (e.g. 'firm.example.com')"
                )
            if not self.entra_jwks_url:
                self.entra_jwks_url = (
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/discovery/v2.0/keys"
                )
            if self.entra_graph_client_id and not self.entra_graph_client_secret:
                raise RuntimeError("CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET must be set when CONCLAVE_ENTRA_GRAPH_CLIENT_ID is set")
            if self.entra_graph_client_secret and not self.entra_graph_client_id:
                raise RuntimeError("CONCLAVE_ENTRA_GRAPH_CLIENT_ID must be set when CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET is set")
            if not self.entra_graph_token_url and self.entra_graph_client_id:
                self.entra_graph_token_url = (
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/oauth2/v2.0/token"
                )
            _validate_url(self.entra_jwks_url, "CONCLAVE_ENTRA_JWKS_URL", allow_insecure=allow_http)
            _validate_url(self.entra_graph_url, "CONCLAVE_ENTRA_GRAPH_URL", allow_insecure=allow_http)
            _validate_url(self.entra_graph_me_url, "CONCLAVE_ENTRA_GRAPH_ME_URL", allow_insecure=allow_http)
            if self.entra_graph_token_url:
                _validate_url(self.entra_graph_token_url, "CONCLAVE_ENTRA_GRAPH_TOKEN_URL", allow_insecure=allow_http)
            # M-4: Fail fast at startup when explicit CONCLAVE_ENTRA_GRAPH_MODE disagrees with CONCLAVE_ENTRA_GRAPH_URL.
            if self.entra_graph_mode != "auto":
                low_path = urlparse(self.entra_graph_url).path.lower()
                expected_marker = self.entra_graph_mode.lower()
                if expected_marker not in low_path:
                    raise RuntimeError(
                        f"CONCLAVE_ENTRA_GRAPH_MODE={self.entra_graph_mode!r} does not match CONCLAVE_ENTRA_GRAPH_URL={self.entra_graph_url!r}"
                    )
            if self._resolved_graph_mode() == "checkMemberGroups":
                bad_targets = [g for g in self._known_target_group_ids() if not _UUID_RE.fullmatch(g)]
                if bad_targets:
                    raise RuntimeError(
                        f"checkMemberGroups requires UUID group IDs; invalid targets: {bad_targets[:5]}"
                    )
            if not self.entra_issuers:
                self.entra_issuers = [
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/v2.0",
                    f"https://sts.windows.net/{self.entra_tenant_id}/",
                ]

    def stats(self) -> dict[str, Any]:
        return {
            **self._stats,
            "eviction_stream_connected": self._eviction_stream_connected,
            "eviction_stream_reconnects": self._eviction_stream_reconnects,
            "l1_size": len(self._l1_cache),
        }

    def set_eviction_stream_connected(self, connected: bool, *, reconnected: bool = False) -> None:
        self._eviction_stream_connected = connected
        if reconnected:
            self._eviction_stream_reconnects += 1

    def register_live_session(
        self,
        principal_id: str,
        external_oid: str | None,
        on_evict: Callable[[], None],
    ) -> Callable[[], None]:
        """Register an active WebSocket callback so SCIM/entry-group evictions close it immediately (H-1)."""
        self._next_live_id += 1
        sid = self._next_live_id
        self._live_sessions[sid] = (principal_id, external_oid.strip().lower() if external_oid else None, on_evict)

        def _unreg() -> None:
            self._live_sessions.pop(sid, None)

        return _unreg

    def _notify_live_sessions(self, *, oid_key: str | None = None, principal_id: str | None = None) -> None:
        for _sid, (pid, oid, cb) in list(self._live_sessions.items()):
            if (oid_key and oid == oid_key) or (principal_id and pid == principal_id):
                try:
                    cb()
                except Exception:
                    log.debug("live session eviction callback failed", exc_info=True)

    def evict_all(self) -> None:
        """Flush L1 cache (called on SSE eviction stream reconnect so missed events never linger — M-2)."""
        self._global_evict_gen += 1
        self._l1_cache.clear()
        self._failure_cache.clear()
        self._stats["evictions"] += 1

    def evict_oid(
        self,
        external_oid: str | None = None,
        principal_id: str | None = None,
        *,
        close_sockets: bool = True,
    ) -> None:
        """Immediately evict a user from L1 cache, bump eviction gen (M-2), and optionally close live sockets (H-1)."""
        oid_key = external_oid.strip().lower() if external_oid else None
        pid = principal_id.strip() if principal_id else None
        removed = False
        if oid_key:
            self._oid_evict_gen[oid_key] = self._oid_evict_gen.get(oid_key, 0) + 1
            if self._l1_cache.pop(oid_key, None) is not None:
                removed = True
            self._failure_cache.pop(oid_key, None)
        if pid:
            for k in [k for k, v in self._l1_cache.items() if v.principal_id == pid]:
                self._oid_evict_gen[k] = self._oid_evict_gen.get(k, 0) + 1
                self._l1_cache.pop(k, None)
                self._failure_cache.pop(k, None)
                removed = True
        if removed or oid_key or pid:
            self._stats["evictions"] += 1
        if close_sockets and (oid_key or pid):
            self._notify_live_sessions(oid_key=oid_key, principal_id=pid)

    def close(self) -> None:
        for t in list(self._bg_tasks):
            if not t.done():
                t.cancel()
        self._bg_tasks.clear()

    def _lock_for(self, oid_key: str) -> asyncio.Lock:
        lock = self._oid_locks.get(oid_key)
        if lock is None:
            if len(self._oid_locks) >= _MAX_CACHE_ENTRIES:
                for k in [k for k, lk in list(self._oid_locks.items()) if not lk.locked()]:
                    self._oid_locks.pop(k, None)
            lock = asyncio.Lock()
            self._oid_locks[oid_key] = lock
        return lock

    def _put_l1(
        self,
        oid_key: str,
        entry: _L1Entry,
        *,
        expected_global_gen: int | None = None,
        expected_oid_gen: int | None = None,
    ) -> None:
        """Insert into L1 only if no eviction occurred while the lookup was in flight (M-2), with bounded partial pruning."""
        now = time.monotonic()
        if entry.expires_at <= now:
            return
        if expected_global_gen is not None and self._global_evict_gen != expected_global_gen:
            return
        if expected_oid_gen is not None and self._oid_evict_gen.get(oid_key, 0) != expected_oid_gen:
            return
        if len(self._l1_cache) >= _MAX_CACHE_ENTRIES and oid_key not in self._l1_cache:
            expired = [k for k, v in self._l1_cache.items() if now >= v.expires_at]
            for k in expired:
                self._l1_cache.pop(k, None)
            if len(self._l1_cache) >= _MAX_CACHE_ENTRIES:
                # Drop oldest 10% by expiry instead of clearing the entire cache.
                drop_count = max(1, _MAX_CACHE_ENTRIES // 10)
                oldest = sorted(self._l1_cache.items(), key=lambda kv: kv[1].expires_at)[:drop_count]
                for k, _ in oldest:
                    self._l1_cache.pop(k, None)
        self._l1_cache[oid_key] = entry

    def _put_failure(self, oid_key: str, status_code: int, detail: str) -> None:
        """Cache short-lived per-oid failures to prevent Graph quota burn and serial retry storms (M-1)."""
        if status_code == 503:
            ttl = 3.0
        elif status_code in (401, 403):
            ttl = min(15.0, self.entra_negative_cache_ttl)
        else:
            return
        if ttl <= 0:
            return
        now = time.monotonic()
        if len(self._failure_cache) >= _MAX_CACHE_ENTRIES:
            for k in [k for k, v in list(self._failure_cache.items()) if now >= v[2]]:
                self._failure_cache.pop(k, None)
            if len(self._failure_cache) >= _MAX_CACHE_ENTRIES:
                drop = sorted(self._failure_cache.items(), key=lambda kv: kv[1][2])[: max(1, _MAX_CACHE_ENTRIES // 10)]
                for k, _ in drop:
                    self._failure_cache.pop(k, None)
        self._failure_cache[oid_key] = (status_code, detail, now + ttl)

    def _check_failure_cache(self, oid_key: str) -> None:
        hit = self._failure_cache.get(oid_key)
        if hit is None:
            return
        status_code, detail, exp = hit
        if time.monotonic() < exp:
            raise HTTPException(status_code, detail)
        self._failure_cache.pop(oid_key, None)

    def _extract_graph_token(self, headers, *, is_websocket: bool = False) -> str:
        raw_graph_tok = (headers.get(self.entra_graph_token_header) or "").strip()
        if raw_graph_tok.lower().startswith("bearer "):
            raw_graph_tok = raw_graph_tok[7:].strip()
        if raw_graph_tok:
            return raw_graph_tok
        if is_websocket:
            raw_proto = headers.get("sec-websocket-protocol") or ""
            for part in (p.strip() for p in raw_proto.split(",") if p.strip()):
                if part.startswith("conclave-graph."):
                    tok = part[len("conclave-graph.") :].strip()
                    if tok:
                        return tok
        return ""

    async def _acquire_app_graph_token(self) -> str:
        """Acquire and cache an app-only Microsoft Graph token via OAuth2 client_credentials (H-3)."""
        if not (self.entra_graph_client_id and self.entra_graph_client_secret and self.entra_graph_token_url):
            return ""
        now = time.monotonic()
        if self._app_token and now < self._app_token_expires_at:
            return self._app_token
        async with self._app_token_lock:
            now = time.monotonic()
            if self._app_token and now < self._app_token_expires_at:
                return self._app_token
            try:
                async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as c:
                    r = await c.post(
                        self.entra_graph_token_url,
                        data={
                            "grant_type": "client_credentials",
                            "client_id": self.entra_graph_client_id,
                            "client_secret": self.entra_graph_client_secret,
                            "scope": "https://graph.microsoft.com/.default",
                        },
                        headers={"Accept": "application/json"},
                    )
                    if r.status_code != 200:
                        self._stats["graph_errors"] += 1
                        raise HTTPException(503, "unable to acquire Microsoft Graph application token")
                    payload = r.json()
            except HTTPException:
                raise
            except (httpx.HTTPError, ValueError) as exc:
                self._stats["graph_errors"] += 1
                raise HTTPException(503, "unable to reach Microsoft Entra token endpoint") from exc
            tok = str(payload.get("access_token") or "").strip()
            if not tok:
                raise HTTPException(503, "empty Microsoft Graph application token")
            expires_in = max(60, int(payload.get("expires_in") or 3600))
            self._app_token = tok
            self._app_token_expires_at = time.monotonic() + max(30.0, float(expires_in - 60))
            return tok

    async def _resolve_graph_token(self, headers, *, is_websocket: bool = False) -> tuple[str, bool]:
        """Return ``(token, is_app_only)`` from forwarded headers/WS subprotocol or Edge client credentials."""
        forwarded = self._extract_graph_token(headers, is_websocket=is_websocket)
        if forwarded:
            return forwarded, _is_app_only_graph_token(forwarded)
        app_tok = await self._acquire_app_graph_token()
        if app_tok:
            return app_tok, True
        return "", False

    def extract_entra_token(self, headers, query, *, is_websocket: bool = False) -> tuple[str | None, str | None]:
        """Extract Entra JWT from configured headers (or WebSocket Sec-WebSocket-Protocol; NEVER URL query).

        Returns ``(token, accepted_ws_subprotocol)``. Never echoes token subprotocols back to clients.
        """
        for h in self.entra_token_headers:
            val = headers.get(h)
            if not val:
                continue
            val = val.strip()
            if h == "authorization":
                if val.lower().startswith("bearer "):
                    tok = val[7:].strip()
                    if tok:
                        return tok, None
                continue
            if val:
                return val, None
        if is_websocket:
            raw_proto = headers.get("sec-websocket-protocol") or ""
            if raw_proto:
                parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
                chosen_proto = "conclave-v1" if "conclave-v1" in parts else None
                for part in parts:
                    if part.startswith("conclave-bearer."):
                        tok = part[len("conclave-bearer.") :].strip()
                        if tok:
                            return tok, chosen_proto
        return None, None

    async def _load_jwks(self, *, force: bool = False) -> dict[str, Any]:
        now = time.monotonic()
        if not force and self._jwks_keys and (now - self._jwks_fetched_at) < self.entra_jwks_ttl:
            return self._jwks_keys
        async with self._jwks_lock:
            now = time.monotonic()
            if not force and self._jwks_keys and (now - self._jwks_fetched_at) < self.entra_jwks_ttl:
                return self._jwks_keys
            if force and (now - self._jwks_last_forced_refresh) < 15.0 and self._jwks_keys:
                return self._jwks_keys
            if force:
                self._jwks_last_forced_refresh = now
            try:
                async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as c:
                    r = await c.get(self.entra_jwks_url)
                    r.raise_for_status()
                    payload = r.json()
            except (httpx.HTTPError, ValueError) as exc:
                if self._jwks_keys and not force:
                    log.warning("Entra JWKS refresh failed, using cached keys: %s", exc)
                    return self._jwks_keys
                raise HTTPException(503, "Entra ID signing keys unavailable") from exc
            keys_raw = payload.get("keys") if isinstance(payload, dict) else None
            if not isinstance(keys_raw, list):
                raise HTTPException(503, "invalid Entra ID JWKS response")
            parsed: dict[str, Any] = {}
            for jwk in keys_raw:
                if not isinstance(jwk, dict):
                    continue
                kid = jwk.get("kid")
                if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
                    continue
                if jwk.get("kty") != "RSA":
                    continue
                use = jwk.get("use")
                if use and use != "sig":
                    continue
                try:
                    parsed[kid] = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(jwk))
                except (jwt.PyJWTError, ValueError, KeyError, TypeError) as exc:
                    log.debug("skipping unusable Entra JWK %s: %s", kid, exc)
            if not parsed:
                raise HTTPException(503, "no usable RSA signing keys in Entra ID JWKS")
            self._jwks_keys = parsed
            self._jwks_fetched_at = time.monotonic()
            return self._jwks_keys

    def _resolved_graph_mode(self) -> str:
        if self.entra_graph_mode != "auto":
            return self.entra_graph_mode
        low_path = urlparse(self.entra_graph_url).path.lower()
        if "getmembergroups" in low_path:
            return "getMemberGroups"
        if "checkmembergroups" in low_path:
            return "checkMemberGroups"
        return "transitiveMemberOf"

    def _known_target_group_ids(self) -> list[str]:
        return sorted(
            set(self.entra_group_map.keys())
            | set(self.entra_entry_groups)
            | set(self.entra_barrier_groups.keys())
        )

    def _handle_graph_error_response(self, resp: httpx.Response, *, context: str) -> None:
        if resp.status_code == 429:
            self._stats["graph_429s"] += 1
            retry_hdr = (resp.headers.get("retry-after") or "").strip()
            try:
                delay = max(1.0, min(60.0, float(retry_hdr)))
            except ValueError:
                delay = 10.0
            self._graph_retry_after = max(self._graph_retry_after, time.monotonic() + delay)
            raise HTTPException(503, "Entra ID group lookup temporarily rate-limited")
        if resp.status_code == 401:
            raise HTTPException(401, f"{context} token expired or unauthorized; please refresh")
        if resp.status_code == 403:
            raise HTTPException(403, f"{context} rejected by Microsoft Graph")
        self._stats["graph_errors"] += 1
        raise HTTPException(503, f"Microsoft Graph unavailable during {context}")

    async def _fetch_overage_groups(
        self,
        external_oid: str,
        graph_token: str,
        *,
        app_only: bool = False,
    ) -> list[str]:
        """Resolve Microsoft Graph group GUIDs bound strictly to the signed-in user's ``external_oid``.

        Security invariants (C2 & H3):
        - For delegated tokens: authoritatively binds the token to ``external_oid`` via ``/me?$select=id``.
        - For app-only tokens: addresses ``/users/{external_oid}/...`` directly using the signed JWT's ``oid``.
        - Collects ONLY immutable Entra group GUIDs, NEVER user-editable ``displayName`` strings.
        """
        if not app_only and graph_token.count(".") == 2:
            try:
                g_claims = jwt.decode(graph_token, options={"verify_signature": False})
                if isinstance(g_claims, dict):
                    g_tid = g_claims.get("tid")
                    g_oid = g_claims.get("oid")
                    if g_tid is not None and str(g_tid).strip() != self.entra_tenant_id:
                        raise HTTPException(403, "Microsoft Graph token tenant does not match signed-in tenant")
                    if g_oid is not None and str(g_oid).strip().lower() != external_oid.lower():
                        raise HTTPException(403, "Microsoft Graph token subject does not match signed-in user")
            except HTTPException:
                raise
            except jwt.PyJWTError:
                pass

        now = time.monotonic()
        if now < self._graph_retry_after:
            self._stats["graph_429s"] += 1
            raise HTTPException(503, "Entra ID group lookup temporarily rate-limited")

        target_url = _graph_user_url(self.entra_graph_url, external_oid) if app_only else self.entra_graph_url
        base_parsed = urlparse(target_url)
        me_parsed = urlparse(self.entra_graph_me_url)
        if not app_only and (me_parsed.scheme != base_parsed.scheme or me_parsed.netloc != base_parsed.netloc):
            raise HTTPException(403, "Entra ID Graph /me URL origin mismatch")

        tok_hash = hashlib.sha256(graph_token.encode("utf-8")).hexdigest()[:24]
        me_cache_key = (external_oid.lower(), tok_hash)
        auth_hdrs = {"Authorization": f"Bearer {graph_token}", "Accept": "application/json"}
        mode = self._resolved_graph_mode()
        out: list[str] = []

        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as c:
                if not app_only and now >= self._graph_me_verified.get(me_cache_key, 0.0):
                    me_resp = await c.get(self.entra_graph_me_url, headers=auth_hdrs)
                    if me_resp.status_code != 200:
                        self._handle_graph_error_response(me_resp, context="Microsoft Graph /me verification")
                    me_body = me_resp.json()
                    graph_oid = str(me_body.get("id") or "").strip() if isinstance(me_body, dict) else ""
                    if not graph_oid or graph_oid.lower() != external_oid.lower():
                        raise HTTPException(403, "Microsoft Graph token does not belong to the signed-in user")
                    if len(self._graph_me_verified) >= _MAX_CACHE_ENTRIES:
                        self._graph_me_verified.clear()
                    self._graph_me_verified[me_cache_key] = now + 300.0

                self._stats["graph_calls"] += 1

                if mode == "getMemberGroups":
                    r = await c.post(
                        target_url,
                        headers={**auth_hdrs, "Content-Type": "application/json"},
                        json={"securityEnabledOnly": self.entra_graph_security_only},
                    )
                    if r.status_code != 200:
                        self._handle_graph_error_response(r, context="Entra ID getMemberGroups")
                    body = r.json()
                    items = body.get("value") if isinstance(body, dict) else None
                    if not isinstance(items, list):
                        raise HTTPException(503, "invalid Microsoft Graph getMemberGroups payload")
                    for gid in items:
                        if isinstance(gid, str) and gid.strip():
                            out.append(gid.strip())
                        if len(out) > _MAX_OVERAGE_GROUPS:
                            raise HTTPException(403, "Entra ID group membership exceeds group limit")
                elif mode == "checkMemberGroups":
                    targets = self._known_target_group_ids()
                    for idx in range(0, len(targets), _CHECK_MEMBER_BATCH):
                        batch = targets[idx : idx + _CHECK_MEMBER_BATCH]
                        r = await c.post(
                            target_url,
                            headers={**auth_hdrs, "Content-Type": "application/json"},
                            json={"groupIds": batch},
                        )
                        if r.status_code != 200:
                            self._handle_graph_error_response(r, context="Entra ID checkMemberGroups")
                        body = r.json()
                        items = body.get("value") if isinstance(body, dict) else None
                        if not isinstance(items, list):
                            raise HTTPException(503, "invalid Microsoft Graph checkMemberGroups payload")
                        for gid in items:
                            if isinstance(gid, str) and gid.strip():
                                out.append(gid.strip())
                else:
                    pages = 0
                    next_url: str | None = target_url
                    if "$top=" not in next_url.lower():
                        sep = "&" if "?" in next_url else "?"
                        next_url = f"{next_url}{sep}$top=999"
                    while next_url:
                        pages += 1
                        if pages > _MAX_OVERAGE_PAGES:
                            raise HTTPException(403, "Entra ID group membership exceeds pagination limit")
                        cur_parsed = urlparse(next_url)
                        if cur_parsed.scheme != base_parsed.scheme or cur_parsed.netloc != base_parsed.netloc:
                            raise HTTPException(403, "Entra ID Graph pagination redirected outside trusted origin")
                        r = await c.get(next_url, headers=auth_hdrs)
                        if r.status_code != 200:
                            self._handle_graph_error_response(r, context="Entra ID group overage")
                        body = r.json()
                        items = body.get("value") if isinstance(body, dict) else None
                        if not isinstance(items, list):
                            raise HTTPException(503, "invalid Microsoft Graph group overage payload")
                        for item in items:
                            if not isinstance(item, dict):
                                continue
                            otype = item.get("@odata.type")
                            if otype and otype != "#microsoft.graph.group":
                                continue
                            gid = item.get("id")
                            if isinstance(gid, str) and gid.strip():
                                out.append(gid.strip())
                            if len(out) > _MAX_OVERAGE_GROUPS:
                                raise HTTPException(403, "Entra ID group overage exceeds group limit")
                        nxt = body.get("@odata.nextLink")
                        next_url = nxt.strip() if isinstance(nxt, str) and nxt.strip() else None
        except HTTPException:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            self._stats["graph_errors"] += 1
            raise HTTPException(503, "unable to reach Microsoft Graph for Entra ID group lookup") from exc

        return sorted(set(out))

    def _map_and_validate_groups(
        self,
        raw_groups: list[str] | tuple[str, ...],
        *,
        from_graph: bool,
    ) -> tuple[tuple[str, ...], str | None, bool, bool]:
        """Map raw Entra group IDs/names to ACG groups, evaluate entry gate, and derive fail-closed barrier.

        Returns ``(mapped_groups, barrier, sync_barrier, entry_allowed)``.
        """
        mapped: set[str] = set()
        raw_set = {g.strip() for g in raw_groups if g and g.strip()}
        for g in raw_set:
            if g in self.entra_group_map:
                mapped.add(self.entra_group_map[g])
            elif self.entra_acg_prefix:
                if g.startswith(self.entra_acg_prefix):
                    mapped.add(g)
            elif not from_graph or not self.entra_group_map:
                mapped.add(g)

        combined = raw_set | mapped
        entry_allowed = True
        if self.entra_entry_groups:
            entry_allowed = any(g in combined for g in self.entra_entry_groups)

        sync_barrier = bool(self.entra_barrier_groups)
        barrier: str | None = None
        if entry_allowed and sync_barrier:
            matched_barriers = {
                self.entra_barrier_groups[g] for g in combined if g in self.entra_barrier_groups
            }
            if len(matched_barriers) > 1:
                raise HTTPException(403, "conflicting information-barrier group claims")
            if len(matched_barriers) == 0:
                raise HTTPException(403, "missing required information-barrier group claim")
            barrier = next(iter(matched_barriers))

        return tuple(sorted(mapped)), barrier, sync_barrier, entry_allowed

    async def _verify_entra_jwt(self, token: str) -> _VerifiedJwt:
        if not token or len(token) > _MAX_TOKEN_BYTES:
            raise HTTPException(401, "invalid sign-in")
        try:
            head = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        if not isinstance(head, dict):
            raise HTTPException(401, "invalid sign-in")
        alg = head.get("alg")
        if alg not in _ENTRA_ALGS:
            raise HTTPException(401, "unsupported sign-in algorithm")
        kid = head.get("kid")
        if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
            raise HTTPException(401, "invalid sign-in key id")

        keys = await self._load_jwks(force=False)
        key = keys.get(kid)
        if key is None:
            keys = await self._load_jwks(force=True)
            key = keys.get(kid)
        if key is None:
            raise HTTPException(401, "unknown sign-in key id")

        try:
            claims = jwt.decode(
                token,
                key,
                algorithms=list(_ENTRA_ALGS),
                audience=self.entra_audiences,
                issuer=self.entra_issuers,
                leeway=self.entra_clock_skew,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
            )
        except jwt.PyJWTError as exc:
            raise HTTPException(401, "invalid sign-in") from exc

        tid = claims.get("tid")
        if not isinstance(tid, str) or tid.strip() != self.entra_tenant_id:
            raise HTTPException(401, "sign-in tenant not allowed")
        if str(claims.get("idtyp") or "").strip().lower() == "app":
            raise HTTPException(403, "application-only tokens cannot sign in as a human user")

        ext_oid = str(claims.get("oid") or "").strip()
        if not ext_oid or len(ext_oid) > 120:
            raise HTTPException(401, "missing Entra object id (oid) in sign-in")

        raw_who = claims.get(self.claim) or claims.get("preferred_username") or claims.get("upn")
        raw_who_str = str(raw_who or "").strip()
        if not raw_who_str:
            raise HTTPException(403, "human user identity claim missing from sign-in token")
        principal_id, norm_upn = self._principal_of(raw_who_str)

        display_name = str(claims.get("name") or principal_id).strip()[:160] or principal_id
        token_iat = int(claims["iat"])
        token_exp = int(claims["exp"])

        claim_names = claims.get("_claim_names")
        has_overage = (isinstance(claim_names, dict) and "groups" in claim_names) or claims.get("hasgroups") is True
        if self.entra_group_source == "graph":
            use_graph = True
        elif self.entra_group_source == "jwt":
            if has_overage:
                raise HTTPException(403, "Entra ID group overage is disabled when group source is 'jwt'")
            use_graph = False
        else:
            use_graph = has_overage

        inline_groups: tuple[str, ...] | None = None
        if not use_graph:
            if "groups" not in claims:
                raise HTTPException(
                    403,
                    "Entra ID token is missing the required 'groups' claim; configure groupMembershipClaims on the app registration",
                )
            groups_claim = claims.get("groups")
            if isinstance(groups_claim, list) and all(isinstance(g, str) for g in groups_claim):
                inline_groups = tuple(sorted({g.strip() for g in groups_claim if g.strip()}))
            else:
                raise HTTPException(401, "invalid groups claim in sign-in")

        roles_out: list[tuple[str, str]] = []
        if self.entra_sync_roles:
            raw_roles = claims.get("roles")
            if raw_roles is not None and (
                not isinstance(raw_roles, list) or not all(isinstance(r, str) for r in raw_roles)
            ):
                raise HTTPException(401, "invalid roles claim in sign-in")
            seen_roles: set[tuple[str, str]] = set()
            for r in raw_roles or []:
                r_str = r.strip()
                if not r_str:
                    continue
                mapped_r = self.entra_role_map.get(r_str)
                spec = _parse_role_spec(mapped_r) if mapped_r else None
                if spec is None and r_str.startswith("Conclave.DivisionAdmin:"):
                    div_id = r_str.split(":", 1)[1].strip()
                    spec = _parse_role_spec(f"division_admin:{div_id}")
                if spec:
                    pair = (spec["role"], spec["scope_id"])
                    if pair not in seen_roles:
                        seen_roles.add(pair)
                        roles_out.append(pair)
            roles_out.sort()

        digest_src = json.dumps(
            {
                "principal_id": principal_id,
                "display_name": display_name,
                "external_oid": ext_oid,
                "upn": norm_upn,
                "use_graph": use_graph,
                "inline_groups": list(inline_groups) if inline_groups is not None else None,
                "roles": roles_out,
                "sync_roles": self.entra_sync_roles,
                "allow_unknown_groups": self.entra_allow_unknown_groups,
                "entry_groups": list(self.entra_entry_groups),
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        base_digest = hashlib.sha256(digest_src.encode("utf-8")).hexdigest()
        return _VerifiedJwt(
            principal_id=principal_id,
            display_name=display_name,
            external_oid=ext_oid,
            upn=norm_upn,
            token_iat=token_iat,
            token_exp=token_exp,
            has_overage=has_overage,
            use_graph=use_graph,
            inline_groups=inline_groups,
            roles=tuple(roles_out),
            base_claims_digest=base_digest,
        )

    async def verify_entra(self, token: str, headers) -> EntraIdentity:
        """Direct token + group verification helper (resolves groups immediately without L2 cache)."""
        v = await self._verify_entra_jwt(token)
        if v.use_graph:
            graph_tok, is_app = await self._resolve_graph_token(headers)
            if not graph_tok:
                raise HTTPException(
                    403,
                    f"Entra ID group lookup requires a Microsoft Graph access token in {self.entra_graph_token_header}",
                )
            raw_groups = await self._fetch_overage_groups(v.external_oid, graph_tok, app_only=is_app)
        else:
            raw_groups = list(v.inline_groups or ())

        mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
            raw_groups, from_graph=v.use_graph
        )
        if not entry_ok:
            self._stats["entry_denied"] += 1
            raise HTTPException(403, "missing required site access group")

        return EntraIdentity(
            principal_id=v.principal_id,
            display_name=v.display_name,
            external_oid=v.external_oid,
            upn=v.upn,
            acg_groups=mapped_groups,
            barrier=barrier,
            sync_barrier=sync_barrier,
            roles=v.roles,
            sync_roles=self.entra_sync_roles,
            allow_unknown_groups=self.entra_allow_unknown_groups,
            token_iat=v.token_iat,
            token_exp=v.token_exp,
            claims_digest=v.base_claims_digest,
            raw_groups=tuple(sorted(set(raw_groups))),
            group_source="graph" if v.use_graph else "jwt",
        )

    async def _core_sync(
        self,
        core_call,
        v: _VerifiedJwt,
        *,
        raw_groups: list[str] | tuple[str, ...],
        mapped_groups: tuple[str, ...],
        barrier: str | None,
        sync_barrier: bool,
        group_source: str,
        cache_ttl: int,
        lease_token: str = "",
    ) -> str:
        from .clients import Upstream

        payload: dict[str, Any] = {
            "principal_id": v.principal_id,
            "display_name": v.display_name,
            "external_oid": v.external_oid,
            "upn": v.upn,
            "acg_groups": list(mapped_groups),
            "barrier": barrier,
            "sync_barrier": sync_barrier,
            "roles": [{"role": r, "scope_id": s} for r, s in v.roles],
            "sync_roles": self.entra_sync_roles,
            "allow_unknown_groups": self.entra_allow_unknown_groups,
            "token_iat": v.token_iat,
            "raw_groups": sorted({g.strip() for g in raw_groups if g and g.strip()}),
            "group_cache_ttl_seconds": cache_ttl if group_source == "graph" else 0,
            "group_source": group_source,
            "lease_token": lease_token,
        }
        try:
            res = await core_call("POST", "/v1/auth/entra-sync", json=payload)
        except Upstream as exc:
            if exc.status in (400, 401, 403):
                raise HTTPException(exc.status, exc.detail) from exc
            raise HTTPException(503, "identity synchronization unavailable") from exc
        except (httpx.HTTPError, OSError) as exc:
            raise HTTPException(503, "identity synchronization unavailable") from exc
        return str((res or {}).get("principal_id") or v.principal_id)

    async def _core_lookup_l2(self, core_call, external_oid: str) -> dict[str, Any]:
        from .clients import Upstream

        try:
            res = await core_call(
                "POST",
                "/v1/auth/entra-groups/lookup",
                json={
                    "external_oid": external_oid,
                    "soft_ttl_seconds": self.entra_group_refresh_after,
                    "hard_ttl_seconds": self.entra_group_cache_ttl,
                    "lease_seconds": self.entra_graph_lease_seconds,
                },
            )
            return dict(res or {})
        except Upstream as exc:
            if exc.status in (400, 401, 403):
                raise HTTPException(exc.status, exc.detail) from exc
            raise HTTPException(503, "identity cache unavailable") from exc
        except (httpx.HTTPError, OSError) as exc:
            raise HTTPException(503, "identity cache unavailable") from exc

    async def _core_store_l2(
        self,
        core_call,
        *,
        external_oid: str,
        principal_id: str | None = None,
        raw_groups: list[str] | tuple[str, ...] = (),
        ttl_seconds: int = 0,
        source: str = "graph",
        negative: bool = False,
        release_lease: bool = False,
        lease_token: str = "",
        broadcast_evict: bool = False,
    ) -> None:
        from .clients import Upstream

        try:
            await core_call(
                "POST",
                "/v1/auth/entra-groups/store",
                json={
                    "external_oid": external_oid,
                    "principal_id": principal_id,
                    "raw_groups": list(raw_groups),
                    "ttl_seconds": ttl_seconds,
                    "source": source,
                    "negative": negative,
                    "release_lease": release_lease,
                    "lease_token": lease_token,
                    "broadcast_evict": broadcast_evict,
                },
            )
        except (Upstream, httpx.HTTPError, OSError):
            log.debug("failed to store/release Entra L2 cache for %s", external_oid, exc_info=True)

    def _spawn_bg_refresh(
        self,
        core_call,
        v: _VerifiedJwt,
        graph_token: str,
        *,
        app_only: bool,
        existing_pid: str | None,
        lease_token: str,
    ) -> None:
        self._stats["bg_refreshes"] += 1

        async def _run() -> None:
            oid_key = v.external_oid.lower()
            start_global_gen = self._global_evict_gen
            start_oid_gen = self._oid_evict_gen.get(oid_key, 0)
            committed = False
            try:
                raw_groups = await self._fetch_overage_groups(v.external_oid, graph_token, app_only=app_only)
                mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
                    raw_groups, from_graph=True
                )
                now = time.monotonic()
                if not entry_ok:
                    self._stats["entry_denied"] += 1
                    neg_ttl = int(self.entra_negative_cache_ttl)
                    await self._core_store_l2(
                        core_call,
                        external_oid=v.external_oid,
                        principal_id=existing_pid,
                        raw_groups=raw_groups,
                        ttl_seconds=neg_ttl,
                        source="graph",
                        negative=True,
                        lease_token=lease_token,
                        broadcast_evict=True,
                    )
                    committed = True
                    # H-1: Immediately evict L1 AND close active sockets for this user!
                    self.evict_oid(external_oid=v.external_oid, principal_id=existing_pid, close_sockets=True)
                    if neg_ttl > 0:
                        self._put_l1(
                            oid_key,
                            _L1Entry(
                                principal_id=None,
                                raw_groups=tuple(raw_groups),
                                mapped_groups=mapped_groups,
                                barrier=None,
                                roles=v.roles,
                                max_seen_iat=v.token_iat,
                                accepted_iats=frozenset({v.token_iat}),
                                claims_digest=v.base_claims_digest,
                                source="graph",
                                negative=True,
                                negative_detail="missing required site access group",
                                expires_at=now + neg_ttl,
                                l2_expires_at=now + neg_ttl,
                            ),
                        )
                    return

                canonical_pid = await self._core_sync(
                    core_call,
                    v,
                    raw_groups=raw_groups,
                    mapped_groups=mapped_groups,
                    barrier=barrier,
                    sync_barrier=sync_barrier,
                    group_source="graph",
                    cache_ttl=self.entra_group_cache_ttl,
                    lease_token=lease_token,
                )
                committed = True
                l1_ttl = min(self.entra_sync_cache_ttl, float(self.entra_group_cache_ttl))
                if l1_ttl > 0:
                    self._put_l1(
                        oid_key,
                        _L1Entry(
                            principal_id=canonical_pid,
                            raw_groups=tuple(raw_groups),
                            mapped_groups=mapped_groups,
                            barrier=barrier,
                            roles=v.roles,
                            max_seen_iat=v.token_iat,
                            accepted_iats=frozenset({v.token_iat}),
                            claims_digest=v.base_claims_digest,
                            source="graph",
                            negative=False,
                            negative_detail="",
                            expires_at=now + l1_ttl,
                            l2_expires_at=now + float(self.entra_group_cache_ttl),
                        ),
                        expected_global_gen=start_global_gen,
                        expected_oid_gen=start_oid_gen,
                    )
            except HTTPException as exc:
                log.warning(
                    "background Entra group refresh failed for %s (%s): %s",
                    v.external_oid,
                    exc.status_code,
                    exc.detail,
                )
            except Exception:
                log.warning("background Entra group refresh error for %s", v.external_oid, exc_info=True)
            finally:
                if not committed:
                    await self._core_store_l2(
                        core_call,
                        external_oid=v.external_oid,
                        release_lease=True,
                        lease_token=lease_token,
                    )

        task = asyncio.create_task(_run())
        self._bg_tasks.add(task)
        task.add_done_callback(self._bg_tasks.discard)

    def _l1_matches(self, cached: _L1Entry | None, v: _VerifiedJwt, now: float) -> bool:
        if cached is None or now >= cached.expires_at or now >= cached.l2_expires_at:
            return False
        if cached.claims_digest != v.base_claims_digest:
            return False
        # H-5: Accept both monotonically newer tokens AND previously core-accepted multi-device tokens!
        return v.token_iat >= cached.max_seen_iat or v.token_iat in cached.accepted_iats

    def _merged_iats(self, prior: _L1Entry | None, token_iat: int, l2_last_iat: int = 0) -> tuple[int, frozenset[int]]:
        iats = set(prior.accepted_iats) if prior else set()
        iats.add(token_iat)
        if len(iats) > _MAX_ACCEPTED_IATS:
            iats = set(sorted(iats)[-_MAX_ACCEPTED_IATS:])
        max_iat = max(token_iat, l2_last_iat, prior.max_seen_iat if prior else 0)
        return max_iat, frozenset(iats)

    async def _resolve_entra_cached(
        self,
        v: _VerifiedJwt,
        headers,
        core_call,
        *,
        is_websocket: bool = False,
    ) -> str:
        """2-tier (L1 RAM + L2 core/Postgres) group-checked Entra auth with strict fail-closed cutoff."""
        oid_key = v.external_oid.lower()
        now = time.monotonic()

        # 1. Fast L1 hit (zero lock, zero Core calls, zero Entra calls).
        cached = self._l1_cache.get(oid_key)
        if self._l1_matches(cached, v, now):
            assert cached is not None
            if cached.negative:
                self._stats["l1_negative_hits"] += 1
                raise HTTPException(403, cached.negative_detail)
            _, _, _, entry_ok = self._map_and_validate_groups(cached.raw_groups, from_graph=(cached.source == "graph"))
            if not entry_ok:
                self._stats["entry_denied"] += 1
                raise HTTPException(403, "missing required site access group")
            self._stats["l1_hits"] += 1
            return str(cached.principal_id)

        # 2. Single-flight per oid inside this replica.
        async with self._lock_for(oid_key):
            now = time.monotonic()
            cached = self._l1_cache.get(oid_key)
            if self._l1_matches(cached, v, now):
                assert cached is not None
                if cached.negative:
                    self._stats["l1_negative_hits"] += 1
                    raise HTTPException(403, cached.negative_detail)
                self._stats["l1_hits"] += 1
                return str(cached.principal_id)

            # M-1: Short per-oid failure cache prevents Graph quota burn and serial retry storms.
            if v.use_graph:
                self._check_failure_cache(oid_key)

            start_global_gen = self._global_evict_gen
            start_oid_gen = self._oid_evict_gen.get(oid_key, 0)

            if not v.use_graph:
                # H-2: Enforce 20-minute cutoff on inline JWT group age too, and NEVER write JWT groups into L2!
                if self.entra_group_cache_ttl > 0:
                    token_age = time.time() - float(v.token_iat)
                    if token_age > float(self.entra_group_cache_ttl) + float(self.entra_clock_skew):
                        raise HTTPException(
                            401,
                            "sign-in token groups exceed maximum cache age; please re-authenticate",
                        )
                    rem_jwt_age = max(0.0, float(self.entra_group_cache_ttl) - max(0.0, token_age))
                else:
                    rem_jwt_age = self.entra_sync_cache_ttl

                raw_groups = list(v.inline_groups or ())
                mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
                    raw_groups, from_graph=False
                )
                if not entry_ok:
                    self._stats["entry_denied"] += 1
                    if self.entra_negative_cache_ttl > 0:
                        self._put_l1(
                            oid_key,
                            _L1Entry(
                                principal_id=None,
                                raw_groups=tuple(raw_groups),
                                mapped_groups=mapped_groups,
                                barrier=None,
                                roles=v.roles,
                                max_seen_iat=v.token_iat,
                                accepted_iats=frozenset({v.token_iat}),
                                claims_digest=v.base_claims_digest,
                                source="jwt",
                                negative=True,
                                negative_detail="missing required site access group",
                                expires_at=now + self.entra_negative_cache_ttl,
                                l2_expires_at=now + self.entra_negative_cache_ttl,
                            ),
                            expected_global_gen=start_global_gen,
                            expected_oid_gen=start_oid_gen,
                        )
                    raise HTTPException(403, "missing required site access group")

                canonical_pid = await self._core_sync(
                    core_call,
                    v,
                    raw_groups=raw_groups,
                    mapped_groups=mapped_groups,
                    barrier=barrier,
                    sync_barrier=sync_barrier,
                    group_source="jwt",
                    cache_ttl=0,  # H-2: Never populate L2 from JWT-age groups!
                )
                l1_ttl = min(self.entra_sync_cache_ttl, rem_jwt_age) if self.entra_group_cache_ttl > 0 else self.entra_sync_cache_ttl
                if l1_ttl > 0:
                    max_iat, acc_iats = self._merged_iats(cached, v.token_iat)
                    self._put_l1(
                        oid_key,
                        _L1Entry(
                            principal_id=canonical_pid,
                            raw_groups=tuple(raw_groups),
                            mapped_groups=mapped_groups,
                            barrier=barrier,
                            roles=v.roles,
                            max_seen_iat=max_iat,
                            accepted_iats=acc_iats,
                            claims_digest=v.base_claims_digest,
                            source="jwt",
                            negative=False,
                            negative_detail="",
                            expires_at=now + l1_ttl,
                            l2_expires_at=now + rem_jwt_age,
                        ),
                        expected_global_gen=start_global_gen,
                        expected_oid_gen=start_oid_gen,
                    )
                return canonical_pid

            # Graph-backed groups (overage or CONCLAVE_ENTRA_GROUP_SOURCE=graph): consult L2 shared cache first.
            lease_token = ""
            lease_committed = False
            if self.entra_group_cache_ttl > 0:
                l2 = await self._core_lookup_l2(core_call, v.external_oid)
                status = str(l2.get("status") or "miss")

                # If another replica holds the active sync lease, coalesce on L2 up to ~3s before falling back.
                if status in ("miss", "expired") and not l2.get("should_refresh") and l2.get("lease_active"):
                    for _ in range(_FOLLOWER_POLL_STEPS):
                        await asyncio.sleep(_FOLLOWER_POLL_INTERVAL)
                        l2 = await self._core_lookup_l2(core_call, v.external_oid)
                        status = str(l2.get("status") or "miss")
                        if status in ("fresh", "stale_ok", "negative") or l2.get("should_refresh"):
                            break

                now = time.monotonic()
                if status == "negative":
                    ttl_rem = max(0.0, float(l2.get("ttl_remaining") or 0.0))
                    self._stats["entry_denied"] += 1
                    l1_neg = min(self.entra_negative_cache_ttl, ttl_rem)
                    if l1_neg > 0:
                        self._put_l1(
                            oid_key,
                            _L1Entry(
                                principal_id=None,
                                raw_groups=tuple(l2.get("raw_groups") or ()),
                                mapped_groups=(),
                                barrier=None,
                                roles=v.roles,
                                max_seen_iat=v.token_iat,
                                accepted_iats=frozenset({v.token_iat}),
                                claims_digest=v.base_claims_digest,
                                source="graph",
                                negative=True,
                                negative_detail="missing required site access group",
                                expires_at=now + l1_neg,
                                l2_expires_at=now + ttl_rem,
                            ),
                            expected_global_gen=start_global_gen,
                            expected_oid_gen=start_oid_gen,
                        )
                    raise HTTPException(403, "missing required site access group")

                if status in ("fresh", "stale_ok"):
                    ttl_rem = max(0.0, float(l2.get("ttl_remaining") or 0.0))
                    bg_lease_token = str(l2.get("lease_token") or "") if (status == "stale_ok" and l2.get("should_refresh")) else ""
                    bg_spawned = False
                    try:
                        raw_groups = list(l2.get("raw_groups") or [])
                        mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
                            raw_groups, from_graph=True
                        )
                        if not entry_ok:
                            self._stats["entry_denied"] += 1
                            raise HTTPException(403, "missing required site access group")

                        l2_pid = l2.get("principal_id")
                        l2_last_iat = int(l2.get("last_entra_iat") or 0)
                        need_core_sync = (
                            not l2_pid
                            or (v.token_iat > 0 and l2_last_iat > 0 and v.token_iat < l2_last_iat)
                            or (self.entra_sync_roles and v.token_iat != l2_last_iat)
                        )
                        if need_core_sync:
                            canonical_pid = await self._core_sync(
                                core_call,
                                v,
                                raw_groups=raw_groups,
                                mapped_groups=mapped_groups,
                                barrier=barrier,
                                sync_barrier=sync_barrier,
                                group_source="graph",
                                cache_ttl=0,  # preserve original fetched_at / 20m hard cutoff!
                            )
                        else:
                            canonical_pid = str(l2_pid)

                        if status == "fresh":
                            self._stats["l2_fresh_hits"] += 1
                        else:
                            self._stats["l2_stale_hits"] += 1
                            if bg_lease_token:
                                bg_tok, bg_app_only = await self._resolve_graph_token(headers, is_websocket=is_websocket)
                                if bg_tok:
                                    self._spawn_bg_refresh(
                                        core_call,
                                        v,
                                        bg_tok,
                                        app_only=bg_app_only,
                                        existing_pid=canonical_pid,
                                        lease_token=bg_lease_token,
                                    )
                                    bg_spawned = True

                        l1_ttl = min(self.entra_sync_cache_ttl, ttl_rem)
                        if l1_ttl > 0:
                            # H-5: Record core-accepted v.token_iat in accepted_iats so multi-device older tokens hit L1!
                            max_iat, acc_iats = self._merged_iats(cached, v.token_iat, l2_last_iat)
                            self._put_l1(
                                oid_key,
                                _L1Entry(
                                    principal_id=canonical_pid,
                                    raw_groups=tuple(raw_groups),
                                    mapped_groups=mapped_groups,
                                    barrier=barrier,
                                    roles=v.roles,
                                    max_seen_iat=max_iat,
                                    accepted_iats=acc_iats,
                                    claims_digest=v.base_claims_digest,
                                    source="graph",
                                    negative=False,
                                    negative_detail="",
                                    expires_at=now + l1_ttl,
                                    l2_expires_at=now + ttl_rem,
                                ),
                                expected_global_gen=start_global_gen,
                                expected_oid_gen=start_oid_gen,
                            )
                        return canonical_pid
                    finally:
                        if bg_lease_token and not bg_spawned:
                            await self._core_store_l2(
                                core_call,
                                external_oid=v.external_oid,
                                release_lease=True,
                                lease_token=bg_lease_token,
                            )

                lease_token = str(l2.get("lease_token") or "") if l2.get("should_refresh") else ""

            # Synchronous Graph fetch (cold miss, expired past 20m hard cutoff, or caching disabled).
            # Wrap EVERY step after lease claim in try/finally so barrier/Graph/sync errors NEVER leak leases (H-4, M-1).
            self._stats["sync_refreshes"] += 1
            try:
                graph_tok, is_app = await self._resolve_graph_token(headers, is_websocket=is_websocket)
                if not graph_tok:
                    # H-3: On WS without a Graph token, return 401 (retryable reauth) instead of 403 (permanent revoke).
                    status_code = 401 if is_websocket else 403
                    detail = f"Entra ID group lookup requires a Microsoft Graph access token in {self.entra_graph_token_header}"
                    raise HTTPException(status_code, detail)

                raw_groups = await self._fetch_overage_groups(v.external_oid, graph_tok, app_only=is_app)
                mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
                    raw_groups, from_graph=True
                )
                now = time.monotonic()
                if not entry_ok:
                    self._stats["entry_denied"] += 1
                    neg_ttl = int(self.entra_negative_cache_ttl)
                    if self.entra_group_cache_ttl > 0 and neg_ttl > 0:
                        await self._core_store_l2(
                            core_call,
                            external_oid=v.external_oid,
                            principal_id=None,
                            raw_groups=raw_groups,
                            ttl_seconds=neg_ttl,
                            source="graph",
                            negative=True,
                            lease_token=lease_token,
                            broadcast_evict=True,
                        )
                        lease_committed = True
                        self._put_l1(
                            oid_key,
                            _L1Entry(
                                principal_id=None,
                                raw_groups=tuple(raw_groups),
                                mapped_groups=mapped_groups,
                                barrier=None,
                                roles=v.roles,
                                max_seen_iat=v.token_iat,
                                accepted_iats=frozenset({v.token_iat}),
                                claims_digest=v.base_claims_digest,
                                source="graph",
                                negative=True,
                                negative_detail="missing required site access group",
                                expires_at=now + neg_ttl,
                                l2_expires_at=now + neg_ttl,
                            ),
                            expected_global_gen=start_global_gen,
                            expected_oid_gen=start_oid_gen,
                        )
                    raise HTTPException(403, "missing required site access group")

                canonical_pid = await self._core_sync(
                    core_call,
                    v,
                    raw_groups=raw_groups,
                    mapped_groups=mapped_groups,
                    barrier=barrier,
                    sync_barrier=sync_barrier,
                    group_source="graph",
                    cache_ttl=self.entra_group_cache_ttl,
                    lease_token=lease_token,
                )
                lease_committed = True
                if self.entra_group_cache_ttl > 0:
                    l1_ttl = min(self.entra_sync_cache_ttl, float(self.entra_group_cache_ttl))
                    if l1_ttl > 0:
                        max_iat, acc_iats = self._merged_iats(cached, v.token_iat)
                        self._put_l1(
                            oid_key,
                            _L1Entry(
                                principal_id=canonical_pid,
                                raw_groups=tuple(raw_groups),
                                mapped_groups=mapped_groups,
                                barrier=barrier,
                                roles=v.roles,
                                max_seen_iat=max_iat,
                                accepted_iats=acc_iats,
                                claims_digest=v.base_claims_digest,
                                source="graph",
                                negative=False,
                                negative_detail="",
                                expires_at=now + l1_ttl,
                                l2_expires_at=now + float(self.entra_group_cache_ttl),
                            ),
                            expected_global_gen=start_global_gen,
                            expected_oid_gen=start_oid_gen,
                        )
                return canonical_pid
            except HTTPException as exc:
                # M-1: Cache deterministic barrier/token failures & brief 503s per oid to protect Graph quota.
                if exc.status_code in (403, 503) and str(exc.detail) != "missing required site access group":
                    self._put_failure(oid_key, exc.status_code, str(exc.detail))
                raise
            finally:
                if lease_token and not lease_committed:
                    await self._core_store_l2(
                        core_call,
                        external_oid=v.external_oid,
                        release_lease=True,
                        lease_token=lease_token,
                    )

    async def recheck_ws(self, session: WsAuthSession, core_call) -> None:
        """Periodically re-verify an open WebSocket's JWT expiry and Entra group cache (H-1)."""
        self._stats["ws_rechecks"] += 1
        if session.token_exp is not None and time.time() >= session.token_exp + self.entra_clock_skew:
            raise HTTPException(401, "sign-in expired")
        if self.mode == "entra" and session.verified is not None:
            await self._resolve_entra_cached(
                session.verified,
                session.headers or {},
                core_call,
                is_websocket=True,
            )

    async def sync_entra_identity(self, ident: EntraIdentity, core_call) -> str:
        """Direct sync helper kept for backwards compatibility."""
        v = _VerifiedJwt(
            principal_id=ident.principal_id,
            display_name=ident.display_name,
            external_oid=ident.external_oid,
            upn=ident.upn,
            token_iat=ident.token_iat,
            token_exp=ident.token_exp,
            has_overage=(ident.group_source == "graph"),
            use_graph=(ident.group_source == "graph"),
            inline_groups=ident.raw_groups if ident.group_source != "graph" else None,
            roles=ident.roles,
            base_claims_digest=ident.claims_digest,
        )
        return await self._core_sync(
            core_call,
            v,
            raw_groups=ident.raw_groups or ident.acg_groups,
            mapped_groups=ident.acg_groups,
            barrier=ident.barrier,
            sync_barrier=ident.sync_barrier,
            group_source=ident.group_source,
            cache_ttl=self.entra_group_cache_ttl if ident.group_source == "graph" else 0,
        )

    def _principal_of(self, username: str) -> tuple[str, str]:
        """``(principal id, username)`` for a signed-in ``name@domain``, only for the firm's own domains."""
        local, at, domain = username.partition("@")
        local, domain = local.strip().lower(), domain.strip().lower()
        if not at or domain not in self.email_domains:
            raise HTTPException(401, "principal domain not allowed")
        principal_id = local if len(self.email_domains) == 1 else f"{local}@{domain}"
        if not local or len(principal_id) > 120 or any(c.isspace() or ord(c) < 32 for c in principal_id):
            raise HTTPException(401, "invalid principal in sign-in")
        if principal_id.startswith("svc:"):
            raise HTTPException(403, "service principals cannot sign in here")
        return principal_id, f"{local}@{domain}"

    async def authenticate_session(
        self, headers, query, core_call, *, is_websocket: bool = False
    ) -> WsAuthSession:
        """Authenticate an HTTP or WebSocket caller and return a reusable ``WsAuthSession``."""
        if self.mode == "dev":
            who = headers.get("x-conclave-user") or query.get("as")
            if not who:
                raise HTTPException(401, "sign in")
            return WsAuthSession(principal_id=who, subprotocol=None, token_exp=None)
        if self.mode == "alb":
            alb_token = headers.get("x-amzn-oidc-data")
            if not alb_token:
                raise HTTPException(401, "sign in")
            pid = await self._verify_alb(alb_token)
            return WsAuthSession(principal_id=pid, subprotocol=None, token_exp=None)
        token, subproto = self.extract_entra_token(headers, query, is_websocket=is_websocket)
        if not token:
            raise HTTPException(401, "sign in")
        verified = await self._verify_entra_jwt(token)
        pid = await self._resolve_entra_cached(verified, headers, core_call, is_websocket=is_websocket)
        # Preserve only the Graph token header / WS subprotocol needed for later rechecks (never keep full headers).
        kept_headers: dict[str, str] = {}
        gtok = self._extract_graph_token(headers, is_websocket=is_websocket)
        if gtok:
            kept_headers[self.entra_graph_token_header] = gtok
        return WsAuthSession(
            principal_id=pid,
            subprotocol=subproto,
            token_exp=verified.token_exp,
            external_oid=verified.external_oid,
            verified=verified,
            headers=kept_headers,
        )

    async def authenticate(
        self, headers, query, core_call, *, is_websocket: bool = False
    ) -> tuple[str, str | None, int | None]:
        """Authenticate an HTTP or WebSocket caller. Returns ``(principal_id, accepted_ws_subprotocol, token_exp)``."""
        sess = await self.authenticate_session(headers, query, core_call, is_websocket=is_websocket)
        return sess.principal_id, sess.subprotocol, sess.token_exp

    async def _verify_alb(self, token: str) -> str:
        parts = token.split(".")
        if len(parts) != 3:
            raise HTTPException(401, "invalid sign-in")
        try:
            head = json.loads(base64.urlsafe_b64decode(parts[0] + "==="))
        except Exception as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        if not isinstance(head, dict):
            raise HTTPException(401, "invalid sign-in")
        if self.alb_arn and head.get("signer") != self.alb_arn:
            raise HTTPException(401, "not from our load balancer")
        kid = head.get("kid")
        if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
            raise HTTPException(401, "invalid sign-in key id")
        try:
            key = await _alb_key(self.region, kid)
            claims = jwt.decode(token, key, algorithms=["ES256"], options={"verify_aud": False})
        except (jwt.PyJWTError, httpx.HTTPError) as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        who = claims.get(self.claim)
        if not who:
            raise HTTPException(401, "no principal in sign-in")
        return self._principal_of(str(who).strip())[0]


_alb_keys: dict[tuple[str, str], str] = {}
_alb_misses: dict[tuple[str, str], float] = {}


async def _alb_key(region: str, kid: str) -> str:
    """The load balancer's public key. A key that can't be had is not asked for again for a moment."""
    at = (region, kid)
    if at in _alb_keys:
        return _alb_keys[at]
    if time.monotonic() < _alb_misses.get(at, 0.0):
        raise HTTPException(401, "unknown sign-in key id")
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as c:
            resp = await c.get(f"https://public-keys.auth.elb.{region}.amazonaws.com/{kid}")
            resp.raise_for_status()
    except httpx.HTTPError as exc:
        if len(_alb_misses) >= 256:
            _alb_misses.clear()
        _alb_misses[at] = time.monotonic() + (60 if isinstance(exc, httpx.HTTPStatusError) else 5)
        raise
    if len(_alb_keys) >= 32:
        _alb_keys.clear()
    _alb_keys[at] = resp.text
    return resp.text


_auth: Auth | None = None
_core_call_fn: Any = None


def bind_core_call(fn) -> None:
    global _core_call_fn
    _core_call_fn = fn


def reset_auth() -> None:
    global _auth
    if _auth is not None:
        _auth.close()
    _auth = None


def auth() -> Auth:
    global _auth
    if _auth is None:
        _auth = Auth()
    return _auth


def _get_core_call():
    if _core_call_fn is not None:
        return _core_call_fn
    from .clients import Services

    return Services().core


async def current_user(request: Request) -> str:
    """Authenticate an HTTP request once and memoize BOTH success and failure on ``request.state`` (M-5)."""
    state = getattr(request, "state", None)
    if state is not None and getattr(state, "_conclave_auth_done", False):
        err = getattr(state, "_conclave_auth_error", None)
        if err is not None:
            raise err
        return str(state._conclave_auth_user)
    try:
        pid, _, _ = await auth().authenticate(
            request.headers, request.query_params, _get_core_call(), is_websocket=False
        )
    except HTTPException as exc:
        if state is not None:
            state._conclave_auth_done = True
            state._conclave_auth_error = exc
        raise
    if state is not None:
        state._conclave_auth_done = True
        state._conclave_auth_error = None
        state._conclave_auth_user = pid
    return pid


async def ws_user_session(ws: WebSocket) -> WsAuthSession:
    return await auth().authenticate_session(
        ws.headers, ws.query_params, _get_core_call(), is_websocket=True
    )


async def ws_user(ws: WebSocket) -> tuple[str, str | None, int | None]:
    sess = await ws_user_session(ws)
    return sess.principal_id, sess.subprotocol, sess.token_exp
