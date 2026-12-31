from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx
from fastapi import HTTPException

from edge_api.auth.identity import _VerifiedJwt

log = logging.getLogger("conclave.edge.auth")


class CoreSync:
    async def _call_core_auth(
        self, core_call, path: str, payload: dict[str, Any], unavailable_msg: str
    ) -> dict[str, Any]:
        from edge_api.clients.services import Upstream

        try:
            return dict(await core_call("POST", path, json=payload) or {})
        except Upstream as exc:
            if exc.status in (400, 401, 403):
                raise HTTPException(exc.status, exc.detail) from exc
            raise HTTPException(503, unavailable_msg) from exc
        except (httpx.HTTPError, OSError) as exc:
            raise HTTPException(503, unavailable_msg) from exc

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
        res = await self._call_core_auth(
            core_call,
            "/v1/auth/entra-sync",
            {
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
            },
            "identity synchronization unavailable",
        )
        return str(res.get("principal_id") or v.principal_id)

    async def _core_lookup_l2(self, core_call, external_oid: str) -> dict[str, Any]:
        return await self._call_core_auth(
            core_call,
            "/v1/auth/entra-groups/lookup",
            {
                "external_oid": external_oid,
                "soft_ttl_seconds": self.entra_group_refresh_after,
                "hard_ttl_seconds": self.entra_group_cache_ttl,
                "lease_seconds": self.entra_graph_lease_seconds,
            },
            "identity cache unavailable",
        )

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
        from edge_api.clients.services import Upstream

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
            gens = (self._global_evict_gen, self._oid_evict_gen.get(oid_key, 0))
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
                    self.evict_oid(external_oid=v.external_oid, principal_id=existing_pid, close_sockets=True)
                    self._cache_l1_negative(
                        oid_key,
                        v,
                        raw_groups,
                        source="graph",
                        now=now,
                        l1_ttl=neg_ttl,
                        l2_ttl=neg_ttl,
                        mapped_groups=mapped_groups,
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
                    gens=gens,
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
                        core_call, external_oid=v.external_oid, release_lease=True, lease_token=lease_token
                    )

        task = asyncio.create_task(_run())
        self._bg_tasks.add(task)
        task.add_done_callback(self._bg_tasks.discard)
