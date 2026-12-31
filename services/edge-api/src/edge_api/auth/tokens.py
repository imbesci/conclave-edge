from __future__ import annotations

import hashlib
import json
import logging
import time
from typing import Any

import httpx
import jwt
from fastapi import HTTPException

from edge_api.auth.http_client import _auth_http_client
from edge_api.auth.identity import EntraIdentity, _VerifiedJwt
from edge_api.auth.settings import (
    _ENTRA_ALGS,
    _ENTRY_DENIED_MSG,
    _KID_RE,
    _MAX_CACHE_ENTRIES,
    _MAX_TOKEN_BYTES,
    _parse_role_spec,
)

log = logging.getLogger("conclave.edge.auth")


class TokenChecks:
    def extract_entra_token(
        self, headers, query, *, is_websocket: bool = False
    ) -> tuple[str | None, str | None]:
        """Extract Entra JWT from configured headers (or WebSocket Sec-WebSocket-Protocol; NEVER URL query)."""
        for h in self.entra_token_headers:
            val = (headers.get(h) or "").strip()
            if not val:
                continue
            if h == "authorization":
                if val.lower().startswith("bearer ") and (tok := val[7:].strip()):
                    return tok, None
                continue
            return val, None
        if is_websocket and (raw_proto := headers.get("sec-websocket-protocol") or ""):
            parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
            chosen_proto = "conclave-v1" if "conclave-v1" in parts else None
            for part in parts:
                if part.startswith("conclave-bearer.") and (tok := part[len("conclave-bearer.") :].strip()):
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
                async with _auth_http_client(8.0) as c:
                    r = await c.get(self.entra_jwks_url, timeout=8.0)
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
            fingerprint_items: dict[str, str] = {}
            for jwk in keys_raw:
                if not isinstance(jwk, dict) or jwk.get("kty") != "RSA":
                    continue
                kid = jwk.get("kid")
                if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
                    continue
                if (use := jwk.get("use")) and use != "sig":
                    continue
                try:
                    parsed[kid] = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(jwk))
                    fingerprint_items[kid] = json.dumps(jwk, sort_keys=True, separators=(",", ":"))
                except (jwt.PyJWTError, ValueError, KeyError, TypeError) as exc:
                    log.debug("skipping unusable Entra JWK %s: %s", kid, exc)
            if not parsed:
                raise HTTPException(503, "no usable RSA signing keys in Entra ID JWKS")
            new_fingerprint = tuple(sorted(fingerprint_items.items()))
            if self._jwks_keys and new_fingerprint != self._jwks_fingerprint:
                self._jwt_cache.clear()
            self._jwks_keys = parsed
            self._jwks_fingerprint = new_fingerprint
            self._jwks_fetched_at = time.monotonic()
            return self._jwks_keys

    def _identity_from_claims(self, tok_hash, claims, ext_oid, raw_who_str) -> _VerifiedJwt:
        principal_id, norm_upn = self._principal_of(raw_who_str)
        display_name = str(claims.get("name") or principal_id).strip()[:160] or principal_id
        token_iat, token_exp = int(claims["iat"]), int(claims["exp"])

        claim_names = claims.get("_claim_names")
        has_overage = (isinstance(claim_names, dict) and "groups" in claim_names) or claims.get(
            "hasgroups"
        ) is True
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
                if not (r_str := r.strip()):
                    continue
                mapped_r = self.entra_role_map.get(r_str)
                spec = _parse_role_spec(mapped_r) if mapped_r else None
                if spec is None and r_str.startswith("Conclave.DivisionAdmin:"):
                    spec = _parse_role_spec(f"division_admin:{r_str.split(':', 1)[1].strip()}")
                if spec and (pair := (spec["role"], spec["scope_id"])) not in seen_roles:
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
        verified = _VerifiedJwt(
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
            base_claims_digest=hashlib.sha256(digest_src.encode("utf-8")).hexdigest(),
        )
        if self.entra_sync_cache_ttl > 0:
            jwt_ttl = min(self.entra_sync_cache_ttl, max(0.0, float(token_exp) - time.time()))
            if jwt_ttl > 0:
                if tok_hash not in self._jwt_cache:
                    while len(self._jwt_cache) >= _MAX_CACHE_ENTRIES:
                        self._jwt_cache.popitem(last=False)
                self._jwt_cache[tok_hash] = (time.monotonic() + jwt_ttl, verified)
                self._jwt_cache.move_to_end(tok_hash)
        return verified

    async def _verify_entra_jwt(self, token: str) -> _VerifiedJwt:
        if not token or len(token) > _MAX_TOKEN_BYTES:
            raise HTTPException(401, "invalid sign-in")
        tok_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now_mono = time.monotonic()
        cached_jwt = self._jwt_cache.get(tok_hash)
        if cached_jwt is not None:
            exp_mono, verified_hit = cached_jwt
            if now_mono < exp_mono and time.time() < float(verified_hit.token_exp) + float(
                self.entra_clock_skew
            ):
                self._jwt_cache.move_to_end(tok_hash)
                self._stats["jwt_cache_hits"] += 1
                return verified_hit
            self._jwt_cache.pop(tok_hash, None)

        try:
            head = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        if not isinstance(head, dict):
            raise HTTPException(401, "invalid sign-in")
        if head.get("alg") not in _ENTRA_ALGS:
            raise HTTPException(401, "unsupported sign-in algorithm")
        kid = head.get("kid")
        if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
            raise HTTPException(401, "invalid sign-in key id")

        key = (await self._load_jwks(force=False)).get(kid) or (await self._load_jwks(force=True)).get(kid)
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

        raw_who_str = str(
            claims.get(self.claim) or claims.get("preferred_username") or claims.get("upn") or ""
        ).strip()
        if not raw_who_str:
            raise HTTPException(403, "human user identity claim missing from sign-in token")
        return self._identity_from_claims(tok_hash, claims, ext_oid, raw_who_str)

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
            raise HTTPException(403, _ENTRY_DENIED_MSG)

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
