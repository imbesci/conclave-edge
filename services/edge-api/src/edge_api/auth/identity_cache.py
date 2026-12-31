from __future__ import annotations

import asyncio
import time

from fastapi import HTTPException

from edge_api.auth.identity import _L1Entry, _VerifiedJwt
from edge_api.auth.settings import _ENTRY_DENIED_MSG, _MAX_CACHE_ENTRIES, _prune_bounded_cache


class IdentityCache:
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
        """Insert into L1 only if no eviction occurred while the lookup was in flight (M-2)."""
        now = time.monotonic()
        if entry.expires_at <= now:
            return
        if expected_global_gen is not None and self._global_evict_gen != expected_global_gen:
            return
        if expected_oid_gen is not None and self._oid_evict_gen.get(oid_key, 0) != expected_oid_gen:
            return
        if oid_key not in self._l1_cache:
            _prune_bounded_cache(self._l1_cache, _MAX_CACHE_ENTRIES, now, lambda v: v.expires_at)
        self._l1_cache[oid_key] = entry

    def _cache_l1_negative(
        self,
        oid_key: str,
        v: _VerifiedJwt,
        raw_groups: list[str] | tuple[str, ...],
        *,
        source: str,
        now: float,
        l1_ttl: float,
        l2_ttl: float,
        mapped_groups: tuple[str, ...] = (),
        gens: tuple[int, int] | None = None,
    ) -> None:
        if l1_ttl <= 0:
            return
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
                source=source,
                negative=True,
                negative_detail=_ENTRY_DENIED_MSG,
                expires_at=now + l1_ttl,
                l2_expires_at=now + l2_ttl,
                entry_allowed=False,
            ),
            expected_global_gen=gens[0] if gens else None,
            expected_oid_gen=gens[1] if gens else None,
        )

    def _cache_l1_positive(
        self,
        oid_key: str,
        v: _VerifiedJwt,
        canonical_pid: str,
        raw_groups: list[str] | tuple[str, ...],
        mapped_groups: tuple[str, ...],
        barrier: str | None,
        *,
        source: str,
        now: float,
        l1_ttl: float,
        l2_ttl: float,
        prior: _L1Entry | None = None,
        l2_last_iat: int = 0,
        gens: tuple[int, int] | None = None,
    ) -> None:
        if l1_ttl <= 0:
            return
        max_iat, acc_iats = self._merged_iats(prior, v.token_iat, l2_last_iat)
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
                source=source,
                negative=False,
                negative_detail="",
                expires_at=now + l1_ttl,
                l2_expires_at=now + l2_ttl,
                entry_allowed=True,
            ),
            expected_global_gen=gens[0] if gens else None,
            expected_oid_gen=gens[1] if gens else None,
        )

    def _put_failure(self, oid_key: str, status_code: int, detail: str) -> None:
        """Cache short-lived per-oid failures to prevent Graph quota burn and serial retry storms (M-1)."""
        ttl = (
            3.0
            if status_code == 503
            else (min(15.0, self.entra_negative_cache_ttl) if status_code in (401, 403) else 0.0)
        )
        if ttl <= 0:
            return
        now = time.monotonic()
        _prune_bounded_cache(self._failure_cache, _MAX_CACHE_ENTRIES, now, lambda v: v[2])
        self._failure_cache[oid_key] = (status_code, detail, now + ttl)

    def _check_failure_cache(self, oid_key: str) -> None:
        hit = self._failure_cache.get(oid_key)
        if hit is None:
            return
        status_code, detail, exp = hit
        if time.monotonic() < exp:
            raise HTTPException(status_code, detail)
        self._failure_cache.pop(oid_key, None)
