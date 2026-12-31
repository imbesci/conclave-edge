from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any
from urllib.parse import urlparse

import httpx
import jwt
from fastapi import HTTPException

from edge_api.auth.alb import _alb_key
from edge_api.auth.core_sync import CoreSync
from edge_api.auth.graph_groups import GraphGroups
from edge_api.auth.identity import EntraIdentity, WsAuthSession, _L1Entry, _VerifiedJwt
from edge_api.auth.identity_cache import IdentityCache
from edge_api.auth.identity_resolution import IdentityResolution
from edge_api.auth.live_sessions import LiveSessions
from edge_api.auth.settings import (
    _DEFAULT_ROLE_MAP,
    _KID_RE,
    _MAX_GROUP_CACHE_TTL,
    _REGION_RE,
    _TENANT_RE,
    _UUID_RE,
    _derive_graph_me_url,
    _env_csv,
    _env_str,
    _parse_json_str_map,
    _parse_role_spec,
    _validate_url,
)
from edge_api.auth.tokens import TokenChecks

log = logging.getLogger("conclave.edge.auth")


class Auth(LiveSessions, IdentityCache, GraphGroups, TokenChecks, CoreSync, IdentityResolution):
    def _load_entra_settings(self) -> None:
        self.entra_entry_groups: tuple[str, ...] = tuple(
            dict.fromkeys(_env_csv("CONCLAVE_ENTRA_ENTRY_GROUPS"))
        )
        if self.entra_entry_groups and self.mode != "entra":
            raise RuntimeError("CONCLAVE_ENTRA_ENTRY_GROUPS requires CONCLAVE_EDGE_AUTH=entra")

        raw_group_source = _env_str("CONCLAVE_ENTRA_GROUP_SOURCE").lower()
        self.entra_group_source = raw_group_source or ("graph" if self.entra_entry_groups else "auto")
        if self.entra_group_source not in ("auto", "graph", "jwt"):
            raise RuntimeError(f"unsupported CONCLAVE_ENTRA_GROUP_SOURCE: {self.entra_group_source!r}")

        self.entra_group_map = _parse_json_str_map("CONCLAVE_ENTRA_GROUP_MAP")
        self.entra_acg_prefix = _env_str("CONCLAVE_ENTRA_ACG_PREFIX")
        self.entra_barrier_groups = _parse_json_str_map(
            "CONCLAVE_ENTRA_BARRIER_GROUPS", allowed_values={"public", "private"}
        )
        raw_role_map = _parse_json_str_map("CONCLAVE_ENTRA_ROLE_MAP")
        for k, v in raw_role_map.items():
            if _parse_role_spec(v) is None:
                raise RuntimeError(
                    f"CONCLAVE_ENTRA_ROLE_MAP entry {k!r} -> {v!r} is not a valid Conclave role"
                )
        self.entra_role_map = {**_DEFAULT_ROLE_MAP, **raw_role_map}
        sync_roles_env = _env_str("CONCLAVE_ENTRA_SYNC_ROLES")
        self.entra_sync_roles = (sync_roles_env == "1") if sync_roles_env != "" else bool(raw_role_map)
        self.entra_allow_unknown_groups = os.environ.get("CONCLAVE_ENTRA_ALLOW_UNKNOWN_GROUPS") == "1"

        raw_sync_ttl = _env_str("CONCLAVE_ENTRA_SYNC_CACHE_TTL")
        self.entra_sync_cache_ttl = max(0.0, min(300.0, float(raw_sync_ttl or "60")))
        raw_group_ttl = _env_str("CONCLAVE_ENTRA_GROUP_CACHE_TTL")
        if raw_group_ttl != "":
            self.entra_group_cache_ttl = max(0, min(_MAX_GROUP_CACHE_TTL, int(float(raw_group_ttl))))
        else:
            self.entra_group_cache_ttl = 0 if raw_sync_ttl == "0" else _MAX_GROUP_CACHE_TTL
        raw_refresh_after = _env_str("CONCLAVE_ENTRA_GROUP_REFRESH_AFTER")
        self.entra_group_refresh_after = (
            max(0, min(self.entra_group_cache_ttl, int(float(raw_refresh_after))))
            if raw_refresh_after != ""
            else min(900, self.entra_group_cache_ttl)
        )
        raw_neg_ttl = _env_str("CONCLAVE_ENTRA_NEGATIVE_CACHE_TTL")
        default_neg = 0.0 if self.entra_group_cache_ttl == 0 else 30.0
        self.entra_negative_cache_ttl = max(
            0.0, min(300.0, float(raw_neg_ttl) if raw_neg_ttl != "" else default_neg)
        )
        self.entra_graph_lease_seconds = max(
            5, min(120, int(_env_str("CONCLAVE_ENTRA_GRAPH_LEASE_SECONDS", "30")))
        )
        self.entra_jwks_ttl = max(60.0, min(3600.0, float(_env_str("CONCLAVE_ENTRA_JWKS_TTL", "900"))))
        self.entra_clock_skew = max(0, min(120, int(_env_str("CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS", "30"))))

        self._jwks_lock = asyncio.Lock()
        self._jwks_keys: dict[str, Any] = {}
        self._jwks_fingerprint: tuple[tuple[str, str], ...] | None = None
        self._jwks_fetched_at = 0.0
        self._jwks_last_forced_refresh = 0.0
        self._app_token_lock = asyncio.Lock()
        self._app_token = ""
        self._app_token_expires_at = 0.0
        self._l1_cache: dict[str, _L1Entry] = {}
        self._jwt_cache: OrderedDict[str, tuple[float, _VerifiedJwt]] = OrderedDict()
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
            "jwt_cache_hits": 0,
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

    def __init__(self) -> None:
        self.mode = _env_str("CONCLAVE_EDGE_AUTH", "dev").lower()
        if self.mode not in ("dev", "alb", "entra"):
            raise RuntimeError(f"unsupported CONCLAVE_EDGE_AUTH mode: {self.mode!r}")
        self.region = os.environ.get("AWS_REGION", "us-east-1")
        self.alb_arn = _env_str("CONCLAVE_ALB_ARN")
        self.allow_any_alb = os.environ.get("CONCLAVE_ALB_ARN_ALLOW_ANY") == "1"
        self.claim = _env_str("CONCLAVE_PRINCIPAL_CLAIM", "preferred_username") or "preferred_username"
        self.email_domains = _env_csv("CONCLAVE_EMAIL_DOMAIN", lower=True)
        self.email_domain = self.email_domains[0] if self.email_domains else ""

        self.entra_tenant_id = _env_str("CONCLAVE_ENTRA_TENANT_ID")
        self.entra_audiences = _env_csv("CONCLAVE_ENTRA_AUDIENCE") or _env_csv("CONCLAVE_ENTRA_CLIENT_ID")
        allow_http = os.environ.get("CONCLAVE_ENTRA_ALLOW_INSECURE_HTTP") == "1"
        self.entra_jwks_url = _env_str("CONCLAVE_ENTRA_JWKS_URL")
        self.entra_issuers = _env_csv("CONCLAVE_ENTRA_ISSUERS")
        self.entra_token_headers = _env_csv(
            "CONCLAVE_ENTRA_TOKEN_HEADERS",
            "authorization,x-ms-token-aad-id-token,x-forwarded-access-token",
            lower=True,
        )
        self.entra_graph_token_header = _env_str(
            "CONCLAVE_ENTRA_GRAPH_TOKEN_HEADER", "x-ms-token-aad-access-token"
        ).lower()
        self.entra_graph_url = _env_str(
            "CONCLAVE_ENTRA_GRAPH_URL", "https://graph.microsoft.com/v1.0/me/getMemberGroups"
        )
        self.entra_graph_me_url = _env_str("CONCLAVE_ENTRA_GRAPH_ME_URL") or _derive_graph_me_url(
            self.entra_graph_url
        )
        self.entra_graph_mode = _env_str("CONCLAVE_ENTRA_GRAPH_MODE", "auto") or "auto"
        if self.entra_graph_mode not in (
            "auto",
            "getMemberGroups",
            "checkMemberGroups",
            "transitiveMemberOf",
        ):
            raise RuntimeError(f"unsupported CONCLAVE_ENTRA_GRAPH_MODE: {self.entra_graph_mode!r}")
        self.entra_graph_security_only = _env_str("CONCLAVE_ENTRA_GRAPH_SECURITY_ONLY", "0") == "1"
        self.entra_graph_client_id = _env_str("CONCLAVE_ENTRA_GRAPH_CLIENT_ID")
        self.entra_graph_client_secret = _env_str("CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET")
        self.entra_graph_token_url = _env_str("CONCLAVE_ENTRA_GRAPH_TOKEN_URL")

        self._load_entra_settings()

        self._validate_startup(allow_http=allow_http)

    def _validate_startup(self, *, allow_http: bool) -> None:
        if self.mode == "dev" and os.environ.get("CONCLAVE_EDGE_DEV_AUTH_OK") != "1":
            raise RuntimeError(
                "dev sign-in is for local use only; set CONCLAVE_EDGE_DEV_AUTH_OK=1 to allow it"
            )
        if self.mode == "alb":
            if not _REGION_RE.fullmatch(self.region):
                raise RuntimeError(f"invalid AWS_REGION: {self.region!r}")
            if not self.alb_arn and not self.allow_any_alb:
                raise RuntimeError(
                    "CONCLAVE_ALB_ARN must be set in alb auth mode (or temporarily set oidc.allowAnyAlbBootstrap=true during first deploy)"
                )
            if not self.email_domains:
                raise RuntimeError(
                    "CONCLAVE_EMAIL_DOMAIN must be set in alb auth mode (e.g. 'firm.example.com')"
                )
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
                raise RuntimeError(
                    "CONCLAVE_ENTRA_TENANT_ID must be set to a valid Entra tenant ID in entra auth mode"
                )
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
            if bool(self.entra_graph_client_id) != bool(self.entra_graph_client_secret):
                raise RuntimeError(
                    "CONCLAVE_ENTRA_GRAPH_CLIENT_ID and CONCLAVE_ENTRA_GRAPH_CLIENT_SECRET must both be set"
                )
            if not self.entra_graph_token_url and self.entra_graph_client_id:
                self.entra_graph_token_url = (
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/oauth2/v2.0/token"
                )
            for url, env_name in (
                (self.entra_jwks_url, "CONCLAVE_ENTRA_JWKS_URL"),
                (self.entra_graph_url, "CONCLAVE_ENTRA_GRAPH_URL"),
                (self.entra_graph_me_url, "CONCLAVE_ENTRA_GRAPH_ME_URL"),
                (self.entra_graph_token_url, "CONCLAVE_ENTRA_GRAPH_TOKEN_URL"),
            ):
                if url:
                    _validate_url(url, env_name, allow_insecure=allow_http)
            if (
                self.entra_graph_mode != "auto"
                and self.entra_graph_mode.lower() not in urlparse(self.entra_graph_url).path.lower()
            ):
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

    async def recheck_ws(self, session: WsAuthSession, core_call) -> None:
        """Periodically re-verify an open WebSocket's JWT expiry and Entra group cache (H-1)."""
        self._stats["ws_rechecks"] += 1
        if session.token_exp is not None and time.time() >= session.token_exp + self.entra_clock_skew:
            raise HTTPException(401, "sign-in expired")
        if self.mode == "entra" and session.verified is not None:
            await self._resolve_entra_cached(
                session.verified, session.headers or {}, core_call, is_websocket=True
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
            return WsAuthSession(
                principal_id=await self._verify_alb(alb_token), subprotocol=None, token_exp=None
            )
        token, subproto = self.extract_entra_token(headers, query, is_websocket=is_websocket)
        if not token:
            raise HTTPException(401, "sign in")
        verified = await self._verify_entra_jwt(token)
        pid = await self._resolve_entra_cached(verified, headers, core_call, is_websocket=is_websocket)
        kept_headers: dict[str, str] = {}
        if gtok := self._extract_graph_token(headers, is_websocket=is_websocket):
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
