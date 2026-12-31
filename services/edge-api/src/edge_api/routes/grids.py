"""Data rooms, bulk file management (windowed text, known hashes, zip expansion), question sets, and review grids."""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import tempfile
import zipfile
import zlib
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from edge_api.auth import current_user
from edge_api.clients import delete_artifact, write_artifact_from_path
from edge_api.deps import _ART_ID_RE, _space_for, svc
from edge_api.doc_worker import DocWorkerError, validate_ooxml_headers_batch_isolated
from edge_api.file_reader import wake_reader
from edge_api.generated import export_workbook_response
from edge_api.grid_excel import build_grid_workbook
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.uploads import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_BYTES,
    MAX_ZIP_ENTRIES,
    MAX_ZIP_TOTAL_UNCOMPRESSED,
    MAX_ZIP_UPLOAD_BYTES,
    check_upload_head,
    distinct_names,
    sanitize_filename,
)

router = APIRouter()

_GRID_ID_RE = re.compile(r"^grd_[a-z0-9]+$")
_ROW_ID_RE = re.compile(r"^grw_[a-z0-9]+$")
_COL_ID_RE = re.compile(r"^gcl_[a-z0-9]+$")
_SET_ID_RE = re.compile(r"^[a-z0-9_-]{3,80}$")

_GRID_CHK = {"grid_id": (_GRID_ID_RE, 400, "invalid grid id")}
_GRID_ROW_CHK = {**_GRID_CHK, "row_id": (_ROW_ID_RE, 400, "invalid row id")}
_GRID_COL_CHK = {**_GRID_CHK, "column_id": (_COL_ID_RE, 400, "invalid column id")}
_GRID_CELL_CHK = {**_GRID_ROW_CHK, "column_id": (_COL_ID_RE, 400, "invalid column id")}
_SET_CHK = {"set_id": (_SET_ID_RE, 400, "invalid question set id")}
_ART_CHK = {"artifact_id": (_ART_ID_RE, 400, "invalid artifact id")}


class KnownFilesBody(BaseModel):
    sha256s: list[str] = Field(min_length=1, max_length=1_000)


class QuestionSetBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    space_id: str | None = Field(default=None, max_length=120)


class GridCreateBody(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    from_set_ids: list[str] = Field(default_factory=list, max_length=10)
    artifact_ids: list[str] = Field(default_factory=list, max_length=1_000)


class GridRenameBody(BaseModel):
    title: str = Field(min_length=1, max_length=160)


class GridRowsBody(BaseModel):
    artifact_ids: list[str] = Field(min_length=1, max_length=1_000)


class GridColumnsBody(BaseModel):
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    from_set_ids: list[str] = Field(default_factory=list, max_length=10)


class GridColumnPatchBody(BaseModel):
    question: dict[str, Any]


class GridColumnsOrderBody(BaseModel):
    column_ids: list[str] = Field(min_length=1, max_length=40)


class GridAskAgainBody(BaseModel):
    row_ids: list[str] | None = Field(default=None, max_length=1_000)
    column_ids: list[str] | None = Field(default=None, max_length=40)
    only: Literal["all", "failed", "flagged", "not_stated"] = "all"
    replace_corrections: bool = False


class GridStopBody(BaseModel):
    row_ids: list[str] | None = Field(default=None, max_length=1_000)


class GridSourceBody(BaseModel):
    quote: str = Field(min_length=1, max_length=1000)
    page: int | None = Field(default=None, ge=1, le=100_000)


class GridCellChangeBody(BaseModel):
    action: Literal["correct", "confirm", "withdraw"] = "correct"
    stated: bool = True
    value: str | list[str] = Field(default="", max_length=4000)
    reason: str = Field(default="", max_length=500)
    answer_id: str | None = Field(default=None, max_length=120)
    agent_answer_id: str | None = Field(default=None, max_length=120)
    source: GridSourceBody | None = None


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/files",
            guard="space",
            user_key="viewer",
            query={
                "q": (str, ""),
                "state": (Literal["", "waiting", "reading", "ready", "no_text", "failed"], ""),
                "usable": (bool, False),
                "limit": (int, 100),
                "offset": (int, 0),
            },
            bool_as_str=True,
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/files/known",
            guard="space",
            body=KnownFilesBody,
            user_key="viewer",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/files/{artifact_id}/text",
            core_path="/v1/spaces/{space_id}/uploads/{artifact_id}/text",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            query={
                "page": (int | None, None),
                "from_ord": (int | None, None),
                "before_ord": (int | None, None),
                "find": (str | None, None),
                "limit": (int, 40),
            },
            strip_query=("find",),
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/files/{artifact_id}/read-again",
            core_path="/v1/spaces/{space_id}/uploads/{artifact_id}/read-again",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            after=lambda _res: wake_reader(),
        ),
        ProxySpec("GET", "/api/question-sets", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "POST",
            "/api/question-sets",
            status_code=201,
            body=QuestionSetBody,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec(
            "PUT",
            "/api/question-sets/{set_id}",
            id_checks=_SET_CHK,
            body=QuestionSetBody,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec("DELETE", "/api/question-sets/{set_id}", id_checks=_SET_CHK, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/grids",
            user_key="viewer",
            space_in_query=True,
            query={"space_id": (str | None, None), "limit": (int, 60)},
            omit_falsy=("space_id",),
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/grids",
            status_code=201,
            guard="space",
            body=GridCreateBody,
            user_key="created_by",
        ),
        ProxySpec("GET", "/api/grids/{grid_id}", id_checks=_GRID_CHK, user_key="viewer"),
        ProxySpec(
            "PATCH", "/api/grids/{grid_id}", id_checks=_GRID_CHK, body=GridRenameBody, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/grids/{grid_id}", id_checks=_GRID_CHK, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/grids/{grid_id}/rows",
            id_checks=_GRID_CHK,
            user_key="viewer",
            query={"offset": (int, 0), "limit": (int, 100), "since": (str | None, None)},
        ),
        ProxySpec(
            "POST", "/api/grids/{grid_id}/rows", id_checks=_GRID_CHK, body=GridRowsBody, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/grids/{grid_id}/rows/{row_id}", id_checks=_GRID_ROW_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/columns",
            id_checks=_GRID_CHK,
            body=GridColumnsBody,
            user_key="actor",
        ),
        ProxySpec(
            "PATCH",
            "/api/grids/{grid_id}/columns/{column_id}",
            id_checks=_GRID_COL_CHK,
            body=GridColumnPatchBody,
            user_key="actor",
        ),
        ProxySpec(
            "DELETE", "/api/grids/{grid_id}/columns/{column_id}", id_checks=_GRID_COL_CHK, user_key="actor"
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/columns/order",
            id_checks=_GRID_CHK,
            body=GridColumnsOrderBody,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/ask-again",
            id_checks=_GRID_CHK,
            body=GridAskAgainBody,
            user_key="actor",
        ),
        ProxySpec(
            "POST", "/api/grids/{grid_id}/stop", id_checks=_GRID_CHK, body=GridStopBody, user_key="actor"
        ),
        ProxySpec(
            "GET",
            "/api/grids/{grid_id}/cells/{row_id}/{column_id}",
            id_checks=_GRID_CELL_CHK,
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/cells/{row_id}/{column_id}",
            id_checks=_GRID_CELL_CHK,
            body=GridCellChangeBody,
            exclude_none=True,
            user_key="actor",
        ),
    ],
)


def _is_macos_junk(filename: str) -> bool:
    parts = Path(filename).parts
    return any(p == "__MACOSX" or p.startswith("._") or p == ".DS_Store" for p in parts)


def _is_zip_symlink(info: zipfile.ZipInfo) -> bool:
    return ((info.external_attr >> 16) & 0o170000) == 0o120000


def _extract_zip_entry_to_temp(
    zf: zipfile.ZipFile, info: zipfile.ZipInfo, total_budget: list[int]
) -> tuple[Path, int, str, bytes]:
    fd, raw_tmp = tempfile.mkstemp(prefix="conclave-zentry-", suffix=".bin")
    os.close(fd)
    tmp_path = Path(raw_tmp)
    hasher = hashlib.sha256()
    head = bytearray()
    size = 0
    try:
        with zf.open(info, "r") as src, open(tmp_path, "wb") as dst:
            while blk := src.read(262_144):
                size += len(blk)
                if size > MAX_UPLOAD_BYTES:
                    raise ValueError(f"exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB per-file limit")
                total_budget[0] -= len(blk)
                if total_budget[0] < 0:
                    raise OverflowError("zip archive uncompressed size exceeds safety limit")
                hasher.update(blk)
                if len(head) < 4096:
                    head.extend(blk[: 4096 - len(head)])
                dst.write(blk)
        return tmp_path, size, f"sha256:{hasher.hexdigest()}", bytes(head)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


@router.post("/api/spaces/{space_id}/files/zip", status_code=201)
async def upload_zip_archive(
    space_id: str,
    file: Annotated[UploadFile, File(...)],
    skip_known: Annotated[bool, Form()] = True,
    post_message: Annotated[bool, Form()] = False,
    user: str = Depends(current_user),
) -> dict:
    """Expand a `.zip` archive with per-entry and total-size safety limits, queuing each file for background reading."""
    sp = await _space_for(space_id, user)
    epoch = int(sp["current_epoch"])
    if not (file.filename or "").lower().endswith(".zip"):
        raise HTTPException(400, "Upload a .zip archive to this endpoint.")

    total_zip_bytes = await asyncio.to_thread(file.file.seek, 0, os.SEEK_END)
    if total_zip_bytes > MAX_ZIP_UPLOAD_BYTES:
        raise HTTPException(413, f"zip archive exceeds {MAX_ZIP_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    if total_zip_bytes == 0:
        raise HTTPException(400, "uploaded zip archive is empty")
    try:
        zf = await asyncio.to_thread(zipfile.ZipFile, file.file)
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise HTTPException(400, "file is not a valid zip archive") from exc

    uploaded: list[dict] = []
    already_here: list[dict] = []
    skipped: list[dict] = []
    total_budget = [MAX_ZIP_TOTAL_UNCOMPRESSED]

    try:
        file_entries = [i for i in zf.infolist() if not i.is_dir() and not _is_macos_junk(i.filename)]
        if len(file_entries) > MAX_ZIP_ENTRIES:
            raise HTTPException(
                400,
                f"This zip contains {len(file_entries):,} files; upload at most {MAX_ZIP_ENTRIES} files per zip.",
            )
        if any(i.filename.startswith("/") or ".." in Path(i.filename).parts for i in file_entries):
            raise HTTPException(400, "zip archive contains unsafe paths")
        if sum(i.file_size for i in file_entries) > MAX_ZIP_TOTAL_UNCOMPRESSED:
            raise HTTPException(400, "zip archive uncompressed size exceeds safety limit")
        paired_entries = list(
            zip(file_entries, distinct_names([i.filename for i in file_entries]), strict=True)
        )
        _ZIP_BATCH = 25
        for batch_start in range(0, len(paired_entries), _ZIP_BATCH):
            extracted: list[tuple[str, Path, int, str, str, str]] = []
            ooxml_checks: list[tuple[int, Path, str]] = []
            try:
                for info, leaf_name in paired_entries[batch_start : batch_start + _ZIP_BATCH]:
                    if _is_zip_symlink(info):
                        skipped.append(
                            {"name": Path(info.filename).name, "reason": "Symbolic links are not accepted."}
                        )
                        continue
                    leaf = sanitize_filename(leaf_name)
                    ext = Path(leaf).suffix.lower()
                    if ext == ".zip":
                        skipped.append({"name": leaf, "reason": "Nested zip archives are not expanded."})
                        continue
                    if ext not in ALLOWED_EXTENSIONS:
                        skipped.append({"name": leaf, "reason": f"Unsupported file type ({ext or 'none'})."})
                        continue
                    if info.file_size > MAX_UPLOAD_BYTES:
                        skipped.append(
                            {"name": leaf, "reason": f"Exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit."}
                        )
                        continue
                    try:
                        entry_tmp, entry_size, sha, head = await asyncio.to_thread(
                            _extract_zip_entry_to_temp, zf, info, total_budget
                        )
                    except (ValueError, OverflowError) as exc:
                        skipped.append({"name": leaf, "reason": str(exc)})
                        continue
                    except RuntimeError:
                        skipped.append(
                            {
                                "name": leaf,
                                "reason": "Protected by a password, or packed in a way that can't be read.",
                            }
                        )
                        continue
                    except (zipfile.BadZipFile, zlib.error, EOFError):
                        skipped.append({"name": leaf, "reason": "Damaged in the zip."})
                        continue
                    try:
                        clean_name, kind = check_upload_head(leaf, head, entry_size)
                    except ValueError as exc:
                        entry_tmp.unlink(missing_ok=True)
                        skipped.append({"name": leaf, "reason": str(exc)})
                        continue
                    idx = len(extracted)
                    extracted.append((leaf, entry_tmp, entry_size, sha, clean_name, kind))
                    if kind in ("docx", "xlsx", "pptx"):
                        ooxml_checks.append((idx, entry_tmp, kind))

                ooxml_errors: dict[int, str] = {}
                if ooxml_checks:
                    try:
                        batch_errs = await validate_ooxml_headers_batch_isolated(
                            [(p, k) for _, p, k in ooxml_checks]
                        )
                    except DocWorkerError as exc:
                        raise HTTPException(
                            503, "Zip files couldn't be validated right now. Please try again."
                        ) from exc
                    for pos, err_msg in batch_errs.items():
                        ooxml_errors[ooxml_checks[pos][0]] = err_msg

                known_by_sha: dict[str, dict[str, Any]] = {}
                if skip_known:
                    batch_shas = list(
                        dict.fromkeys(
                            sha
                            for idx, (_, _, _, sha, _, _) in enumerate(extracted)
                            if idx not in ooxml_errors
                        )
                    )
                    if batch_shas:
                        known_res = await svc.core(
                            "POST",
                            f"/v1/spaces/{space_id}/files/known",
                            json={"viewer": user, "sha256s": batch_shas},
                        )
                        for item in (known_res or {}).get("known") or []:
                            if isinstance(item, dict) and item.get("sha256"):
                                known_by_sha[str(item["sha256"])] = item

                for idx, (leaf, entry_tmp, entry_size, sha, clean_name, kind) in enumerate(extracted):
                    if idx in ooxml_errors:
                        entry_tmp.unlink(missing_ok=True)
                        skipped.append({"name": leaf, "reason": ooxml_errors[idx]})
                        continue
                    uri = ""
                    try:
                        if skip_known and sha in known_by_sha:
                            known_hit = known_by_sha[sha]
                            entry_tmp.unlink(missing_ok=True)
                            already_here.append(
                                {
                                    "artifact_id": known_hit["artifact_id"],
                                    "name": known_hit["name"],
                                    "already_here": True,
                                }
                            )
                            continue
                        uri = await write_artifact_from_path(space_id, epoch, clean_name, entry_tmp)
                        reg = await svc.core(
                            "POST",
                            f"/v1/spaces/{space_id}/uploads",
                            json={
                                "uploaded_by": user,
                                "uri": uri,
                                "name": clean_name,
                                "kind": kind,
                                "size_bytes": entry_size,
                                "meta": {"raw_sha256": sha},
                                "chunks": [],
                                "text_pending": True,
                                "skip_known": skip_known,
                                "post_message": post_message,
                            },
                        )
                        if isinstance(reg, dict) and reg.get("already_here"):
                            await delete_artifact(uri)
                            already_here.append(reg)
                            if skip_known and reg.get("artifact_id"):
                                known_by_sha[sha] = {
                                    "artifact_id": reg["artifact_id"],
                                    "name": reg.get("name", clean_name),
                                }
                        else:
                            uploaded.append(reg)
                            if skip_known and isinstance(reg, dict) and reg.get("artifact_id"):
                                known_by_sha[sha] = {
                                    "artifact_id": reg["artifact_id"],
                                    "name": reg.get("name", clean_name),
                                }
                    except ValueError as exc:
                        entry_tmp.unlink(missing_ok=True)
                        if uri:
                            await delete_artifact(uri)
                        skipped.append({"name": leaf, "reason": str(exc)})
                    except BaseException:
                        entry_tmp.unlink(missing_ok=True)
                        if uri:
                            await delete_artifact(uri)
                        raise
            finally:
                for _, entry_tmp, *_ in extracted:
                    entry_tmp.unlink(missing_ok=True)
    finally:
        await asyncio.to_thread(zf.close)

    if uploaded:
        wake_reader()
    return {"uploaded": uploaded, "already_here": already_here, "skipped": skipped}


@router.post("/api/grids/{grid_id}/export")
async def export_grid_excel(
    grid_id: str,
    save: bool = True,
    user: str = Depends(current_user),
) -> Response:
    """Export a review grid to Excel with live formulas, saving it to the room through core when permitted."""
    if not _GRID_ID_RE.fullmatch(grid_id):
        raise HTTPException(400, "invalid grid id")
    payload = await svc.core("POST", f"/v1/grids/{grid_id}/export", json={"viewer": user})
    xlsx_bytes = await asyncio.to_thread(build_grid_workbook, payload)
    title = str(payload.get("title") or "").removesuffix(".xlsx").replace("/", "-")
    filename = sanitize_filename(f"{title}.xlsx", "review-grid")
    return await export_workbook_response(
        filename=filename,
        data=xlsx_bytes,
        space_id=payload["space_id"],
        epoch=int(payload["epoch"]),
        save=save,
        can_save=bool(payload.get("can_save", True)),
        save_reason=str(payload.get("save_reason") or ""),
        save_path=f"/v1/grids/{grid_id}/exports/{payload['export_id']}/saved",
        save_body={"viewer": user},
    )
