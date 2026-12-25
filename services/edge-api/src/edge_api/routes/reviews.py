"""Document co-review: anchored comments, applying comments, Word tracked changes, direct edits, and message routing."""

from __future__ import annotations

import asyncio
import math
import re
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import docx_review, pptx_review, xlsx_review
from ..auth import current_user
from ..clients import delete_artifact
from ..deps import (
    _ART_ID_RE,
    _CMT_ID_RE,
    MAX_ATTACHED_ARTIFACTS,
    ArtifactId,
    ThinkingLevel,
    _launch_room_run,
    _space_for,
    svc,
)
from ..file_reader import wake_reader
from ..generated import store_file_payload
from ..office_xml import CannotEdit
from ..review_worker import parse_review_file, wake_review_worker
from .artifacts_files import _load_authorized_artifact_bytes

router = APIRouter()

_RVW_ID_RE = re.compile(r"^rvw_[a-z0-9]+$")
_MSG_ID_RE = re.compile(r"^msg_[a-z0-9]+$")
_TEXT_MODES = frozenset({"markdown", "html", "svg", "mermaid", "chart", "text", "csv", "json"})
_OFFICE_MODES = frozenset({"docx", "xlsx", "pptx"})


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


# ---------------------------------------------------------------- comments
class ArtifactCommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    anchor: dict = Field(default_factory=dict)
    reply_to: str | None = Field(default=None, max_length=120)


class ArtifactCommentPatchIn(BaseModel):
    status: Literal["open", "resolved"] | None = None
    body: str | None = Field(default=None, min_length=1, max_length=2000)


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/comments")
async def list_artifact_comments(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> list[dict]:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments",
        params={"viewer": user},
    )


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/comments", status_code=201)
async def create_artifact_comment(
    space_id: str,
    artifact_id: str,
    body: ArtifactCommentIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if body.reply_to is not None and not _CMT_ID_RE.match(body.reply_to):
        raise HTTPException(400, "invalid reply target")
    _check_anchor_shape(body.anchor)
    await _space_for(space_id, user)
    payload: dict = {"author": user, "body": body.body, "anchor": body.anchor}
    if body.reply_to:
        payload["reply_to"] = body.reply_to
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments",
        json=payload,
    )


@router.patch("/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}")
async def patch_artifact_comment(
    space_id: str,
    artifact_id: str,
    comment_id: str,
    body: ArtifactCommentPatchIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id) or not _CMT_ID_RE.match(comment_id):
        raise HTTPException(400, "invalid artifact or comment id")
    if (body.status is None) == (body.body is None):
        raise HTTPException(400, "send either a status or new text")
    await _space_for(space_id, user)
    payload: dict = {"actor": user}
    if body.status is not None:
        payload["status"] = body.status
    if body.body is not None:
        payload["body"] = body.body
    return await svc.core(
        "PATCH",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
        json=payload,
    )


@router.delete("/api/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}")
async def delete_artifact_comment(
    space_id: str,
    artifact_id: str,
    comment_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id) or not _CMT_ID_RE.match(comment_id):
        raise HTTPException(400, "invalid artifact or comment id")
    await _space_for(space_id, user)
    return await svc.core(
        "DELETE",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/comments/{comment_id}",
        params={"actor": user},
    )


# ---------------------------------------------------------------- Office blocks & tracked changes
@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/blocks")
async def artifact_blocks(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> dict:
    """List paragraphs (Word, PowerPoint) or cells (Excel) so the browser can match comments to places."""
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    mode = _infer_mode(art)
    try:
        if mode == "docx":
            return {"blocks": await asyncio.to_thread(docx_review.list_blocks, data), "partial": False}
        if mode == "xlsx":
            blocks, partial = await asyncio.to_thread(xlsx_review.list_blocks, data)
            return {"blocks": blocks, "partial": partial}
        if mode == "pptx":
            return {"blocks": await asyncio.to_thread(pptx_review.list_blocks, data), "partial": False}
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"blocks": [], "partial": False}


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes")
async def list_tracked_changes(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        return {"changes": [], "unsupported": 0}
    try:
        changes, unsupported = await asyncio.to_thread(docx_review.read_changes, data)
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"changes": changes, "unsupported": unsupported}


class SettleTrackedIn(BaseModel):
    decisions: dict[str, Literal["accept", "reject"]] = Field(default_factory=dict, max_length=2000)
    all: Literal["accept", "reject"] | None = None
    remove_comments: bool = False
    note: str = Field(default="", max_length=500)
    only_if_latest: bool = True


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/tracked-changes/settle", status_code=201)
async def settle_tracked_changes(
    space_id: str,
    artifact_id: str,
    body: SettleTrackedIn,
    user: str = Depends(current_user),
) -> dict:
    """Accept or reject tracked changes in a Word file and save the result as the next version."""
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if art["space_id"] != space_id:
        raise HTTPException(404, "no such artifact")
    if _infer_mode(art) != "docx":
        raise HTTPException(400, "tracked changes are only supported on Word documents")

    def decide(cid: str) -> bool | None:
        if body.all is not None:
            return body.all == "accept"
        choice = body.decisions.get(cid)
        return None if choice is None else choice == "accept"

    try:
        new_bytes, counts = await asyncio.to_thread(
            docx_review.settle_changes,
            data,
            accept=decide,
            remove_comments=body.remove_comments,
        )
    except CannotEdit as exc:
        raise HTTPException(400, str(exc)) from exc

    if counts["accepted"] == 0 and counts["rejected"] == 0:
        if body.all is not None and counts["unsupported"]:
            raise HTTPException(400, "The changes left in this document can only be accepted or rejected in Word.")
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
        left = f"{counts['unsupported']} tracked change{'s' if many else ''} can only be settled in Word"
        note = f"{note[:400]}. {left}"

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

    try:
        created = await svc.core(
            "POST",
            f"/v1/spaces/{space_id}/artifacts/{artifact_id}/versions",
            json={
                "uploaded_by": user,
                "uri": file_payload["uri"],
                "name": file_payload["name"],
                "kind": file_payload["kind"],
                "size_bytes": file_payload["size_bytes"],
                "page_count": file_payload["page_count"],
                "meta": file_payload["meta"],
                "chunks": file_payload["chunks"],
                "text_pending": text_pending,
                "notice": file_payload["notice"],
                "note": note[:500],
                "post_message": True,
                "only_if_latest": body.only_if_latest,
            },
        )
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return {"artifact": created, "counts": counts}


# ---------------------------------------------------------------- applying comments
class ApplyCommentsIn(BaseModel):
    comment_ids: list[str] = Field(min_length=1, max_length=25)
    comments_on: str | None = Field(default=None, max_length=120)
    instruction: str = Field(default="", max_length=4000)
    role: Literal["lead", "analyst", "researcher", "reviewer"] = "lead"
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/reviews", status_code=201)
async def apply_comments_review(
    space_id: str,
    artifact_id: str,
    body: ApplyCommentsIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    if any(not _CMT_ID_RE.match(cid) for cid in body.comment_ids):
        raise HTTPException(400, "invalid comment id")
    if body.comments_on is not None and not _ART_ID_RE.match(body.comments_on):
        raise HTTPException(400, "invalid source artifact id")
    await _space_for(space_id, user)
    detail = await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/detail",
        params={"viewer": user},
    )
    art = detail.get("artifact") or {}
    allowed = (
        await svc.policy_call(
            "POST", "/v1/flow-check", json={"label_ids": art.get("label_ids") or [], "readers": [user]}
        )
    )["allowed"]
    if not allowed:
        raise HTTPException(404, "no such artifact")
    mode = _infer_mode(art)
    payload: dict = {
        "actor": user,
        "comment_ids": body.comment_ids,
        "instruction": body.instruction,
        "role": body.role,
    }
    if body.comments_on:
        payload["comments_on"] = body.comments_on
    if body.model_id:
        payload["model_id"] = body.model_id
    if body.thinking_level:
        payload["thinking_level"] = body.thinking_level

    if art.get("inline_content") is None:
        _art, data, _fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
        if mode in _OFFICE_MODES:
            try:
                if mode == "docx":
                    blocks = await asyncio.to_thread(docx_review.list_blocks, data)
                    partial = False
                elif mode == "xlsx":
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
                    near: list[tuple[str, str]] = []
                    for c in cmts:
                        if c.get("comment_id") in wanted:
                            anc = c.get("anchor") or {}
                            if anc.get("kind") == "cell" and anc.get("sheet") and anc.get("range"):
                                near.append((str(anc["sheet"]), str(anc["range"])))
                    blocks, partial = await asyncio.to_thread(xlsx_review.list_blocks, data, near)
                else:
                    blocks = await asyncio.to_thread(pptx_review.list_blocks, data)
                    partial = False
            except CannotEdit as exc:
                raise HTTPException(400, str(exc)) from exc
            payload["blocks"] = [{"ref": b["ref"], "text": b["text"]} for b in blocks]
            payload["partial"] = partial
        elif mode in _TEXT_MODES:
            if b"\x00" in data:
                raise HTTPException(400, "This file looks damaged or binary and can't be edited as text.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError as exc:
                raise HTTPException(400, "This file isn't valid UTF-8 text and can't be edited here.") from exc
            if len(text) > 200_000:
                raise HTTPException(400, "This text file is too large to apply comments to here.")
            payload["content"] = text

    created = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/reviews", json=payload)
    wake_review_worker()
    return created


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/reviews")
async def list_artifact_reviews(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> list[dict]:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/reviews",
        params={"viewer": user},
    )


@router.get("/api/spaces/{space_id}/reviews/{review_id}")
async def get_artifact_review(
    space_id: str,
    review_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _RVW_ID_RE.match(review_id):
        raise HTTPException(400, "invalid review id")
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/reviews/{review_id}", params={"viewer": user})


@router.post("/api/spaces/{space_id}/reviews/{review_id}/cancel")
async def cancel_artifact_review(
    space_id: str,
    review_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _RVW_ID_RE.match(review_id):
        raise HTTPException(400, "invalid review id")
    await _space_for(space_id, user)
    return await svc.core("POST", f"/v1/spaces/{space_id}/reviews/{review_id}/cancel", json={"actor": user})


@router.post("/api/spaces/{space_id}/reviews/{review_id}/reapply")
async def reapply_artifact_review(
    space_id: str,
    review_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _RVW_ID_RE.match(review_id):
        raise HTTPException(400, "invalid review id")
    await _space_for(space_id, user)
    res = await svc.core("POST", f"/v1/spaces/{space_id}/reviews/{review_id}/reapply", json={"actor": user})
    wake_review_worker()
    return res


@router.get("/api/spaces/{space_id}/artifacts/{artifact_id}/source-documents")
async def list_source_documents(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> list[dict]:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/source-documents",
        params={"viewer": user},
    )


# ---------------------------------------------------------------- direct editing
class DirectEditIn(BaseModel):
    content: str = Field(min_length=1, max_length=200_000)
    title: str | None = Field(default=None, max_length=160)
    note: str = Field(default="", max_length=500)
    overwrite: bool = False


class CompareDraftIn(BaseModel):
    content: str = Field(max_length=200_000)


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/edits", status_code=201)
async def edit_artifact_directly(
    space_id: str,
    artifact_id: str,
    body: DirectEditIn,
    user: str = Depends(current_user),
) -> dict:
    """Save a person's direct edit to a Markdown, chart, HTML, SVG, or text document as the next version."""
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    sp = await _space_for(space_id, user)
    detail = await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/detail",
        params={"viewer": user},
    )
    art = detail.get("artifact") or {}
    allowed = (
        await svc.policy_call(
            "POST", "/v1/flow-check", json={"label_ids": art.get("label_ids") or [], "readers": [user]}
        )
    )["allowed"]
    if not allowed:
        raise HTTPException(404, "no such artifact")
    payload: dict = {
        "actor": user,
        "content": body.content,
        "note": body.note,
        "overwrite": body.overwrite,
    }
    if body.title is not None:
        payload["title"] = body.title

    if art.get("inline_content") is not None:
        return await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)

    # Stored text file (e.g. uploaded .md, .html, .csv, .json, .txt)
    data = body.content.encode("utf-8")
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
            data=data,
            fallback_kind=str(art.get("kind") or "text"),
            inline_fallback=parse_review_file,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    payload["file"] = file_payload
    try:
        res = await svc.core("POST", f"/v1/spaces/{space_id}/artifacts/{artifact_id}/edits", json=payload)
    except BaseException:
        await delete_artifact(uri)
        raise
    if text_pending:
        wake_reader()
    return res


@router.post("/api/spaces/{space_id}/artifacts/{artifact_id}/compare")
async def compare_artifact_draft(
    space_id: str,
    artifact_id: str,
    body: CompareDraftIn,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/artifacts/{artifact_id}/compare",
        json={"viewer": user, "content": body.content},
    )


# ---------------------------------------------------------------- people or the agent, and thread deep links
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


@router.post("/api/spaces/{space_id}/address")
async def address_message(
    space_id: str,
    body: AddressIn,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    payload: dict = {"author": user, "text": body.text, "to": body.to}
    if body.role is not None:
        payload["role"] = body.role
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    if body.artifact_ids:
        payload["artifact_ids"] = list(body.artifact_ids)
    return await svc.core("POST", f"/v1/spaces/{space_id}/address", json=payload)


@router.post("/api/spaces/{space_id}/send", status_code=201)
async def send_message(
    space_id: str,
    body: SendIn,
    user: str = Depends(current_user),
) -> dict:
    """Send a message to people or ask the agent — core decides, so a message to people never starts a run."""
    await _space_for(space_id, user)
    addr_payload: dict = {"author": user, "text": body.text, "to": body.to}
    if body.role is not None:
        addr_payload["role"] = body.role
    if body.thread_root_id:
        addr_payload["thread_root_id"] = body.thread_root_id
    if body.artifact_ids:
        addr_payload["artifact_ids"] = list(body.artifact_ids)
    decision = await svc.core("POST", f"/v1/spaces/{space_id}/address", json=addr_payload)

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
        )
        return {
            "to": "agent",
            "role": decision.get("role") or "lead",
            "mentions": decision.get("mentions") or [],
            "run": run,
        }

    # Message to people: never launches an agent run. Core resolves artifact_ids and enforces labels/epoch.
    msg_payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.artifact_ids:
        msg_payload["artifact_ids"] = list(body.artifact_ids)
    if body.thread_root_id:
        msg_payload["thread_root_id"] = body.thread_root_id
    created = await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=msg_payload)
    return {
        "to": "people",
        "role": None,
        "mentions": decision.get("mentions") or [],
        "message": created,
    }


@router.get("/api/spaces/{space_id}/messages/{message_id}")
async def get_single_message(
    space_id: str,
    message_id: str,
    user: str = Depends(current_user),
) -> dict:
    """Fetch one message (root or thread reply) for deep links, enforcing room membership, epoch and labels."""
    if not _MSG_ID_RE.match(message_id):
        raise HTTPException(400, "invalid message id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/messages/{quote(message_id, safe='')}",
        params={"viewer": user},
    )
