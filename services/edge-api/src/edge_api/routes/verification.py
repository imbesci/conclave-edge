"""Verified answers, room settings, send-gate checks, workbook formula checks, desk approvals, bad citations, and model quality."""

from __future__ import annotations

import hashlib
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import _ART_ID_RE, _SAFE_ID_RE, _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import analyze_workbook_isolated
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.artifacts_files.access import _load_authorized_artifact_bytes

router = APIRouter()

GatedKind = Literal["approval", "release"]
SubjectKind = Literal["message", "artifact"]
VerificationMode = Literal["off", "on", "required"]

_ALLOWED_EVIDENCE_SERVERS = frozenset(
    {"store1", "docs", "room_files", "memory", "crm", "sandbox", "artifacts"}
)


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
    if not value or len(value) > 120 or "\x00" in value or not _SAFE_ID_RE.fullmatch(value):
        raise HTTPException(400, f"invalid {label}")
    return value


_MSG_CHK = {"message_id": (_SAFE_ID_RE, 400, "invalid message id")}
_SUBJ_CHK = {"subject_id": (_SAFE_ID_RE, 400, "invalid subject id")}
_DESK_CHK = {"desk_approval_id": (_SAFE_ID_RE, 400, "invalid desk approval id")}


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/messages/{message_id}/verification", id_checks=_MSG_CHK, user_key="viewer"),
        ProxySpec(
            "POST",
            "/api/messages/{message_id}/verification",
            status_code=202,
            id_checks=_MSG_CHK,
            user_key="principal_id",
        ),
        ProxySpec("GET", "/api/spaces/{space_id}/verification-setting", guard="space", user_key="viewer"),
        ProxySpec(
            "PUT",
            "/api/spaces/{space_id}/verification-setting",
            guard="space",
            body=SettingBody,
            user_key="principal_id",
        ),
        ProxySpec(
            "GET",
            "/api/send-checks/{kind}/{subject_id}",
            path_types={"kind": GatedKind},
            id_checks=_SUBJ_CHK,
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/send-checks/{kind}/{subject_id}/accept",
            path_types={"kind": GatedKind},
            id_checks=_SUBJ_CHK,
            body=AcceptClaimBody,
            user_key="principal_id",
        ),
        ProxySpec(
            "POST",
            "/api/send-checks/{kind}/{subject_id}/retry",
            status_code=202,
            path_types={"kind": GatedKind},
            id_checks=_SUBJ_CHK,
            user_key="principal_id",
        ),
        ProxySpec(
            "GET",
            "/api/artifacts/{artifact_id}/workbook-check",
            id_checks={"artifact_id": (_ART_ID_RE, 404, "no such file")},
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/desk-approvals/{desk_approval_id}/withdraw",
            id_checks=_DESK_CHK,
            user_key="principal_id",
        ),
        ProxySpec("GET", "/api/model-quality", user_key="viewer", query={"days": (int, 30)}),
    ],
)


@router.get("/api/spaces/{space_id}/verification")
async def space_verification(space_id: str, message_ids: str, user: str = Depends(current_user)) -> dict:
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


@router.post("/api/artifacts/{artifact_id}/workbook-check", status_code=201)
async def run_workbook_check(artifact_id: str, user: str = Depends(current_user)) -> dict:
    """Parse an authorized .xlsx artifact in a credential-free worker with zip-bomb protection and store findings."""
    art, data, fname, _media = await _load_authorized_artifact_bytes(artifact_id, user)
    if str(art.get("kind") or "").lower() != "xlsx" and not fname.lower().endswith(".xlsx"):
        raise HTTPException(400, "Only Excel (.xlsx) workbooks can be checked for formula issues.")
    try:
        report = await analyze_workbook_isolated(data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "This workbook couldn't be checked right now. Please try again.") from exc
    return await svc.core(
        "POST",
        f"/v1/artifacts/{artifact_id}/workbook-check",
        json={
            "principal_id": user,
            "findings": report.findings,
            "formulas": report.formulas,
            "sheets": report.sheets,
            "truncated": report.truncated,
            "content_sha256": "sha256:" + hashlib.sha256(data).hexdigest(),
        },
    )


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
async def create_desk_approval(body: DeskApprovalBody, user: str = Depends(current_user)) -> dict:
    sid = _check_id(body.subject_id, "subject id")
    return await svc.core(
        "POST",
        "/v1/desk-approvals",
        json={"principal_id": user, "subject_kind": body.subject_kind, "subject_id": sid, "note": body.note},
    )


@router.post("/api/citation-reports", status_code=201)
async def report_bad_citation(body: CitationReportBody, user: str = Depends(current_user)) -> dict:
    mid = _check_id(body.message_id, "message id")
    payload: dict = {"principal_id": user, "message_id": mid, "reason": body.reason}
    if body.claim_n is not None:
        payload["claim_n"] = body.claim_n
    if body.evidence is not None:
        if body.evidence.server not in _ALLOWED_EVIDENCE_SERVERS:
            raise HTTPException(400, "unsupported citation server")
        payload["evidence"] = body.evidence.model_dump(exclude_none=True)
    return await svc.core("POST", "/v1/citation-reports", json=payload)
