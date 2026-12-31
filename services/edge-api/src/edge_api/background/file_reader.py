"""Background file text reader: claims queued uploads from core, streams text out in bounded memory, posts batches.

Files are stored first so uploading hundreds of large documents never blocks an HTTP request. This loop wakes right away
when an upload arrives (and polls gently for files queued by another edge instance or a "read again" click). If a file
proves corrupt or malicious, core marks it failed and tells us whether to delete its stored bytes.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any

from edge_api.clients.artifact_storage import artifact_file_path, delete_artifact
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.document_worker.streaming import extract_file_streaming_isolated
from edge_api.uploads.limits import MAX_SECTIONS

log = logging.getLogger("conclave.edge.file_reader")

READER_CONCURRENCY = int(os.environ.get("CONCLAVE_FILE_READER_CONCURRENCY", "2"))
IDLE_POLL_SECONDS = float(os.environ.get("CONCLAVE_FILE_READER_POLL", "1.5"))

_active_by_loop: dict[asyncio.AbstractEventLoop, tuple[asyncio.Event, asyncio.Event, list[asyncio.Task]]] = {}


def wake_reader() -> None:
    """Nudge all active background readers immediately after a file is queued."""
    for loop, (wake_ev, _stop_ev, _tasks) in list(_active_by_loop.items()):
        if not loop.is_closed():
            try:
                loop.call_soon_threadsafe(wake_ev.set)
            except RuntimeError:
                pass


class _ClaimLostError(Exception):
    pass


async def _read_and_store_text(info, artifact_id, claim, uri, name, kind, _send_batch) -> bool:
    if "ocr_enabled" in info:
        ocr_enabled = bool(info["ocr_enabled"])
    else:
        ocr_enabled = False
        try:
            from edge_api.routes.features import effective_features_for

            uploader = info.get("uploaded_by")
            if uploader:
                feats = await effective_features_for(str(uploader), space_id=info.get("space_id"))
                ocr_enabled = bool(feats.get("ocr_scans", True))
        except Exception:
            log.warning("could not resolve ocr_scans flag for %s; failing closed", artifact_id)
            ocr_enabled = False

    try:
        async with artifact_file_path(uri) as path:
            summary = await extract_file_streaming_isolated(
                path,
                name,
                kind=kind or None,
                on_batch=_send_batch,
                batch_size=50,
                max_sections=MAX_SECTIONS,
                leave_scans=not ocr_enabled,
            )
        fin = await svc.core(
            "POST",
            f"/v1/file-text/{artifact_id}/finish",
            json={
                "claim": claim,
                "page_count": summary.page_count,
                "meta": summary.meta,
                "notice": summary.notice,
            },
        )
        if isinstance(fin, dict) and fin.get("delete_bytes"):
            await delete_artifact(uri)
    except _ClaimLostError:
        log.debug("lost claim on %s while reading; stopping", artifact_id)
    except ValueError as exc:
        res = await _safe_fail(artifact_id, claim, str(exc)[:380], retry=False, discard=True)
        if res and res.get("delete_bytes"):
            await delete_artifact(uri)
    except Exception as exc:
        log.warning("transient error reading %s (%s): %s", artifact_id, name, exc)
        await _safe_fail(
            artifact_id,
            claim,
            "Temporary problem reading this file from storage. Try reading it again.",
            retry=True,
            discard=False,
        )
    return True


async def process_one_file() -> bool:
    """Claim and read one waiting file from core. Returns ``True`` if a file was claimed."""
    from conclave_edge_obs import suppress_tracing

    try:
        with suppress_tracing():
            claimed = await svc.core("POST", "/v1/file-text/claim", json={})
    except Upstream as exc:
        log.debug("file-text claim skipped (%s): %s", exc.status, exc.detail)
        return False
    except Exception as exc:
        log.debug("file-text claim failed: %s", exc)
        return False

    info = (claimed or {}).get("file") if isinstance(claimed, dict) else None
    if not info:
        return False

    artifact_id = str(info["artifact_id"])
    claim = str(info["claim"])
    uri = str(info.get("uri") or "")
    name = str(info.get("name") or "file")
    kind = str(info.get("kind") or "")

    if not uri:
        await _safe_fail(
            artifact_id, claim, "This file's bytes are missing from storage.", retry=False, discard=False
        )
        return True

    async def _send_batch(
        from_ord: int, sections: list[dict[str, Any]], pages_read: int, layouts: list[dict[str, Any]]
    ) -> None:
        try:
            await svc.core(
                "POST",
                f"/v1/file-text/{artifact_id}/sections",
                json={
                    "claim": claim,
                    "from_ord": from_ord,
                    "sections": sections,
                    "pages_read": pages_read,
                    "layouts": layouts,
                },
            )
        except Upstream as exc:
            if exc.status == 409:
                raise _ClaimLostError() from exc
            raise

    return await _read_and_store_text(info, artifact_id, claim, uri, name, kind, _send_batch)


async def _safe_fail(
    artifact_id: str, claim: str, error: str, *, retry: bool, discard: bool
) -> dict[str, Any] | None:
    try:
        return await svc.core(
            "POST",
            f"/v1/file-text/{artifact_id}/fail",
            json={"claim": claim, "error": error, "retry": retry, "discard": discard},
        )
    except Exception as exc:
        log.debug("could not report failure for %s: %s", artifact_id, exc)
        return None


async def drain_pending_files(limit: int = 100) -> int:
    """Process up to ``limit`` waiting files synchronously (useful in tests)."""
    done = 0
    while done < limit and await process_one_file():
        done += 1
    return done


async def _reader_loop(worker_idx: int, wake_ev: asyncio.Event, stop_ev: asyncio.Event) -> None:
    base_wait = max(0.25, IDLE_POLL_SECONDS)
    max_wait = max(5.0, base_wait)
    idle_wait = base_wait
    while not stop_ev.is_set():
        did_work = False
        try:
            did_work = await process_one_file()
        except asyncio.CancelledError:
            return
        except Exception:
            log.exception("file reader worker %d crashed on iteration", worker_idx)
        if did_work:
            idle_wait = base_wait
            continue
        wake_ev.clear()
        wake_task = asyncio.create_task(wake_ev.wait())
        stop_task = asyncio.create_task(stop_ev.wait())
        try:
            done, _ = await asyncio.wait(
                {wake_task, stop_task}, timeout=idle_wait, return_when=asyncio.FIRST_COMPLETED
            )
            idle_wait = base_wait if wake_task in done else min(idle_wait * 1.5, max_wait)
        finally:
            for t in (wake_task, stop_task):
                if not t.done():
                    t.cancel()
            await asyncio.gather(wake_task, stop_task, return_exceptions=True)


def start_file_reader() -> None:
    if os.environ.get("CONCLAVE_DISABLE_FILE_READER") == "1":
        return
    loop = asyncio.get_running_loop()
    if loop in _active_by_loop:
        return
    wake_ev = asyncio.Event()
    stop_ev = asyncio.Event()
    count = max(1, min(READER_CONCURRENCY, 4))
    tasks = [
        asyncio.create_task(_reader_loop(i, wake_ev, stop_ev), name=f"conclave-file-reader-{i}")
        for i in range(count)
    ]
    _active_by_loop[loop] = (wake_ev, stop_ev, tasks)


async def stop_file_reader() -> None:
    loop = asyncio.get_running_loop()
    entry = _active_by_loop.pop(loop, None)
    if entry is None:
        return
    wake_ev, stop_ev, tasks = entry
    stop_ev.set()
    wake_ev.set()
    for t in tasks:
        t.cancel()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
