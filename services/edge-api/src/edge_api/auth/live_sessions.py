from __future__ import annotations

import logging
from collections.abc import Callable

log = logging.getLogger("conclave.edge.auth")


class LiveSessions:
    def register_live_session(
        self, principal_id: str, external_oid: str | None, on_evict: Callable[[], None]
    ) -> Callable[[], None]:
        """Register an active WebSocket callback so SCIM/entry-group evictions close it immediately (H-1)."""
        self._next_live_id += 1
        sid = self._next_live_id
        self._live_sessions[sid] = (
            principal_id,
            external_oid.strip().lower() if external_oid else None,
            on_evict,
        )
        return lambda: self._live_sessions.pop(sid, None)

    def _notify_live_sessions(self, *, oid_key: str | None = None, principal_id: str | None = None) -> None:
        for _sid, (pid, oid, cb) in list(self._live_sessions.items()):
            if (oid_key and oid == oid_key) or (principal_id and pid == principal_id):
                try:
                    cb()
                except Exception:
                    log.debug("live session eviction callback failed", exc_info=True)

    def evict_all(self) -> None:
        """Flush L1 and verified JWT caches (called on SSE eviction stream reconnect so missed events never linger — M-2)."""
        self._global_evict_gen += 1
        self._l1_cache.clear()
        self._jwt_cache.clear()
        self._failure_cache.clear()
        self._stats["evictions"] += 1

    def evict_oid(
        self, external_oid: str | None = None, principal_id: str | None = None, *, close_sockets: bool = True
    ) -> None:
        """Immediately evict a user from L1 & JWT caches, bump eviction gen (M-2), and optionally close live sockets (H-1)."""
        oid_key = external_oid.strip().lower() if external_oid else None
        pid = principal_id.strip() if principal_id else None
        removed = False
        if oid_key:
            self._oid_evict_gen[oid_key] = self._oid_evict_gen.get(oid_key, 0) + 1
            removed = self._l1_cache.pop(oid_key, None) is not None or removed
            self._failure_cache.pop(oid_key, None)
        if pid:
            for k in [k for k, v in self._l1_cache.items() if v.principal_id == pid]:
                self._oid_evict_gen[k] = self._oid_evict_gen.get(k, 0) + 1
                self._l1_cache.pop(k, None)
                self._failure_cache.pop(k, None)
                removed = True
        if oid_key or pid:
            for tok_hash in [
                th
                for th, (_, vj) in list(self._jwt_cache.items())
                if (oid_key and vj.external_oid.lower() == oid_key) or (pid and vj.principal_id == pid)
            ]:
                self._jwt_cache.pop(tok_hash, None)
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
