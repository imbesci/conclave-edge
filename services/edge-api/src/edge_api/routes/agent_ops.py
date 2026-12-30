"""Internal service-authenticated helpers invoked by session-svc for agent platform tools that need edge capabilities:
Excel workbook generation (`openpyxl`), isolated workbook formula auditing, and Microsoft 365 / folder file sources.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import secrets
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from .. import file_sources
from ..deps import _ART_ID_RE, _space_for, svc
from ..doc_worker import DocWorkerError, analyze_workbook_isolated
from ..generated import save_generated
from ..grid_excel import build_grid_workbook
from ..scenario_workbook import render as render_scenario_workbook
from ..uploads import sanitize_filename
from .artifacts_files import _load_authorized_artifact_bytes, store_room_file

router = APIRouter(prefix="/internal/agent-ops")

_DEFAULT_ALLOWED_CALLERS = frozenset({"core:conclave-core", "conclave-core"})
_K8S_CACHE_LOCK = threading.Lock()
_K8S_TOKEN_CACHE: dict[str, tuple[str, float]] = {}
_K8S_CACHE_TTL_SECONDS = 30.0
_MAX_CACHE_ENTRIES = 256
_IMPORT_IDEM_LOCK = threading.Lock()
_IMPORT_IDEM_CACHE: dict[tuple[str, str], tuple[dict[str, Any], float]] = {}
_IMPORT_IDEM_TTL_SECONDS = 600.0


def _allowed_callers() -> frozenset[str]:
    raw = os.environ.get("CONCLAVE_ALLOWED_CALLERS", "").strip()
    if not raw:
        return _DEFAULT_ALLOWED_CALLERS
    return frozenset(c.strip() for c in raw.split(",") if c.strip())


def _verify_k8s_token(token: str) -> str:
    """Verify a Kubernetes projected ServiceAccount token via TokenReview (audience ``conclave-internal``)."""
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = time.monotonic()
    with _K8S_CACHE_LOCK:
        hit = _K8S_TOKEN_CACHE.get(digest)
        if hit is not None:
            if now < hit[1]:
                return hit[0]
            _K8S_TOKEN_CACHE.pop(digest, None)

    sa_dir = Path(os.environ.get("CONCLAVE_K8S_SA_DIR") or "/var/run/secrets/kubernetes.io/serviceaccount")
    host = os.environ.get("KUBERNETES_SERVICE_HOST", "").strip()
    port = os.environ.get("KUBERNETES_SERVICE_PORT", "443").strip()
    if not host or not (sa_dir / "token").exists() or not (sa_dir / "ca.crt").exists():
        raise HTTPException(503, "kubernetes service auth is not available in this environment")
    review = {
        "apiVersion": "authentication.k8s.io/v1",
        "kind": "TokenReview",
        "spec": {"token": token, "audiences": ["conclave-internal"]},
    }
    try:
        with httpx.Client(verify=str(sa_dir / "ca.crt"), timeout=5.0) as client:
            resp = client.post(
                f"https://{host}:{port}/apis/authentication.k8s.io/v1/tokenreviews",
                json=review,
                headers={"Authorization": f"Bearer {(sa_dir / 'token').read_text().strip()}"},
            )
            resp.raise_for_status()
            status = resp.json().get("status", {})
    except httpx.HTTPError as exc:
        raise HTTPException(503, f"service token verification failed: {exc}") from exc

    if not status.get("authenticated"):
        raise HTTPException(401, "invalid service token")
    username = str((status.get("user") or {}).get("username") or "")
    parts = username.split(":", 3)
    if len(parts) != 4 or parts[0] != "system" or parts[1] != "serviceaccount":
        raise HTTPException(403, "caller is not a service account")
    caller = f"{parts[2]}:{parts[3]}"
    if caller not in _allowed_callers():
        raise HTTPException(403, "internal agent-ops routes are restricted to conclave-core")

    with _K8S_CACHE_LOCK:
        if len(_K8S_TOKEN_CACHE) >= _MAX_CACHE_ENTRIES:
            expired = [k for k, (_, exp) in _K8S_TOKEN_CACHE.items() if now >= exp]
            for k in expired:
                _K8S_TOKEN_CACHE.pop(k, None)
            if len(_K8S_TOKEN_CACHE) >= _MAX_CACHE_ENTRIES:
                _K8S_TOKEN_CACHE.clear()
        _K8S_TOKEN_CACHE[digest] = (caller, now + _K8S_CACHE_TTL_SECONDS)
    return caller


async def _require_internal_core(
    request: Request,
    authorization: str = Header(default=""),
    x_conclave_service: str = Header(default=""),
) -> str:
    mode = os.environ.get("CONCLAVE_SERVICE_AUTH", "static").strip().lower()
    if mode == "k8s":
        # Defense-in-depth alongside ALB fixed-response 404: never serve /internal over external ingress hops.
        if request.headers.get("x-amzn-oidc-data") or request.headers.get("x-forwarded-for"):
            raise HTTPException(404, "not found")
        if not authorization.lower().startswith("bearer "):
            raise HTTPException(401, "missing service token")
        token = authorization.split(" ", 1)[1].strip()
        if not token:
            raise HTTPException(401, "missing service token")
        return await asyncio.to_thread(_verify_k8s_token, token)

    if mode != "static":
        raise HTTPException(503, f"unsupported CONCLAVE_SERVICE_AUTH mode {mode!r}")

    # Fail closed: never fall back to a hardcoded/public default token.
    expected = os.environ.get("CONCLAVE_SERVICE_TOKEN", "").strip()
    if not expected:
        raise HTTPException(503, "CONCLAVE_SERVICE_TOKEN is not configured")
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "invalid service token")
    given = authorization.split(" ", 1)[1].strip()
    if not given or not secrets.compare_digest(given, expected):
        raise HTTPException(401, "invalid service token")
    caller = x_conclave_service.strip()
    if caller not in _allowed_callers():
        raise HTTPException(403, "internal agent-ops routes are restricted to conclave-core")
    return caller


class ViewerBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)


class BrowseBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)
    at: str = Field(default="", max_length=2000)
    q: str = Field(default="", max_length=200)
    more: str = Field(default="", max_length=4000)


class ImportBody(BaseModel):
    viewer: str = Field(min_length=1, max_length=120)
    space_id: str = Field(min_length=1, max_length=120)
    at: str = Field(min_length=1, max_length=2000)
    post_message: bool = True
    idempotency_key: str = Field(default="", max_length=240)


@router.post("/grids/{grid_id}/export-excel")
async def internal_export_grid_excel(
    grid_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    payload = await svc.core("POST", f"/v1/grids/{grid_id}/export", json={"viewer": body.viewer})
    xlsx_bytes = await asyncio.to_thread(build_grid_workbook, payload)
    title = str(payload.get("title") or "").removesuffix(".xlsx").replace("/", "-")
    filename = sanitize_filename(f"{title}.xlsx", "review-grid")
    if not filename.lower().endswith(".xlsx"):
        filename = f"{filename}.xlsx"
    saved = None
    if payload.get("can_save", True):
        saved = await save_generated(
            space_id=payload["space_id"],
            epoch=int(payload["epoch"]),
            filename=filename,
            data=xlsx_bytes,
            path=f"/v1/grids/{grid_id}/exports/{payload['export_id']}/saved",
            body={"viewer": body.viewer},
        )
    return {
        "saved": bool(saved and saved.get("artifact_id")),
        "artifact_id": (saved or {}).get("artifact_id"),
        "title": payload.get("title") or title,
        "filename": filename,
        "size_bytes": len(xlsx_bytes),
        "download_url": f"/api/grids/{grid_id}/export",
    }


@router.post("/scenarios/{scenario_id}/export-excel")
async def internal_export_scenario_excel(
    scenario_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    if not _ART_ID_RE.fullmatch(scenario_id):
        raise HTTPException(404, "calculator not found")
    planned = await svc.core(
        "POST",
        f"/v1/scenarios/{scenario_id}/workbook-plan",
        json={"viewer": body.viewer, "values": {}},
    )
    xlsx_bytes = await asyncio.to_thread(render_scenario_workbook, planned["plan"])
    filename = sanitize_filename(str(planned.get("filename") or "calculator.xlsx"))
    if not filename.lower().endswith(".xlsx"):
        filename = f"{filename}.xlsx"
    saved = None
    if planned.get("can_save", True):
        saved = await save_generated(
            space_id=planned["space_id"],
            epoch=int(planned["epoch"]),
            filename=filename,
            data=xlsx_bytes,
            path=f"/v1/scenarios/{scenario_id}/export-excel",
            body={
                "saved_by": body.viewer,
                "note": "Exported via agent",
                "post_message": False,
                "export_id": planned.get("export_id"),
            },
        )
    return {
        "saved": bool(saved and saved.get("artifact_id")),
        "artifact_id": (saved or {}).get("artifact_id"),
        "filename": filename,
        "size_bytes": len(xlsx_bytes),
        "download_url": f"/api/scenarios/{scenario_id}/export-excel",
    }


@router.post("/artifacts/{artifact_id}/workbook-check")
async def internal_check_workbook(
    artifact_id: str,
    body: ViewerBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    art, data, fname, _media = await _load_authorized_artifact_bytes(artifact_id, body.viewer)
    if str(art.get("kind") or "").lower() != "xlsx" and not fname.lower().endswith(".xlsx"):
        raise HTTPException(400, "Only Excel (.xlsx) workbooks can be checked for formula issues.")
    try:
        report = await analyze_workbook_isolated(data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "Workbook check service temporarily unavailable.") from exc
    return await svc.core(
        "POST",
        f"/v1/artifacts/{artifact_id}/workbook-check",
        json={
            "principal_id": body.viewer,
            "findings": report.findings,
            "formulas": report.formulas,
            "sheets": report.sheets,
            "truncated": report.truncated,
            "truncated_reason": report.truncated_reason,
        },
    )


@router.post("/file-sources/{source_id}/browse")
async def internal_browse_file_source(
    source_id: str,
    body: BrowseBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    return await file_sources.browse(source_id, body.viewer, body.at, body.q, body.more)


@router.post("/file-sources/{source_id}/import")
async def internal_import_file_source(
    source_id: str,
    body: ImportBody,
    _: str = Depends(_require_internal_core),
) -> dict[str, Any]:
    await _space_for(body.space_id, body.viewer)
    idem_key = (body.space_id, body.idempotency_key.strip()) if body.idempotency_key.strip() else None
    if idem_key is not None:
        now = time.monotonic()
        with _IMPORT_IDEM_LOCK:
            hit = _IMPORT_IDEM_CACHE.get(idem_key)
            if hit is not None:
                if now < hit[1]:
                    return dict(hit[0])
                _IMPORT_IDEM_CACHE.pop(idem_key, None)
    with tempfile.SpooledTemporaryFile(max_size=4 * 1024 * 1024) as held:
        name, source_meta = await file_sources.fetch_with_meta(source_id, body.viewer, body.at, held)
        held.seek(0)
        res = await store_room_file(
            body.space_id,
            body.viewer,
            UploadFile(held, filename=name),
            post_message=body.post_message,
            skip_known=True,
            background=False,
            source_any_of_groups=source_meta.get("source_any_of_groups"),
            sensitivity_labels=source_meta.get("sensitivity_labels"),
        )
    if idem_key is not None and isinstance(res, dict) and res.get("artifact_id"):
        now = time.monotonic()
        with _IMPORT_IDEM_LOCK:
            if len(_IMPORT_IDEM_CACHE) >= _MAX_CACHE_ENTRIES:
                _IMPORT_IDEM_CACHE.clear()
            _IMPORT_IDEM_CACHE[idem_key] = (dict(res), now + _IMPORT_IDEM_TTL_SECONDS)
    return res
