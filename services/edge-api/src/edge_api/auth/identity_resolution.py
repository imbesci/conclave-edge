from __future__ import annotations

import asyncio
import time

from fastapi import HTTPException

from edge_api.auth.identity import _L1Entry, _VerifiedJwt
from edge_api.auth.settings import (
    _ENTRY_DENIED_MSG,
    _FOLLOWER_POLL_INTERVAL,
    _FOLLOWER_POLL_STEPS,
    _MAX_ACCEPTED_IATS,
)


class IdentityResolution:
    def _l1_matches(self, cached: _L1Entry | None, v: _VerifiedJwt, now: float) -> bool:
        if cached is None or now >= cached.expires_at or now >= cached.l2_expires_at:
            return False
        if cached.claims_digest != v.base_claims_digest:
            return False
        return v.token_iat >= cached.max_seen_iat or v.token_iat in cached.accepted_iats

    def _merged_iats(
        self, prior: _L1Entry | None, token_iat: int, l2_last_iat: int = 0
    ) -> tuple[int, frozenset[int]]:
        iats = set(prior.accepted_iats) if prior else set()
        iats.add(token_iat)
        if len(iats) > _MAX_ACCEPTED_IATS:
            iats = set(sorted(iats)[-_MAX_ACCEPTED_IATS:])
        return max(token_iat, l2_last_iat, prior.max_seen_iat if prior else 0), frozenset(iats)

    async def _resolve_entra_cached(
        self, v: _VerifiedJwt, headers, core_call, *, is_websocket: bool = False
    ) -> str:
        """2-tier (L1 RAM + L2 core/Postgres) group-checked Entra auth with strict fail-closed cutoff."""
        oid_key = v.external_oid.lower()
        now = time.monotonic()

        cached = self._l1_cache.get(oid_key)
        if self._l1_matches(cached, v, now):
            assert cached is not None
            if cached.negative:
                self._stats["l1_negative_hits"] += 1
                raise HTTPException(403, cached.negative_detail)
            if not cached.entry_allowed:
                self._stats["entry_denied"] += 1
                raise HTTPException(403, _ENTRY_DENIED_MSG)
            self._stats["l1_hits"] += 1
            return str(cached.principal_id)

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

            if v.use_graph:
                self._check_failure_cache(oid_key)

            gens = (self._global_evict_gen, self._oid_evict_gen.get(oid_key, 0))

            if not v.use_graph:
                if self.entra_group_cache_ttl > 0:
                    token_age = time.time() - float(v.token_iat)
                    if token_age > float(self.entra_group_cache_ttl) + float(self.entra_clock_skew):
                        raise HTTPException(
                            401, "sign-in token groups exceed maximum cache age; please re-authenticate"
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
                    self._cache_l1_negative(
                        oid_key,
                        v,
                        raw_groups,
                        source="jwt",
                        now=now,
                        l1_ttl=self.entra_negative_cache_ttl,
                        l2_ttl=self.entra_negative_cache_ttl,
                        mapped_groups=mapped_groups,
                        gens=gens,
                    )
                    raise HTTPException(403, _ENTRY_DENIED_MSG)

                canonical_pid = await self._core_sync(
                    core_call,
                    v,
                    raw_groups=raw_groups,
                    mapped_groups=mapped_groups,
                    barrier=barrier,
                    sync_barrier=sync_barrier,
                    group_source="jwt",
                    cache_ttl=0,
                )
                l1_ttl = (
                    min(self.entra_sync_cache_ttl, rem_jwt_age)
                    if self.entra_group_cache_ttl > 0
                    else self.entra_sync_cache_ttl
                )
                self._cache_l1_positive(
                    oid_key,
                    v,
                    canonical_pid,
                    raw_groups,
                    mapped_groups,
                    barrier,
                    source="jwt",
                    now=now,
                    l1_ttl=l1_ttl,
                    l2_ttl=rem_jwt_age,
                    prior=cached,
                    gens=gens,
                )
                return canonical_pid

            lease_token = ""
            lease_committed = False
            if self.entra_group_cache_ttl > 0:
                l2 = await self._core_lookup_l2(core_call, v.external_oid)
                status = str(l2.get("status") or "miss")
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
                    self._cache_l1_negative(
                        oid_key,
                        v,
                        l2.get("raw_groups") or (),
                        source="graph",
                        now=now,
                        l1_ttl=min(self.entra_negative_cache_ttl, ttl_rem),
                        l2_ttl=ttl_rem,
                        gens=gens,
                    )
                    raise HTTPException(403, _ENTRY_DENIED_MSG)

                if status in ("fresh", "stale_ok"):
                    ttl_rem = max(0.0, float(l2.get("ttl_remaining") or 0.0))
                    bg_lease_token = (
                        str(l2.get("lease_token") or "")
                        if (status == "stale_ok" and l2.get("should_refresh"))
                        else ""
                    )
                    bg_spawned = False
                    try:
                        raw_groups = list(l2.get("raw_groups") or [])
                        mapped_groups, barrier, sync_barrier, entry_ok = self._map_and_validate_groups(
                            raw_groups, from_graph=True
                        )
                        if not entry_ok:
                            self._stats["entry_denied"] += 1
                            raise HTTPException(403, _ENTRY_DENIED_MSG)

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
                                cache_ttl=0,
                            )
                        else:
                            canonical_pid = str(l2_pid)

                        if status == "fresh":
                            self._stats["l2_fresh_hits"] += 1
                        else:
                            self._stats["l2_stale_hits"] += 1
                            if bg_lease_token:
                                bg_tok, bg_app_only = await self._resolve_graph_token(
                                    headers, is_websocket=is_websocket
                                )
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

                        self._cache_l1_positive(
                            oid_key,
                            v,
                            canonical_pid,
                            raw_groups,
                            mapped_groups,
                            barrier,
                            source="graph",
                            now=now,
                            l1_ttl=min(self.entra_sync_cache_ttl, ttl_rem),
                            l2_ttl=ttl_rem,
                            prior=cached,
                            l2_last_iat=l2_last_iat,
                            gens=gens,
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

            self._stats["sync_refreshes"] += 1
            try:
                graph_tok, is_app = await self._resolve_graph_token(headers, is_websocket=is_websocket)
                if not graph_tok:
                    raise HTTPException(
                        401 if is_websocket else 403,
                        f"Entra ID group lookup requires a Microsoft Graph access token in {self.entra_graph_token_header}",
                    )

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
                        self._cache_l1_negative(
                            oid_key,
                            v,
                            raw_groups,
                            source="graph",
                            now=now,
                            l1_ttl=neg_ttl,
                            l2_ttl=neg_ttl,
                            mapped_groups=mapped_groups,
                            gens=gens,
                        )
                    raise HTTPException(403, _ENTRY_DENIED_MSG)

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
                    self._cache_l1_positive(
                        oid_key,
                        v,
                        canonical_pid,
                        raw_groups,
                        mapped_groups,
                        barrier,
                        source="graph",
                        now=now,
                        l1_ttl=min(self.entra_sync_cache_ttl, float(self.entra_group_cache_ttl)),
                        l2_ttl=float(self.entra_group_cache_ttl),
                        prior=cached,
                        gens=gens,
                    )
                return canonical_pid
            except HTTPException as exc:
                if exc.status_code in (403, 503) and str(exc.detail) != _ENTRY_DENIED_MSG:
                    self._put_failure(oid_key, exc.status_code, str(exc.detail))
                raise
            finally:
                if lease_token and not lease_committed:
                    await self._core_store_l2(
                        core_call, external_oid=v.external_oid, release_lease=True, lease_token=lease_token
                    )
