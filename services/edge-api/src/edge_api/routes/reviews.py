"""Document co-review: anchored comments, applying comments, Word tracked changes, direct edits, and message routing."""

from __future__ import annotations

import math
import re
import time
from collections import OrderedDict
from datetime import UTC, datetime
from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from edge_api.auth import current_user
from edge_api.clients import OutsideStorageError, Upstream, delete_artifact, read_artifact
from edge_api.deps import (
    _ART_ID_RE,
    _CMT_ID_RE,
    MAX_ATTACHED_ARTIFACTS,
    ArtifactId,
    ThinkingLevel,
    _launch_room_run,
    _space_for,
    svc,
)
from edge_api.doc_worker import (
    DocWorkerError,
    docx_read_changes_isolated,
    docx_settle_changes_isolated,
    review_list_blocks_isolated,
)
from edge_api.file_reader import wake_reader
from edge_api.generated import store_file_payload
from edge_api.office_xml import CannotEdit
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.review_worker import parse_review_file, wake_review_worker
from edge_api.routes.artifacts_files import _authorized_artifact, _load_authorized_artifact_bytes

router = APIRouter()

_REVIEW_PARSE_CACHE_MAX = 256
_REVIEW_PARSE_CACHE_MAX_BYTES = 32 * 1024 * 1024
_REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024
_REVIEW_PARSE_CACHE_TTL_SECONDS = 15 * 60.0
_REVIEW_PARSE_CACHE: OrderedDict[tuple[Any, ...], tuple[float, int, Any]] = OrderedDict()
_REVIEW_PARSE_CACHE_BYTES = 0


def _estimate_review_cache_bytes(value: Any) -> int:
    """Fast bounded estimate of in-memory footprint for parsed review payloads."""
    total = 0
    stack: list[Any] = [value]
    while stack:
        cur = stack.pop()
        if isinstance(cur, str):
            total += 48 + len(cur) * 2
        elif isinstance(cur, bytes):
            total += 33 + len(cur)
        elif isinstance(cur, dict):
            total += 240 + 48 * len(cur)
            for k, v in cur.items():
                stack.append(k)
                stack.append(v)
        elif isinstance(cur, (list, tuple)):
            total += 64 + 8 * len(cur)
            stack.extend(cur)
        else:
            total += 32
        if total > _REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES:
            return total
    return total


def _review_cache_get(key: tuple[Any, ...]) -> Any | None:
    global _REVIEW_PARSE_CACHE_BYTES
    hit = _REVIEW_PARSE_CACHE.get(key)
    if hit is None:
        return None
    expires_at, size_bytes, value = hit
    if time.monotonic() >= expires_at:
        _REVIEW_PARSE_CACHE.pop(key, None)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - size_bytes)
        return None
    _REVIEW_PARSE_CACHE.move_to_end(key)
    return value


def _review_cache_put(key: tuple[Any, ...], value: Any) -> None:
    global _REVIEW_PARSE_CACHE_BYTES
    size_bytes = _estimate_review_cache_bytes(value)
    if size_bytes > _REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES:
        return
    now = time.monotonic()
    for expired_key in [k for k, (exp, _, _) in _REVIEW_PARSE_CACHE.items() if now >= exp]:
        _, old_sz, _ = _REVIEW_PARSE_CACHE.pop(expired_key)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - old_sz)
    prev = _REVIEW_PARSE_CACHE.pop(key, None)
    if prev is not None:
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - prev[1])
    _REVIEW_PARSE_CACHE[key] = (now + _REVIEW_PARSE_CACHE_TTL_SECONDS, size_bytes, value)
    _REVIEW_PARSE_CACHE_BYTES += size_bytes
    _REVIEW_PARSE_CACHE.move_to_end(key)
    while (
        len(_REVIEW_PARSE_CACHE) > _REVIEW_PARSE_CACHE_MAX
        or _REVIEW_PARSE_CACHE_BYTES > _REVIEW_PARSE_CACHE_MAX_BYTES
    ) and _REVIEW_PARSE_CACHE:
        _, (_, evicted_sz, _) = _REVIEW_PARSE_CACHE.popitem(last=False)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - evicted_sz)


def clear_review_parse_cache() -> None:
    global _REVIEW_PARSE_CACHE_BYTES
    _REVIEW_PARSE_CACHE.clear()
    _REVIEW_PARSE_CACHE_BYTES = 0


_RVW_ID_RE = re.compile(r"^rvw_[a-z0-9]+$")
_MSG_ID_RE = re.compile(r"^msg_[a-z0-9]+$")
_TEXT_MODES = frozenset({"markdown", "html", "svg", "mermaid", "chart", "text", "csv", "json"})
_OFFICE_MODES = frozenset({"docx", "xlsx", "pptx"})

_ART_CHK = {"artifact_id": (_ART_ID_RE, 400, "invalid artifact id")}
_ART_CMT_CHK = {**_ART_CHK, "comment_id": (_CMT_ID_RE, 400, "invalid artifact or comment id")}
_RVW_CHK = {"review_id": (_RVW_ID_RE, 400, "invalid review id")}
_MSG_CHK = {"message_id": (_MSG_ID_RE, 400, "invalid message id")}


def _check_anchor_shape(anchor: dict) -> None:
    if len(anchor) > 16 or any(
        not isinstance(k, str)
        or len(k) > 64
        or not isinstance(v, (str, int, float, bool, type(None)))
        or (isinstance(v, str) and len(v) > 1000)
        or (isinstance(v, float) and not math.isfinite(v))
        for k, v in anchor.items()
    ):
        raise HTTPException(400, "comment anchor must be a flat map of scalar values")


def _infer_mode(art: dict) -> str:
    explicit = str(art.get("render_mode") or "").lower()
    if explicit and explicit != "file":
        return explicit
    name = str(art.get("name") or "").lower()
    kind = str(art.get("kind") or "").lower()
    if kind in _TEXT_MODES | _OFFICE_MODES:
        return kind
    for ext, mode in (
        (".docx", "docx"),
        (".xlsx", "xlsx"),
        (".pptx", "pptx"),
        (".potx", "pptx"),
        (".md", "markdown"),
        (".markdown", "markdown"),
        (".html", "html"),
        (".htm", "html"),
        (".svg", "svg"),
        (".mmd", "mermaid"),
        (".mermaid", "mermaid"),
        (".chart.json", "chart"),
        (".csv", "csv"),
        (".json", "json"),
        (".txt", "text"),
    ):
        if name.endswith(ext):
            return mode
    return "file"


class ArtifactCommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    anchor: dict = Field(default_factory=dict)
    reply_to: str | None = Field(default=None, max_length=120)


class ArtifactCommentPatchIn(BaseModel):
    status: Literal["open", "resolved"] | None = None
    body: str | None = Field(default=None, min_length=1, max_length=2000)


class SettleTrackedIn(BaseModel):
    decisions: dict[str, Literal["accept", "reject"]] = Field(default_factory=dict, max_length=2000)
    all: Literal["accept", "reject"] | None = None
    remove_comments: bool = False
    note: str = Field(default="", max_length=500)
    only_if_latest: bool = True


class ApplyCommentsIn(BaseModel):
    comment_ids: list[str] = Field(min_length=1, max_length=25)
    comments_on: str | None = Field(default=None, max_length=120)
    instruction: str = Field(default="", max_length=4000)
    role: Literal["lead", "analyst", "researcher", "reviewer"] = "lead"
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None


class DirectEditIn(BaseModel):
    content: str = Field(min_length=1, max_length=200_000)
    title: str | None = Field(default=None, max_length=160)
    note: str = Field(default="", max_length=500)
    overwrite: bool = False


class CompareDraftIn(BaseModel):
    content: str = Field(max_length=200_000)


class AddressIn(BaseModel):
    text: str = Field(default="", max_length=16_500)
    to: Literal["people", "agent"] = "people"
    role: Literal["lead", "analyst", "researcher", "reviewer"] | None = None
    thread_root_id: str | None = Field(default=None, max_length=120)
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)


class SendIn(BaseModel):
    text: str = Field(min_length=1, max_length=16_500)
    to: Literal["people", "agent"] = "people"
    role: Literal["lead", "analyst", "researcher", "reviewer"] | None = None
    thread_root_id: str | None = Field(default=None, max_length=120)
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    check_answer: bool = False
    can_ask: bool = False


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/comments",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "DELETE",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
            guard="space",
            id_checks=_ART_CMT_CHK,
            user_key="actor",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/reviews",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/reviews/{review_id}",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/reviews/{review_id}/cancel",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/reviews/{review_id}/reapply",
            guard="space",
            id_checks=_RVW_CHK,
            user_key="actor",
            after=lambda _res: wake_review_worker(),
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/source-documents",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/artifacts/{artifact_id}/compare",
            guard="space",
            id_checks=_ART_CHK,
            body=CompareDraftIn,
            user_key="viewer",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages/{message_id}",
            guard="space",
            id_checks=_MSG_CHK,
            user_key="viewer",
        ),
    ],
)


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/comments", status_code=201)
async def create_artifact_comment(
    space_id: str, artifact_id: str, body: ArtifactCommentIn, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if body.reply_to is not None and not _CMT_ID_RE.fullmatch(body.reply_to):
        raise HTTPException(400, "invalid reply target")
    _check_anchor_shape(body.anchor)
    await _space_for(space_id, user)
    payload: dict = {"author": user, "body": body.body, "anchor": body.anchor}
    if body.reply_to:
        payload["reply_to"] = body.reply_to
    return await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments", json=payload)


@router.patch("/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}")
async def patch_artifact_comment(
    space_id: str,
    artifact_id: str,
    comment_id: str,
    body: ArtifactCommentPatchIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id) or not _CMT_ID_RE.fullmatch(comment_id):
        raise HTTPException(400, "invalid artifact or comment id")
    if (body.status is None) == (body.body is None):
        raise HTTPException(400, "send either a status or new text")
    await _space_for(space_id, user)
    return await svc.core(
        "PATCH",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
        json={"actor": user, **body.model_dump(exclude_none=True)},
    )


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/blocks")
async def artifact_blocks(space_id: str, artifact_id: str, user: str = Depends(current_user)) -> dict:
    """List paragraphs (Word, PowerPoint) or cells (Excel) so the browser can match comments to places."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, inline_data, _fname, _media = await _authorized_artifact(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    mode = _infer_mode(art)
    if mode not in _OFFICE_MODES:
        return {"blocks": [], "partial": False}
    cache_key = (artifact_id, "blocks", (mode, art.get("uri") or ""))
    cached = _review_cache_get(cache_key)
    if cached is not None:
        return {"blocks": cached[0], "partial": cached[1]}
    data = inline_data
    if data is None:
        try:
            data = await read_artifact(art["uri"])
        except OutsideStorageError as exc:
            raise HTTPException(404, "artifact content unavailable") from exc
    try:
        blocks, partial = await review_list_blocks_isolated(mode, data)
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This file couldn't be read right now. Please try again.") from exc
    _review_cache_put(cache_key, (blocks, partial))
    return {"blocks": blocks, "partial": partial}


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes")
async def list_tracked_changes(space_id: str, artifact_id: str, user: str = Depends(current_user)) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, inline_data, _fname, _media = await _authorized_artifact(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        return {"changes": [], "unsupported": 0}
    cache_key = (artifact_id, "tracked_changes", art.get("uri") or "")
    cached = _review_cache_get(cache_key)
    if cached is not None:
        return {"changes": cached[0], "unsupported": cached[1]}
    data = inline_data
    if data is None:
        try:
            data = await read_artifact(art["uri"])
        except OutsideStorageError as exc:
            raise HTTPException(404, "artifact content unavailable") from exc
    try:
        changes, unsupported = await docx_read_changes_isolated(data)
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be read right now. Please try again.") from exc
    _review_cache_put(cache_key, (changes, unsupported))
    return {"changes": changes, "unsupported": unsupported}


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes/settle", status_code=201)
async def settle_tracked_changes(
    space_id: str, artifact_id: str, body: SettleTrackedIn, user: str = Depends(current_user)
) -> dict:
    """Accept or reject tracked changes in a Word file and save the result as the next version."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        raise HTTPException(400, "tracked changes are only supported on Word documents")

    try:
        new_bytes, counts = await docx_settle_changes_isolated(
            data,
            decisions=dict(body.decisions),
            all_choice=body.all,
            remove_comments=body.remove_comments,
        )
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be updated right now. Please try again.") from exc

    if counts["accepted"] == 0 and counts["rejected"] == 0:
        if body.all is not None and counts["unsupported"]:
            raise HTTPException(
                400, "The changes left in this document can only be accepted or rejected in Word."
            )
        raise HTTPException(400, "No tracked changes were selected.")

    note = body.note.strip()
    if not note:
        parts = []
        if counts["accepted"]:
            parts.append(f"Accepted {counts['accepted']}")
        if counts["rejected"]:
            parts.append(f"rejected {counts['rejected']}")
        total = counts["accepted"] + counts["rejected"]
        note = f"{', '.join(parts)} tracked change{'s' if total != 1 else ''}"
    if counts["unsupported"]:
        many = counts["unsupported"] != 1
        note = f"{note[:400]}. {counts['unsupported']} tracked change{'s' if many else ''} can only be settled in Word"

    store_epoch = (
        min(int(sp["current_epoch"]), int(art.get("epoch", sp["current_epoch"])))
        if sp.get("kind") == "private"
        else int(sp["current_epoch"])
    )
    try:
        uri, file_payload, text_pending = await store_file_payload(
            space_id=space_id,
            epoch=store_epoch,
            filename=str(art["name"]),
            data=new_bytes,
            fallback_kind="docx",
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be saved right now. Please try again.") from exc

    try:
        created = await svc.core(
            "POST",
            f"/v1/spaces/{space_id}/artifacts/{artifact_id}/versions",
            json={
                "uploaded_by": user,
                **{
                    k: file_payload[k]
                    for k in ("uri", "name", "kind", "size_bytes", "page_count", "meta", "chunks", "notice")
                },
                "text_pending": text_pending,
                "note": note[:500],
                "post_message": True,
                "only_if_latest": body.only_if_latest,
                "source": "tracked_changes",
            },
        )
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return {"artifact": created, "counts": counts}


async def _detail_with_flow_check(space_id: str, artifact_id: str, user: str) -> tuple[dict, dict]:
    detail = await svc.core(
        "GET", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/detail", params={"viewer": user}
    )
    art = detail.get("artifact") or {}
    label_ids = art.get("label_ids") or []
    allowed = (
        True
        if not label_ids
        else (
            await svc.policy_call("POST", "/v1/flow-check", json={"label_ids": label_ids, "readers": [user]})
        )["allowed"]
    )
    if not allowed:
        raise HTTPException(404, "no such artifact")
    return detail, art


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/reviews", status_code=201)
async def apply_comments_review(
    space_id: str, artifact_id: str, body: ApplyCommentsIn, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if any(not _CMT_ID_RE.fullmatch(cid) for cid in body.comment_ids):
        raise HTTPException(400, "invalid comment id")
    if body.comments_on is not None and not _ART_ID_RE.fullmatch(body.comments_on):
        raise HTTPException(400, "invalid source artifact id")
    await _space_for(space_id, user)
    detail, art = await _detail_with_flow_check(space_id, artifact_id, user)
    mode = _infer_mode(art)
    payload: dict = {"actor": user, **body.model_dump(exclude_none=True)}
    if payload.get("model_id") or payload.get("thinking_level"):
        from edge_api.routes.features import effective_features_for

        if not (await effective_features_for(user, space_id=space_id)).get("model_picker", True):
            payload.pop("model_id", None)
            payload.pop("thinking_level", None)
    if not payload.get("model_id"):
        payload.pop("model_id", None)

    if art.get("inline_content") is None:
        _art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
        if mode in _OFFICE_MODES:
            near: list[tuple[str, str]] | None = None
            if mode == "xlsx":
                comment_source = body.comments_on or artifact_id
                cmts = (
                    detail.get("comments") or []
                    if comment_source == artifact_id
                    else await svc.core(
                        "GET",
                        f"/v1/spaces/{space_id}/artifacts/{comment_source}/comments",
                        params={"viewer": user},
                    )
                )
                wanted = set(body.comment_ids)
                near = [
                    (str(anc["sheet"]), str(anc["range"]))
                    for c in cmts
                    if c.get("comment_id") in wanted
                    and (anc := c.get("anchor") or {}).get("kind") == "cell"
                    and anc.get("sheet")
                    and anc.get("range")
                ]
            try:
                blocks, partial = await review_list_blocks_isolated(mode, data, near)
            except CannotEdit as exc:
                raise HTTPException(400, str(exc)) from exc
            except DocWorkerError as exc:
                raise HTTPException(503, "This file couldn't be read right now. Please try again.") from exc
            payload["blocks"] = [{"ref": b["ref"], "text": b["text"]} for b in blocks]
            payload["partial"] = partial
        elif mode in _TEXT_MODES:
            if b"\x00" in data:
                raise HTTPException(400, "This file looks damaged or binary and can't be edited as text.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise HTTPException(
                    400, "This file isn't valid UTF-8 text and can't be edited here."
                ) from exc
            if len(text) > 200_000:
                raise HTTPException(400, "This text file is too large to apply comments to here.")
            payload["content"] = text

    created = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/reviews", json=payload)
    wake_review_worker()
    return created


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/edits", status_code=201)
async def edit_artifact_directly(
    space_id: str, artifact_id: str, body: DirectEditIn, user: str = Depends(current_user)
) -> dict:
    """Save a person's direct edit to a Markdown, chart, HTML, SVG, or text document as the next version."""
    if not _ART_ID_RE.fullmatch(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    _detail, art = await _detail_with_flow_check(space_id, artifact_id, user)
    payload: dict = {"actor": user, **body.model_dump(exclude_none=True)}
    if payload.get("model_id") or payload.get("thinking_level"):
        from edge_api.routes.features import effective_features_for

        if not (await effective_features_for(user, space_id=space_id)).get("model_picker", True):
            payload.pop("model_id", None)
            payload.pop("thinking_level", None)
    if not payload.get("model_id"):
        payload.pop("model_id", None)
    if art.get("inline_content") is not None:
        return await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)

    store_epoch = (
        min(int(sp["current_epoch"]), int(art.get("epoch", sp["current_epoch"])))
        if sp.get("kind") == "private"
        else int(sp["current_epoch"])
    )
    try:
        uri, file_payload, text_pending = await store_file_payload(
            space_id=space_id,
            epoch=store_epoch,
            filename=str(art["name"]),
            data=body.content.encode("utf-8"),
            fallback_kind=str(art.get("kind") or "text"),
            inline_fallback=parse_review_file,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This document couldn't be saved right now. Please try again.") from exc
    payload["file"] = file_payload
    try:
        res = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return res


def _address_payload(user: str, body: AddressIn | SendIn) -> dict:
    payload: dict = {"author": user, "text": body.text, "to": body.to}
    if body.role is not None:
        payload["role"] = body.role
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    if body.artifact_ids:
        payload["artifact_ids"] = list(body.artifact_ids)
    return payload


@router.post("/api/spaces/{space_id}/address")
async def address_message(space_id: str, body: AddressIn, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    return await svc.core("POST", f"/v1/spaces/{space_id}/address", json=_address_payload(user, body))


@router.post("/api/spaces/{space_id}/send", status_code=201)
async def send_message(space_id: str, body: SendIn, user: str = Depends(current_user)) -> dict:
    """Send a message to people or ask the agent — core decides, so a message to people never starts a run."""
    sp = await _space_for(space_id, user)
    decision = await svc.core("POST", f"/v1/spaces/{space_id}/address", json=_address_payload(user, body))

    if decision["to"] == "agent":
        run = await _launch_room_run(
            space_id,
            user,
            prompt=body.text,
            display_prompt=body.text,
            role=decision.get("role") or "lead",
            thread_root_id=body.thread_root_id,
            artifact_ids=body.artifact_ids,
            model_id=body.model_id,
            thinking_level=body.thinking_level,
            check_answer=body.check_answer,
            can_ask=body.can_ask,
            space=sp,
        )
        return {
            "to": "agent",
            "role": decision.get("role") or "lead",
            "mentions": decision.get("mentions") or [],
            "run": run,
        }

    msg_payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.artifact_ids:
        msg_payload["artifact_ids"] = list(body.artifact_ids)
    if body.thread_root_id:
        msg_payload["thread_root_id"] = body.thread_root_id
    created = await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=msg_payload)
    try:
        msg = await svc.core(
            "GET",
            f"/v1/spaces/{space_id}/messages/{created['message_id']}",
            params={"viewer": user},
            timeout=5.0,
        )
    except (Upstream, httpx.HTTPError, OSError):
        body_out: dict = dict(msg_payload["body"])
        if body.artifact_ids:
            body_out["attachments"] = list(body.artifact_ids)
        msg = {
            **created,
            "space_id": space_id,
            "author": user,
            "kind": "chat",
            "body": body_out,
            "task_id": None,
            "thread_root_id": body.thread_root_id,
            "created_at": datetime.now(UTC).isoformat(),
        }
    return {"to": "people", "role": None, "mentions": decision.get("mentions") or [], "message": msg}
