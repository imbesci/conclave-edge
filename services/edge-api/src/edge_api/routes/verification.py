"""Verified answers, room settings, send-gate checks, workbook formula checks, desk approvals, bad citations, and model quality."""

from __future__ import annotations

import asyncio
import hashlib
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import current_user
from ..deps import _ART_ID_RE, _SAFE_ID_RE, _space_for, svc
from ..uploads import _PARSE_UPLOAD_SEM
from ..workbook_check import analyze_workbook
from .artifacts_files import _load_authorized_artifact_bytes

router = APIRouter()

GatedKind = Literal["approval", "release"]
SubjectKind = Literal["message", "artifact"]
VerificationMode = Literal["off", "on", "required"]

_ALLOWED_EVIDENCE_SERVERS = frozenset({"store1", "docs", "room_files", "memory", "crm", "sandbox", "artifacts"})


class SettingBody(BaseModel):
    mode: VerificationMode


class AcceptClaimBody(BaseModel):
    n: int = Field(ge=1, le=1000)
    reason: str = Field(min_length=3, max_length=1000)


class DeskApprovalBody(BaseModel):
    subject_kind: SubjectKind
    subject_id: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=500)


class EvidenceRefBody(BaseModel):
    server: str = Field(min_length=1, max_length=40)
    object_ref: str = Field(min_length=1, max_length=300)
    task_id: str | None = Field(default=None, max_length=120)
    artifact_id: str | None = Field(default=None, max_length=120)
    page: int | None = Field(default=None, ge=1)
    sheet: str | None = Field(default=None, max_length=200)
    cell: str | None = Field(default=None, max_length=60)
    quote: str = Field(default="", max_length=600)


class CitationReportBody(BaseModel):
    message_id: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=3, max_length=1000)
    claim_n: int | None = Field(default=None, ge=1, le=1000)
    evidence: EvidenceRefBody | None = None


def _check_id(value: str, label: str = "id") -> str:
    if not value or len(value) > 120 or "\x00" in value or not _SAFE_ID_RE.match(value):
        raise HTTPException(400, f"invalid {label}")
    return value


# ---------------------------------------------------------------- answers


@router.get("/api/spaces/{space_id}/verification")
async def space_verification(
    space_id: str,
    message_ids: str,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    ids = [i for i in message_ids.split(",") if i]
    if not ids:
        return {"messages": {}}
    if len(ids) > 100 or any(len(i) > 120 or "\x00" in i for i in ids):
        raise HTTPException(400, "ask for at most 100 answers at a time")
    return await svc.core(
        "GET",
        f"/v1/spaces/{quote(space_id, safe='')}/verification",
        params={"viewer": user, "message_ids": ",".join(ids)},
    )


@router.get("/api/messages/{message_id}/verification")
async def get_message_verification(
    message_id: str,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_id(message_id, "message id")
    return await svc.core(
        "GET",
        f"/v1/messages/{quote(mid, safe='')}/verification",
        params={"viewer": user},
    )


@router.post("/api/messages/{message_id}/verification", status_code=202)
async def start_message_verification(
    message_id: str,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_id(message_id, "message id")
    return await svc.core(
        "POST",
        f"/v1/messages/{quote(mid, safe='')}/verification",
        json={"principal_id": user},
    )


# ---------------------------------------------------------------- room settings


@router.get("/api/spaces/{space_id}/verification-setting")
async def get_room_verification_setting(
    space_id: str,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{quote(space_id, safe='')}/verification-setting",
        params={"viewer": user},
    )


@router.put("/api/spaces/{space_id}/verification-setting")
async def set_room_verification_setting(
    space_id: str,
    body: SettingBody,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "PUT",
        f"/v1/spaces/{quote(space_id, safe='')}/verification-setting",
        json={"principal_id": user, "mode": body.mode},
    )


# ---------------------------------------------------------------- before anything goes out


@router.get("/api/send-checks/{kind}/{subject_id}")
async def get_send_check(
    kind: GatedKind,
    subject_id: str,
    user: str = Depends(current_user),
) -> dict:
    sid = _check_id(subject_id, f"{kind} id")
    return await svc.core(
        "GET",
        f"/v1/send-checks/{kind}/{quote(sid, safe='')}",
        params={"viewer": user},
    )


@router.post("/api/send-checks/{kind}/{subject_id}/accept")
async def accept_send_check_claim(
    kind: GatedKind,
    subject_id: str,
    body: AcceptClaimBody,
    user: str = Depends(current_user),
) -> dict:
    sid = _check_id(subject_id, f"{kind} id")
    return await svc.core(
        "POST",
        f"/v1/send-checks/{kind}/{quote(sid, safe='')}/accept",
        json={"principal_id": user, "n": body.n, "reason": body.reason},
    )


@router.post("/api/send-checks/{kind}/{subject_id}/retry", status_code=202)
async def retry_send_check(
    kind: GatedKind,
    subject_id: str,
    user: str = Depends(current_user),
) -> dict:
    sid = _check_id(subject_id, f"{kind} id")
    return await svc.core(
        "POST",
        f"/v1/send-checks/{kind}/{quote(sid, safe='')}/retry",
        json={"principal_id": user},
    )


# ---------------------------------------------------------------- Excel workbook checks


def _run_workbook_check(data: bytes):
    with _PARSE_UPLOAD_SEM:
        return analyze_workbook(data)


@router.get("/api/artifacts/{artifact_id}/workbook-check")
async def get_workbook_check(
    artifact_id: str,
    user: str = Depends(current_user),
) -> dict:
    if not _ART_ID_RE.match(artifact_id):
        raise HTTPException(404, "no such file")
    return await svc.core(
        "GET",
        f"/v1/artifacts/{artifact_id}/workbook-check",
        params={"viewer": user},
    )


@router.post("/api/artifacts/{artifact_id}/workbook-check", status_code=201)
async def run_workbook_check(
    artifact_id: str,
    user: str = Depends(current_user),
) -> dict:
    """Parse an authorized .xlsx artifact in the edge with zip-bomb protection and store findings in core."""
    art, data, fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    kind = str(art.get("kind") or "").lower()
    if kind != "xlsx" and not fname.lower().endswith(".xlsx"):
        raise HTTPException(400, "Only Excel (.xlsx) workbooks can be checked for formula issues.")
    try:
        report = await asyncio.to_thread(_run_workbook_check, data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    sha = "sha256:" + hashlib.sha256(data).hexdigest()
    return await svc.core(
        "POST",
        f"/v1/artifacts/{artifact_id}/workbook-check",
        json={
            "principal_id": user,
            "findings": report.findings,
            "formulas": report.formulas,
            "sheets": report.sheets,
            "truncated": report.truncated,
            "content_sha256": sha,
        },
    )


# ---------------------------------------------------------------- desk approvals & bad citations


@router.get("/api/desk-approvals")
async def list_desk_approvals(
    subject_kind: SubjectKind,
    subject_id: str,
    user: str = Depends(current_user),
) -> dict:
    sid = _check_id(subject_id, "subject id")
    return await svc.core(
        "GET",
        "/v1/desk-approvals",
        params={"viewer": user, "subject_kind": subject_kind, "subject_id": sid},
    )


@router.post("/api/desk-approvals", status_code=201)
async def create_desk_approval(
    body: DeskApprovalBody,
    user: str = Depends(current_user),
) -> dict:
    sid = _check_id(body.subject_id, "subject id")
    return await svc.core(
        "POST",
        "/v1/desk-approvals",
        json={
            "principal_id": user,
            "subject_kind": body.subject_kind,
            "subject_id": sid,
            "note": body.note,
        },
    )


@router.post("/api/desk-approvals/{desk_approval_id}/withdraw")
async def withdraw_desk_approval(
    desk_approval_id: str,
    user: str = Depends(current_user),
) -> dict:
    did = _check_id(desk_approval_id, "desk approval id")
    return await svc.core(
        "POST",
        f"/v1/desk-approvals/{quote(did, safe='')}/withdraw",
        json={"principal_id": user},
    )


@router.post("/api/citation-reports", status_code=201)
async def report_bad_citation(
    body: CitationReportBody,
    user: str = Depends(current_user),
) -> dict:
    mid = _check_id(body.message_id, "message id")
    payload: dict = {"principal_id": user, "message_id": mid, "reason": body.reason}
    if body.claim_n is not None:
        payload["claim_n"] = body.claim_n
    if body.evidence is not None:
        if body.evidence.server not in _ALLOWED_EVIDENCE_SERVERS:
            raise HTTPException(400, "unsupported citation server")
        payload["evidence"] = body.evidence.model_dump(exclude_none=True)
    return await svc.core("POST", "/v1/citation-reports", json=payload)


# ---------------------------------------------------------------- model quality


@router.get("/api/model-quality")
async def get_model_quality(
    days: int = 30,
    user: str = Depends(current_user),
) -> dict:
    return await svc.core(
        "GET",
        "/v1/model-quality",
        params={"viewer": user, "days": days},
    )
