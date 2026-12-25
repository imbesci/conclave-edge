"""Who is calling.

Supports three edge authentication modes via ``CONCLAVE_EDGE_AUTH``:
- ``entra``: Microsoft Entra ID (OIDC / Bearer JWT or reverse-proxy forwarded token) with RS256/384/512
  JWKS verification, direct ACG group names and/or Entra GUID-to-ACG mapping, Microsoft Graph
  ``/me`` + ``/me/transitiveMemberOf`` overage fallback (>200 groups, bound to the caller's ``oid``),
  fail-closed barrier group enforcement, and atomic synchronization into ``conclave-core``.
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
from urllib.parse import urlparse

import httpx
import jwt
from fastapi import HTTPException, Request, WebSocket

log = logging.getLogger("conclave.edge.auth")
_KID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_REGION_RE = re.compile(r"^[a-z]{2}-[a-z]+-\d+$")
_TENANT_RE = re.compile(r"^[A-Za-z0-9.-]{3,80}$")
_DIV_SCOPE_RE = re.compile(r"^[a-z0-9][a-z0-9_]{1,48}$")
_ENTRA_ALGS = ("RS256", "RS384", "RS512")
_MAX_TOKEN_BYTES = 32_768
_MAX_OVERAGE_PAGES = 10
_MAX_OVERAGE_GROUPS = 2_000
_MAX_CACHE_ENTRIES = 2_048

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
    if "/me/transitiveMemberOf" in path:
        me_path = path.split("/me/transitiveMemberOf", 1)[0] + "/me"
    elif "/me/" in path:
        me_path = path.split("/me/", 1)[0] + "/me"
    else:
        me_path = "/v1.0/me"
    return f"{parsed.scheme}://{parsed.netloc}{me_path}?$select=id,userPrincipalName"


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
            "https://graph.microsoft.com/v1.0/me/transitiveMemberOf?$select=id&$top=999",
        ).strip()
        self.entra_graph_me_url = os.environ.get("CONCLAVE_ENTRA_GRAPH_ME_URL", "").strip() or _derive_graph_me_url(
            self.entra_graph_url
        )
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
        # Honor explicit "0" even when a role map is present (LOW fix).
        self.entra_sync_roles = (sync_roles_env == "1") if sync_roles_env != "" else bool(raw_role_map)
        self.entra_allow_unknown_groups = os.environ.get("CONCLAVE_ENTRA_ALLOW_UNKNOWN_GROUPS") == "1"
        self.entra_sync_cache_ttl = max(
            0.0, min(300.0, float(os.environ.get("CONCLAVE_ENTRA_SYNC_CACHE_TTL", "60")))
        )
        self.entra_jwks_ttl = max(60.0, min(3600.0, float(os.environ.get("CONCLAVE_ENTRA_JWKS_TTL", "900"))))
        self.entra_clock_skew = max(0, min(120, int(os.environ.get("CONCLAVE_ENTRA_CLOCK_SKEW_SECONDS", "30"))))

        # Runtime caches (async-safe)
        self._jwks_lock = asyncio.Lock()
        self._jwks_keys: dict[str, Any] = {}
        self._jwks_fetched_at = 0.0
        self._jwks_last_forced_refresh = 0.0
        self._sync_cache: dict[tuple[str, str], tuple[str, float]] = {}
        self._graph_cache: dict[tuple[str, str], tuple[list[str], float]] = {}

        if self.mode == "dev" and os.environ.get("CONCLAVE_EDGE_DEV_AUTH_OK") != "1":
            raise RuntimeError("dev sign-in is for local use only; set CONCLAVE_EDGE_DEV_AUTH_OK=1 to allow it")
        if self.mode == "alb":
            if not _REGION_RE.fullmatch(self.region):
                raise RuntimeError(f"invalid AWS_REGION: {self.region!r}")
            # Fail closed by default (N1): require CONCLAVE_ALB_ARN unless CONCLAVE_ALB_ARN_ALLOW_ANY=1 is explicitly set for bootstrap.
            if not self.alb_arn and not self.allow_any_alb:
                raise RuntimeError(
                    "CONCLAVE_ALB_ARN must be set in alb auth mode (or temporarily set oidc.allowAnyAlbBootstrap=true during first deploy)"
                )
            # Without it, anyone the sign-in provider knows whose name starts like an employee's would be that employee.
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
            # C1: Pin corporate email domain(s) in Entra mode so B2B guests / secondary domains cannot hijack local usernames.
            if not self.email_domains:
                raise RuntimeError(
                    "CONCLAVE_EMAIL_DOMAIN must be set in entra auth mode (e.g. 'firm.example.com')"
                )
            if not self.entra_jwks_url:
                self.entra_jwks_url = (
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/discovery/v2.0/keys"
                )
            _validate_url(self.entra_jwks_url, "CONCLAVE_ENTRA_JWKS_URL", allow_insecure=allow_http)
            _validate_url(self.entra_graph_url, "CONCLAVE_ENTRA_GRAPH_URL", allow_insecure=allow_http)
            _validate_url(self.entra_graph_me_url, "CONCLAVE_ENTRA_GRAPH_ME_URL", allow_insecure=allow_http)
            if not self.entra_issuers:
                self.entra_issuers = [
                    f"https://login.microsoftonline.com/{self.entra_tenant_id}/v2.0",
                    f"https://sts.windows.net/{self.entra_tenant_id}/",
                ]

    def extract_entra_token(self, headers, query, *, is_websocket: bool = False) -> tuple[str | None, str | None]:
        """Extract Entra JWT from configured headers (or WebSocket Sec-WebSocket-Protocol; NEVER URL query).

        Returns ``(token, accepted_ws_subprotocol)``.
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

    async def _fetch_overage_groups(self, external_oid: str, graph_token: str) -> list[str]:
        """Resolve Microsoft Graph ``/me/transitiveMemberOf`` when Entra emits a group overage claim (>200 groups).

        Security invariants (C2 & H3):
        - Authoritatively verifies the Graph token belongs to the exact signed-in user by querying ``/me?$select=id``
          and asserting ``id == external_oid`` (plus checking JWT ``tid``/``oid`` claims if the Graph token is a JWT).
        - Collects ONLY immutable Entra group GUIDs (``item["id"]``), NEVER user-editable ``displayName`` strings.
        """
        # Fast pre-check when graph_token is a JWT: reject mismatched tenant/oid before any outbound call.
        if graph_token.count(".") == 2:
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

        tok_hash = hashlib.sha256(graph_token.encode("utf-8")).hexdigest()[:24]
        cache_key = (external_oid.lower(), tok_hash)
        now = time.monotonic()
        cached = self._graph_cache.get(cache_key)
        if cached and now < cached[1]:
            return cached[0]

        base_parsed = urlparse(self.entra_graph_url)
        me_parsed = urlparse(self.entra_graph_me_url)
        if me_parsed.scheme != base_parsed.scheme or me_parsed.netloc != base_parsed.netloc:
            raise HTTPException(403, "Entra ID Graph /me URL origin mismatch")

        auth_hdrs = {"Authorization": f"Bearer {graph_token}", "Accept": "application/json"}
        out: list[str] = []
        pages = 0
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as c:
                # C2: Authoritatively bind the Graph token to the exact signed-in user's Entra Object ID!
                me_resp = await c.get(self.entra_graph_me_url, headers=auth_hdrs)
                if me_resp.status_code != 200:
                    raise HTTPException(403, "Microsoft Graph token verification failed")
                me_body = me_resp.json()
                graph_oid = str(me_body.get("id") or "").strip() if isinstance(me_body, dict) else ""
                if not graph_oid or graph_oid.lower() != external_oid.lower():
                    raise HTTPException(403, "Microsoft Graph token does not belong to the signed-in user")

                next_url: str | None = self.entra_graph_url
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
                        raise HTTPException(403, "failed to resolve Entra ID group overage via Microsoft Graph")
                    body = r.json()
                    items = body.get("value") if isinstance(body, dict) else None
                    if not isinstance(items, list):
                        raise HTTPException(403, "invalid Microsoft Graph group overage payload")
                    for item in items:
                        if not isinstance(item, dict):
                            continue
                        otype = item.get("@odata.type")
                        if otype and otype != "#microsoft.graph.group":
                            continue
                        # C2 & H3: Use ONLY immutable Entra group GUID (`id`), NEVER `displayName`!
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
            raise HTTPException(403, "unable to reach Microsoft Graph for Entra ID group overage") from exc

        ttl = min(60.0, self.entra_sync_cache_ttl)
        if ttl > 0:
            if len(self._graph_cache) >= _MAX_CACHE_ENTRIES:
                self._graph_cache.clear()
            self._graph_cache[cache_key] = (out, now + ttl)
        return out

    async def verify_entra(self, token: str, headers) -> EntraIdentity:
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

        # Reject app-only (client_credentials / daemon) tokens explicitly (MEDIUM fix).
        if str(claims.get("idtyp") or "").strip().lower() == "app":
            raise HTTPException(403, "application-only tokens cannot sign in as a human user")

        ext_oid = str(claims.get("oid") or "").strip()
        if not ext_oid or len(ext_oid) > 120:
            raise HTTPException(401, "missing Entra object id (oid) in sign-in")

        # C1: NEVER fall back to the mutable `email` claim in Entra mode (Microsoft security guidance).
        raw_who = (
            claims.get(self.claim)
            or claims.get("preferred_username")
            or claims.get("upn")
        )
        raw_who_str = str(raw_who or "").strip()
        if not raw_who_str:
            raise HTTPException(403, "human user identity claim missing from sign-in token")
        principal_id, norm_upn = self._principal_of(raw_who_str)

        display_name = str(claims.get("name") or principal_id).strip()[:160] or principal_id
        token_iat = int(claims["iat"])
        token_exp = int(claims["exp"])

        # Extract ACG groups (fail closed on missing 'groups' claim AND on unresolved overage!).
        claim_names = claims.get("_claim_names")
        has_overage = (isinstance(claim_names, dict) and "groups" in claim_names) or claims.get("hasgroups") is True
        if has_overage:
            raw_graph_tok = (headers.get(self.entra_graph_token_header) or "").strip()
            if raw_graph_tok.lower().startswith("bearer "):
                raw_graph_tok = raw_graph_tok[7:].strip()
            if not raw_graph_tok:
                raise HTTPException(
                    403,
                    f"Entra ID group overage requires a Microsoft Graph access token in {self.entra_graph_token_header}",
                )
            raw_groups = await self._fetch_overage_groups(ext_oid, raw_graph_tok)
        else:
            if "groups" not in claims:
                raise HTTPException(
                    403,
                    "Entra ID token is missing the required 'groups' claim; configure groupMembershipClaims on the app registration",
                )
            groups_claim = claims.get("groups")
            if isinstance(groups_claim, list) and all(isinstance(g, str) for g in groups_claim):
                raw_groups = [g.strip() for g in groups_claim if g.strip()]
            else:
                raise HTTPException(401, "invalid groups claim in sign-in")

        # Map Entra group IDs/names to Conclave ACG groups.
        # When overage is active, raw_groups contains ONLY verified GUIDs, so mapped GUIDs are passed cleanly (H3).
        mapped_groups: set[str] = set()
        raw_group_set = set(raw_groups)
        for g in raw_groups:
            if g in self.entra_group_map:
                mapped_groups.add(self.entra_group_map[g])
            elif self.entra_acg_prefix:
                if g.startswith(self.entra_acg_prefix):
                    mapped_groups.add(g)
            elif not has_overage or not self.entra_group_map:
                mapped_groups.add(g)

        # H2: Fail-closed information-barrier derivation when CONCLAVE_ENTRA_BARRIER_GROUPS is configured.
        sync_barrier = bool(self.entra_barrier_groups)
        barrier: str | None = None
        if sync_barrier:
            matched_barriers = {
                self.entra_barrier_groups[g]
                for g in (raw_group_set | mapped_groups)
                if g in self.entra_barrier_groups
            }
            if len(matched_barriers) > 1:
                raise HTTPException(403, "conflicting information-barrier group claims")
            if len(matched_barriers) == 0:
                raise HTTPException(403, "missing required information-barrier group claim")
            barrier = next(iter(matched_barriers))

        # Optional Entra app roles -> Conclave admin roles.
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
                mapped = self.entra_role_map.get(r_str)
                spec = _parse_role_spec(mapped) if mapped else None
                if spec is None and r_str.startswith("Conclave.DivisionAdmin:"):
                    div_id = r_str.split(":", 1)[1].strip()
                    spec = _parse_role_spec(f"division_admin:{div_id}")
                if spec:
                    pair = (spec["role"], spec["scope_id"])
                    if pair not in seen_roles:
                        seen_roles.add(pair)
                        roles_out.append(pair)
            roles_out.sort()

        sorted_groups = tuple(sorted(mapped_groups))
        digest_src = json.dumps(
            {
                "principal_id": principal_id,
                "display_name": display_name,
                "external_oid": ext_oid,
                "upn": norm_upn,
                "acg_groups": list(sorted_groups),
                "barrier": barrier,
                "sync_barrier": sync_barrier,
                "roles": roles_out,
                "sync_roles": self.entra_sync_roles,
                "allow_unknown_groups": self.entra_allow_unknown_groups,
                "token_iat": token_iat,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        digest = hashlib.sha256(digest_src.encode("utf-8")).hexdigest()
        return EntraIdentity(
            principal_id=principal_id,
            display_name=display_name,
            external_oid=ext_oid,
            upn=norm_upn,
            acg_groups=sorted_groups,
            barrier=barrier,
            sync_barrier=sync_barrier,
            roles=tuple(roles_out),
            sync_roles=self.entra_sync_roles,
            allow_unknown_groups=self.entra_allow_unknown_groups,
            token_iat=token_iat,
            token_exp=token_exp,
            claims_digest=digest,
        )

    async def sync_entra_identity(self, ident: EntraIdentity, core_call) -> str:
        cache_key = (ident.external_oid, ident.claims_digest)
        now = time.monotonic()
        if self.entra_sync_cache_ttl > 0:
            cached = self._sync_cache.get(cache_key)
            if cached and now < cached[1]:
                return cached[0]

        from .clients import Upstream

        payload = {
            "principal_id": ident.principal_id,
            "display_name": ident.display_name,
            "external_oid": ident.external_oid,
            "upn": ident.upn,
            "acg_groups": list(ident.acg_groups),
            "barrier": ident.barrier,
            "sync_barrier": ident.sync_barrier,
            "roles": [{"role": r, "scope_id": s} for r, s in ident.roles],
            "sync_roles": ident.sync_roles,
            "allow_unknown_groups": ident.allow_unknown_groups,
            "token_iat": ident.token_iat,
        }
        try:
            res = await core_call("POST", "/v1/auth/entra-sync", json=payload)
        except Upstream as exc:
            if exc.status in (400, 401, 403):
                raise HTTPException(exc.status, exc.detail) from exc
            raise HTTPException(503, "identity synchronization unavailable") from exc
        except (httpx.HTTPError, OSError) as exc:
            raise HTTPException(503, "identity synchronization unavailable") from exc

        canonical_pid = str((res or {}).get("principal_id") or ident.principal_id)
        if self.entra_sync_cache_ttl > 0:
            if len(self._sync_cache) >= _MAX_CACHE_ENTRIES:
                self._sync_cache.clear()
            self._sync_cache[cache_key] = (canonical_pid, now + self.entra_sync_cache_ttl)
        return canonical_pid

    def _principal_of(self, username: str) -> tuple[str, str]:
        """``(principal id, username)`` for a signed-in ``name@domain``, only for the firm's own domains."""
        local, at, domain = username.partition("@")
        local, domain = local.strip().lower(), domain.strip().lower()
        if not at or domain not in self.email_domains:
            raise HTTPException(401, "principal domain not allowed")
        # With several domains the id keeps its domain, so `chloe@subsidiary.example` is never taken for
        # `chloe@firm.example` (or a plain `chloe`).
        principal_id = local if len(self.email_domains) == 1 else f"{local}@{domain}"
        if not local or len(principal_id) > 120 or any(c.isspace() or ord(c) < 32 for c in principal_id):
            raise HTTPException(401, "invalid principal in sign-in")
        if principal_id.startswith("svc:"):
            raise HTTPException(403, "service principals cannot sign in here")
        return principal_id, f"{local}@{domain}"

    async def authenticate(
        self, headers, query, core_call, *, is_websocket: bool = False
    ) -> tuple[str, str | None, int | None]:
        """Authenticate an HTTP or WebSocket caller. Returns ``(principal_id, accepted_ws_subprotocol, token_exp)``."""
        if self.mode == "dev":
            who = headers.get("x-conclave-user") or query.get("as")
            if not who:
                raise HTTPException(401, "sign in")
            return who, None, None
        if self.mode == "alb":
            alb_token = headers.get("x-amzn-oidc-data")
            if not alb_token:
                raise HTTPException(401, "sign in")
            return await self._verify_alb(alb_token), None, None
        token, subproto = self.extract_entra_token(headers, query, is_websocket=is_websocket)
        if not token:
            raise HTTPException(401, "sign in")
        ident = await self.verify_entra(token, headers)
        pid = await self.sync_entra_identity(ident, core_call)
        return pid, subproto, ident.token_exp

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
    pid, _, _ = await auth().authenticate(
        request.headers, request.query_params, _get_core_call(), is_websocket=False
    )
    return pid


async def ws_user(ws: WebSocket) -> tuple[str, str | None, int | None]:
    return await auth().authenticate(
        ws.headers, ws.query_params, _get_core_call(), is_websocket=True
    )
