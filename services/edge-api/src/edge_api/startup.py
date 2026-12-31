from __future__ import annotations

import asyncio
import logging
import mimetypes
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI

from edge_api.auth.current import auth
from edge_api.auth.http_client import close_auth_http_clients
from edge_api.background.file_reader import start_file_reader, stop_file_reader
from edge_api.background.review_worker import start_review_worker
from edge_api.deps import svc
from edge_api.document_worker.pool import shutdown_doc_worker_pool, warm_doc_worker_pool
from edge_api.document_worker.process_control import disable_process_dumpable
from edge_api.file_sources.microsoft import close_file_sources_clients

mimetypes.add_type("application/wasm", ".wasm")


log = logging.getLogger("conclave.edge.app")


async def _auth_eviction_loop() -> None:
    """Subscribe to core's cluster-wide auth eviction SSE stream so SCIM revocations drop L1 across all pods immediately."""
    backoff = 0.5
    seen_ready = False
    while True:
        try:
            async for ev in svc.core_sse("/v1/auth/evictions/stream"):
                backoff = 0.5
                if not isinstance(ev, dict):
                    continue
                etype = ev.get("type")
                if etype == "ready":
                    auth().set_eviction_stream_connected(True, reconnected=seen_ready)
                    if seen_ready:
                        auth().evict_all()
                    seen_ready = True
                elif etype == "auth_evict":
                    auth().evict_oid(
                        external_oid=ev.get("external_oid"),
                        principal_id=ev.get("principal_id"),
                    )
            auth().set_eviction_stream_connected(False)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2.0, 10.0)
        except asyncio.CancelledError:
            auth().set_eviction_stream_connected(False)
            return
        except Exception as exc:
            auth().set_eviction_stream_connected(False)
            log.warning("auth eviction SSE reconnecting in %.1fs: %s", backoff, exc)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2.0, 10.0)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    disable_process_dumpable()
    auth()
    async with svc.connected():
        stop_worker = start_review_worker()
        start_file_reader()
        warm_task = asyncio.create_task(warm_doc_worker_pool(1))
        evict_task = (
            asyncio.create_task(_auth_eviction_loop())
            if os.environ.get("CONCLAVE_AUTH_EVICT_STREAM", "1") != "0"
            else None
        )
        try:
            yield
        finally:
            if not warm_task.done():
                warm_task.cancel()
                try:
                    await warm_task
                except asyncio.CancelledError:
                    pass
            if evict_task is not None:
                evict_task.cancel()
                try:
                    await evict_task
                except asyncio.CancelledError:
                    pass
            auth().close()
            await stop_file_reader()
            await stop_worker()
            await shutdown_doc_worker_pool()
            await close_file_sources_clients()
            await close_auth_http_clients()
