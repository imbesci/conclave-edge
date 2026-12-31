from __future__ import annotations

import hashlib
import time
from typing import Any
from urllib.parse import urlparse

import httpx
import jwt
from fastapi import HTTPException

from edge_api.auth.http_client import _auth_http_client
from edge_api.auth.settings import (
    _CHECK_MEMBER_BATCH,
    _MAX_CACHE_ENTRIES,
    _MAX_OVERAGE_GROUPS,
    _MAX_OVERAGE_PAGES,
    _graph_user_url,
    _is_app_only_graph_token,
)


class GraphGroups:
    def _extract_graph_token(self, headers, *, is_websocket: bool = False) -> str:
        raw_graph_tok = (headers.get(self.entra_graph_token_header) or "").strip()
        if raw_graph_tok.lower().startswith("bearer "):
            raw_graph_tok = raw_graph_tok[7:].strip()
        if raw_graph_tok:
            return raw_graph_tok
        if is_websocket:
            raw_proto = headers.get("sec-websocket-protocol") or ""
            for part in (p.strip() for p in raw_proto.split(",") if p.strip()):
                if part.startswith("conclave-graph.") and (tok := part[len("conclave-graph.") :].strip()):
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
                async with _auth_http_client(8.0) as c:
                    r = await c.post(
                        self.entra_graph_token_url,
                        data={
                            "grant_type": "client_credentials",
                            "client_id": self.entra_graph_client_id,
                            "client_secret": self.entra_graph_client_secret,
                            "scope": "https://graph.microsoft.com/.default",
                        },
                        headers={"Accept": "application/json"},
                        timeout=8.0,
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
        if forwarded := self._extract_graph_token(headers, is_websocket=is_websocket):
            return forwarded, _is_app_only_graph_token(forwarded)
        if app_tok := await self._acquire_app_graph_token():
            return app_tok, True
        return "", False

    def _resolved_graph_mode(self) -> str:
        if self.entra_graph_mode != "auto":
            return self.entra_graph_mode
        low_path = urlparse(self.entra_graph_url).path.lower()
        for mode in ("getMemberGroups", "checkMemberGroups"):
            if mode.lower() in low_path:
                return mode
        return "transitiveMemberOf"

    def _known_target_group_ids(self) -> list[str]:
        return sorted(
            set(self.entra_group_map) | set(self.entra_entry_groups) | set(self.entra_barrier_groups)
        )

    def _handle_graph_error_response(self, resp: httpx.Response, *, context: str) -> None:
        if resp.status_code == 429:
            self._stats["graph_429s"] += 1
            try:
                delay = max(1.0, min(60.0, float((resp.headers.get("retry-after") or "").strip())))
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

    def _parse_graph_value_list(
        self, resp: httpx.Response, *, context: str, payload_label: str
    ) -> tuple[list[Any], dict[str, Any]]:
        if resp.status_code != 200:
            self._handle_graph_error_response(resp, context=context)
        body = resp.json()
        items = body.get("value") if isinstance(body, dict) else None
        if not isinstance(items, list):
            raise HTTPException(503, f"invalid Microsoft Graph {payload_label} payload")
        return items, body

    def _read_token_expiry(self, external_oid: str, graph_token: str) -> None:
        try:
            g_claims = jwt.decode(graph_token, options={"verify_signature": False})
            if isinstance(g_claims, dict):
                g_tid, g_oid = g_claims.get("tid"), g_claims.get("oid")
                if g_tid is not None and str(g_tid).strip() != self.entra_tenant_id:
                    raise HTTPException(403, "Microsoft Graph token tenant does not match signed-in tenant")
                if g_oid is not None and str(g_oid).strip().lower() != external_oid.lower():
                    raise HTTPException(403, "Microsoft Graph token subject does not match signed-in user")
        except HTTPException:
            raise
        except jwt.PyJWTError:
            pass

    async def _verify_graph_person(
        self, external_oid: str, app_only: bool, now, c, me_cache_key, auth_hdrs
    ) -> None:
        if not app_only and now >= self._graph_me_verified.get(me_cache_key, 0.0):
            me_resp = await c.get(self.entra_graph_me_url, headers=auth_hdrs, timeout=10.0)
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

    async def _fetch_overage_groups(
        self, external_oid: str, graph_token: str, *, app_only: bool = False
    ) -> list[str]:
        """Resolve Microsoft Graph group GUIDs bound strictly to the signed-in user's ``external_oid``."""
        if not app_only and graph_token.count(".") == 2:
            self._read_token_expiry(external_oid, graph_token)

        now = time.monotonic()
        if now < self._graph_retry_after:
            self._stats["graph_429s"] += 1
            raise HTTPException(503, "Entra ID group lookup temporarily rate-limited")

        target_url = _graph_user_url(self.entra_graph_url, external_oid) if app_only else self.entra_graph_url
        base_parsed = urlparse(target_url)
        me_parsed = urlparse(self.entra_graph_me_url)
        if not app_only and (
            me_parsed.scheme != base_parsed.scheme or me_parsed.netloc != base_parsed.netloc
        ):
            raise HTTPException(403, "Entra ID Graph /me URL origin mismatch")

        tok_hash = hashlib.sha256(graph_token.encode("utf-8")).hexdigest()[:24]
        me_cache_key = (external_oid.lower(), tok_hash)
        auth_hdrs = {"Authorization": f"Bearer {graph_token}", "Accept": "application/json"}
        json_hdrs = {**auth_hdrs, "Content-Type": "application/json"}
        mode = self._resolved_graph_mode()
        out: list[str] = []

        try:
            async with _auth_http_client(10.0) as c:
                await self._verify_graph_person(external_oid, app_only, now, c, me_cache_key, auth_hdrs)

                if mode == "getMemberGroups":
                    r = await c.post(
                        target_url,
                        headers=json_hdrs,
                        json={"securityEnabledOnly": self.entra_graph_security_only},
                    )
                    items, _ = self._parse_graph_value_list(
                        r, context="Entra ID getMemberGroups", payload_label="getMemberGroups"
                    )
                    for gid in items:
                        if isinstance(gid, str) and gid.strip():
                            out.append(gid.strip())
                        if len(out) > _MAX_OVERAGE_GROUPS:
                            raise HTTPException(403, "Entra ID group membership exceeds group limit")
                elif mode == "checkMemberGroups":
                    targets = self._known_target_group_ids()
                    for idx in range(0, len(targets), _CHECK_MEMBER_BATCH):
                        r = await c.post(
                            target_url,
                            headers=json_hdrs,
                            json={"groupIds": targets[idx : idx + _CHECK_MEMBER_BATCH]},
                        )
                        items, _ = self._parse_graph_value_list(
                            r, context="Entra ID checkMemberGroups", payload_label="checkMemberGroups"
                        )
                        out.extend(gid.strip() for gid in items if isinstance(gid, str) and gid.strip())
                else:
                    pages = 0
                    next_url: str | None = target_url
                    if "$top=" not in next_url.lower():
                        next_url = f"{next_url}{'&' if '?' in next_url else '?'}$top=999"
                    while next_url:
                        pages += 1
                        if pages > _MAX_OVERAGE_PAGES:
                            raise HTTPException(403, "Entra ID group membership exceeds pagination limit")
                        cur_parsed = urlparse(next_url)
                        if cur_parsed.scheme != base_parsed.scheme or cur_parsed.netloc != base_parsed.netloc:
                            raise HTTPException(
                                403, "Entra ID Graph pagination redirected outside trusted origin"
                            )
                        r = await c.get(next_url, headers=auth_hdrs)
                        items, body = self._parse_graph_value_list(
                            r, context="Entra ID group overage", payload_label="group overage"
                        )
                        for item in items:
                            if not isinstance(item, dict):
                                continue
                            if (otype := item.get("@odata.type")) and otype != "#microsoft.graph.group":
                                continue
                            if isinstance(gid := item.get("id"), str) and gid.strip():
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
        self, raw_groups: list[str] | tuple[str, ...], *, from_graph: bool
    ) -> tuple[tuple[str, ...], str | None, bool, bool]:
        """Map raw Entra group IDs/names to ACG groups, evaluate entry gate, and derive fail-closed barrier."""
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
        entry_allowed = not self.entra_entry_groups or any(g in combined for g in self.entra_entry_groups)

        sync_barrier = bool(self.entra_barrier_groups)
        barrier: str | None = None
        if entry_allowed and sync_barrier:
            matched_barriers = {
                self.entra_barrier_groups[g] for g in combined if g in self.entra_barrier_groups
            }
            if len(matched_barriers) > 1:
                raise HTTPException(403, "conflicting information-barrier group claims")
            if not matched_barriers:
                raise HTTPException(403, "missing required information-barrier group claim")
            barrier = next(iter(matched_barriers))

        return tuple(sorted(mapped)), barrier, sync_barrier, entry_allowed
