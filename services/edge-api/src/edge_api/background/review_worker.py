"""Background worker in the edge that writes claimed review edits into stored Office and text files.

Core owns the review state machine and applies edits to inline text/chart artifacts directly. For stored files (Word,
Excel, PowerPoint, and uploaded text files), core marks the review ``ready``; this worker claims it, applies the exact
edits to the stored bytes, saves the new bytes, and reports the outcome back to core.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx

from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import delete_artifact, read_artifact
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import review_apply_edits_isolated
from edge_api.office.office_xml import CannotEdit
from edge_api.uploads.extracting import parse_upload
from edge_api.uploads.limits import ALLOWED_EXTENSIONS
from edge_api.uploads.models import ParsedUpload
from edge_api.uploads.names import sanitize_filename
from edge_api.uploads.sections import _pack_chunks
from edge_api.uploads.storing import store_file_payload

log = logging.getLogger("conclave.edge.review_worker")
UNWRITABLE = "The changes couldn't be written into this file. Save it again in Office, upload it as a new version and try once more."

_wake_by_loop: dict[asyncio.AbstractEventLoop, asyncio.Event] = {}


def parse_review_file(filename: str, data: bytes, fallback_kind: str = "text") -> ParsedUpload:
    """Parse bytes with ``parse_upload`` for standard upload extensions, or pack UTF-8 text for HTML/SVG/Markdown."""
    ext = Path(filename or "").suffix.lower()
    if ext in ALLOWED_EXTENSIONS:
        return parse_upload(filename, data)
    text = data.decode("utf-8", errors="replace")
    sha = "sha256:" + hashlib.sha256(data).hexdigest()
    chunks = _pack_chunks(text, heading=sanitize_filename(filename))
    return ParsedUpload(
        name=sanitize_filename(filename),
        kind=fallback_kind or "text",
        page_count=None,
        meta={"raw_sha256": sha},
        chunks=chunks,
    )


def wake_review_worker() -> None:
    """Nudge active background worker loop(s) immediately when a file review is ready or reapplied."""
    for loop, ev in list(_wake_by_loop.items()):
        if not loop.is_closed():
            try:
                loop.call_soon_threadsafe(ev.set)
            except RuntimeError:
                pass


async def process_review_job(job: dict[str, Any]) -> dict[str, Any]:
    """Apply one claimed review job to its stored file and report back to core."""
    review_id = str(job["review_id"])
    attempt = int(job["attempt"])
    mode = str(job.get("render_mode") or "")
    edits = list(job.get("edits") or [])
    refused = list(job.get("refused") or [])
    comments = list(job.get("comments") or [])

    try:
        data = await read_artifact(str(job["uri"]))
        if mode in ("docx", "xlsx", "pptx"):
            new_bytes, outcomes = await review_apply_edits_isolated(
                mode,
                data,
                edits,
                comments,
                asked_by=str(job.get("requested_by_name") or job.get("requested_by") or "Someone"),
            )
            all_changes = outcomes + refused
        else:
            if b"\x00" in data:
                raise ValueError("This file looks damaged or binary and can't be edited as text.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise ValueError("This file isn't valid UTF-8 text and can't be edited here.") from exc
            if len(text) > 2_000_000:
                raise ValueError("This file is too large to apply comments to here.")
            applied_res = await svc.core(
                "POST",
                f"/v1/reviews/{review_id}/apply-text",
                json={"attempt": attempt, "content": text},
            )
            new_bytes = str(applied_res["content"]).encode("utf-8")
            all_changes = list(applied_res.get("changes") or [])
    except (CannotEdit, ValueError) as exc:
        return await _report_applied(
            review_id, {"attempt": attempt, "changes": refused, "error": str(exc)[:600]}
        )
    except DocWorkerError:
        raise
    except Upstream as exc:
        if exc.status == 409:
            return {"status": "cancelled", "artifact_id": None}
        if 400 <= exc.status < 500:
            return await _report_applied(
                review_id, {"attempt": attempt, "changes": refused, "error": str(exc.detail)[:600]}
            )
        raise
    except httpx.HTTPError:
        raise
    except Exception:
        log.exception("review %s: the changes could not be written into %s file", review_id, mode or "text")
        return await _report_applied(review_id, {"attempt": attempt, "changes": refused, "error": UNWRITABLE})

    if not any(c.get("status") == "applied" for c in all_changes):
        return await _report_applied(review_id, {"attempt": attempt, "changes": all_changes, "file": None})

    try:
        uri, file_payload, text_pending = await store_file_payload(
            space_id=str(job["space_id"]),
            epoch=int(job["epoch"]),
            filename=str(job["name"]),
            data=new_bytes,
            fallback_kind=mode or "text",
            inline_fallback=parse_review_file,
        )
        if mode == "chart":
            file_payload["kind"] = "chart"
    except ValueError as exc:
        return await _report_applied(
            review_id, {"attempt": attempt, "changes": all_changes, "error": str(exc)[:600]}
        )
    except DocWorkerError:
        raise

    try:
        res = await svc.core(
            "POST",
            f"/v1/reviews/{review_id}/applied",
            json={"attempt": attempt, "changes": all_changes, "file": file_payload},
        )
    except Upstream as exc:
        await delete_artifact(uri)
        if exc.status == 409:
            return {"status": "cancelled", "artifact_id": None}
        raise
    except BaseException:
        await delete_artifact(uri)
        raise
    if not res.get("artifact_id"):
        await delete_artifact(uri)
        return res
    if text_pending:
        wake_reader()
    return res


async def _report_applied(review_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        return await svc.core("POST", f"/v1/reviews/{review_id}/applied", json=payload)
    except Upstream as exc:
        if exc.status == 409:
            return {"status": "cancelled", "artifact_id": None}
        raise


async def drain_reviews_once(limit: int = 4) -> int:
    """Claim up to ``limit`` waiting file reviews from core and apply them. Returns how many were processed."""
    from conclave_edge_obs import suppress_tracing

    with suppress_tracing():
        jobs = await svc.core("POST", "/v1/reviews/claim", json={"limit": limit})
    if not jobs:
        return 0
    for job in jobs:
        try:
            await process_review_job(job)
        except Exception:
            log.exception("review worker failed for %s", job.get("review_id"))
    return len(jobs)


def start_review_worker() -> Callable[[], Awaitable[None]]:
    """Start the background loop in the running event loop; returns an async stop callback."""

    async def _noop() -> None:
        return None

    if os.environ.get("CONCLAVE_REVIEW_WORKER", "1") == "0":
        return _noop
    interval = float(os.environ.get("CONCLAVE_REVIEW_POLL_SECONDS", "1.5"))
    loop_obj = asyncio.get_running_loop()
    wake = asyncio.Event()
    stop = asyncio.Event()
    _wake_by_loop[loop_obj] = wake

    async def loop() -> None:
        base_wait = max(0.25, interval)
        max_wait = max(5.0, base_wait)
        idle_wait = base_wait
        while not stop.is_set():
            processed = 0
            try:
                processed = await drain_reviews_once()
            except (Upstream, httpx.HTTPError, OSError):
                pass
            except asyncio.CancelledError:
                return
            except Exception as exc:
                log.warning("review worker tick error: %s", exc)
            if processed > 0:
                idle_wait = base_wait
            if processed >= 4:
                continue
            wake.clear()
            wake_task = asyncio.create_task(wake.wait())
            stop_task = asyncio.create_task(stop.wait())
            try:
                done, _ = await asyncio.wait(
                    {wake_task, stop_task}, timeout=idle_wait, return_when=asyncio.FIRST_COMPLETED
                )
                if processed == 0:
                    idle_wait = base_wait if wake_task in done else min(idle_wait * 1.5, max_wait)
            finally:
                wake_task.cancel()
                stop_task.cancel()
                await asyncio.gather(wake_task, stop_task, return_exceptions=True)

    task = asyncio.create_task(loop(), name="conclave-review-worker")

    async def shutdown() -> None:
        _wake_by_loop.pop(loop_obj, None)
        stop.set()
        wake.set()
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    return shutdown
