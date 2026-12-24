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

from ..auth import current_user
from ..clients import delete_artifact, write_artifact_from_path
from ..deps import _ART_ID_RE, _space_for, svc
from ..file_reader import wake_reader
from ..generated import export_workbook_response
from ..grid_excel import build_grid_workbook
from ..uploads import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_BYTES,
    MAX_ZIP_ENTRIES,
    MAX_ZIP_TOTAL_UNCOMPRESSED,
    MAX_ZIP_UPLOAD_BYTES,
    check_upload_head,
    distinct_names,
    sanitize_filename,
    validate_ooxml_header,
)

router = APIRouter()

_GRID_ID_RE = re.compile(r"^grd_[a-z0-9]+$")
_ROW_ID_RE = re.compile(r"^grw_[a-z0-9]+$")
_COL_ID_RE = re.compile(r"^gcl_[a-z0-9]+$")
_SET_ID_RE = re.compile(r"^[a-z0-9_-]{3,80}$")


def _check_id(val: str, pattern: re.Pattern[str], label: str) -> str:
    if not pattern.match(val):
        raise HTTPException(400, f"invalid {label}")
    return val


# ------------------------------------------------------------------ Room files (bulk, known, windowed text, zip)
class KnownFilesBody(BaseModel):
    sha256s: list[str] = Field(min_length=1, max_length=1_000)


@router.get("/api/spaces/{space_id}/files")
async def list_space_files(
    space_id: str,
    q: str = "",
    state: Literal["", "waiting", "reading", "ready", "no_text", "failed"] = "",
    usable: bool = False,
    limit: int = 100,
    offset: int = 0,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/files",
        params={
            "viewer": user,
            "q": q,
            "state": state,
            "usable": str(usable).lower(),
            "limit": limit,
            "offset": offset,
        },
    )


@router.post("/api/spaces/{space_id}/files/known")
async def known_space_files(
    space_id: str,
    body: KnownFilesBody,
    user: str = Depends(current_user),
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/files/known",
        json={"viewer": user, "sha256s": body.sha256s},
    )


@router.get("/api/spaces/{space_id}/files/{artifact_id}/text")
async def read_file_text(
    space_id: str,
    artifact_id: str,
    page: int | None = None,
    from_ord: int | None = None,
    before_ord: int | None = None,
    find: str | None = None,
    limit: int = 40,
    user: str = Depends(current_user),
) -> dict:
    _check_id(artifact_id, _ART_ID_RE, "artifact id")
    await _space_for(space_id, user)
    params: dict[str, Any] = {"viewer": user, "limit": limit}
    if page is not None:
        params["page"] = page
    if from_ord is not None:
        params["from_ord"] = from_ord
    if before_ord is not None:
        params["before_ord"] = before_ord
    if find is not None and find.strip():
        params["find"] = find
    return await svc.core("GET", f"/v1/spaces/{space_id}/uploads/{artifact_id}/text", params=params)


@router.post("/api/spaces/{space_id}/files/{artifact_id}/read-again")
async def read_file_again(
    space_id: str,
    artifact_id: str,
    user: str = Depends(current_user),
) -> dict:
    _check_id(artifact_id, _ART_ID_RE, "artifact id")
    await _space_for(space_id, user)
    res = await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/uploads/{artifact_id}/read-again",
        json={"viewer": user},
    )
    wake_reader()
    return res


def _is_macos_junk(filename: str) -> bool:
    parts = Path(filename).parts
    return any(p == "__MACOSX" or p.startswith("._") or p == ".DS_Store" for p in parts)


def _is_zip_symlink(info: zipfile.ZipInfo) -> bool:
    # UNIX external_attr upper 16 bits hold st_mode; 0o120000 is S_IFLNK.
    mode = info.external_attr >> 16
    return (mode & 0o170000) == 0o120000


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
            while True:
                blk = src.read(262_144)
                if not blk:
                    break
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

    fd, raw_zip = tempfile.mkstemp(prefix="conclave-zip-", suffix=".zip")
    os.close(fd)
    zip_path = Path(raw_zip)
    total_zip_bytes = 0
    try:
        fh = await asyncio.to_thread(open, zip_path, "wb")
        try:
            while True:
                blk = await file.read(262_144)
                if not blk:
                    break
                total_zip_bytes += len(blk)
                if total_zip_bytes > MAX_ZIP_UPLOAD_BYTES:
                    raise HTTPException(
                        413,
                        f"zip archive exceeds {MAX_ZIP_UPLOAD_BYTES // (1024 * 1024)} MB limit",
                    )
                await asyncio.to_thread(fh.write, blk)
        finally:
            await asyncio.to_thread(fh.close)

        if total_zip_bytes == 0:
            raise HTTPException(400, "uploaded zip archive is empty")

        try:
            zf = await asyncio.to_thread(zipfile.ZipFile, zip_path)
        except (zipfile.BadZipFile, OSError, ValueError) as exc:
            raise HTTPException(400, "file is not a valid zip archive") from exc

        uploaded: list[dict] = []
        already_here: list[dict] = []
        skipped: list[dict] = []
        total_budget = [MAX_ZIP_TOTAL_UNCOMPRESSED]

        try:
            infos = zf.infolist()
            file_entries = [i for i in infos if not i.is_dir() and not _is_macos_junk(i.filename)]
            if len(file_entries) > MAX_ZIP_ENTRIES:
                raise HTTPException(
                    400,
                    f"This zip contains {len(file_entries):,} files; upload at most {MAX_ZIP_ENTRIES} files per zip.",
                )
            # Everything that refuses the whole archive comes first, so that a refusal never leaves half of it in the room.
            if any(i.filename.startswith("/") or ".." in Path(i.filename).parts for i in file_entries):
                raise HTTPException(400, "zip archive contains unsafe paths")
            if sum(i.file_size for i in file_entries) > MAX_ZIP_TOTAL_UNCOMPRESSED:
                raise HTTPException(400, "zip archive uncompressed size exceeds safety limit")
            leaves = distinct_names([i.filename for i in file_entries])
            for info, leaf_name in zip(file_entries, leaves, strict=True):
                if _is_zip_symlink(info):
                    skipped.append({"name": Path(info.filename).name, "reason": "Symbolic links are not accepted."})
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
                except RuntimeError:  # what zipfile raises for a password, or a method it doesn't know
                    skipped.append({"name": leaf, "reason": "Protected by a password, or packed in a way that can't be read."})
                    continue
                except (zipfile.BadZipFile, zlib.error, EOFError):
                    skipped.append({"name": leaf, "reason": "Damaged in the zip."})
                    continue

                uri = ""
                try:
                    clean_name, kind = check_upload_head(leaf, head, entry_size)
                    if kind in ("docx", "xlsx", "pptx"):
                        await asyncio.to_thread(validate_ooxml_header, entry_tmp, kind)
                    if skip_known:
                        known_res = await svc.core(
                            "POST",
                            f"/v1/spaces/{space_id}/files/known",
                            json={"viewer": user, "sha256s": [sha]},
                        )
                        known_list = (known_res or {}).get("known") or []
                        if known_list:
                            entry_tmp.unlink(missing_ok=True)
                            already_here.append(
                                {
                                    "artifact_id": known_list[0]["artifact_id"],
                                    "name": known_list[0]["name"],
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
                    else:
                        uploaded.append(reg)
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
            await asyncio.to_thread(zf.close)

        if uploaded:
            wake_reader()
        return {"uploaded": uploaded, "already_here": already_here, "skipped": skipped}
    finally:
        zip_path.unlink(missing_ok=True)


# ------------------------------------------------------------------ Question sets
class QuestionSetBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=400)
    questions: list[dict[str, Any]] = Field(min_length=1, max_length=40)
    space_id: str | None = Field(default=None, max_length=120)


@router.get("/api/question-sets")
async def list_question_sets(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/question-sets", params={"viewer": user})


@router.post("/api/question-sets", status_code=201)
async def create_question_set(body: QuestionSetBody, user: str = Depends(current_user)) -> dict:
    if body.space_id is not None:
        await _space_for(body.space_id, user)
    return await svc.core("POST", "/v1/question-sets", json={"actor": user, **body.model_dump()})


@router.put("/api/question-sets/{set_id}")
async def update_question_set(
    set_id: str, body: QuestionSetBody, user: str = Depends(current_user)
) -> dict:
    _check_id(set_id, _SET_ID_RE, "question set id")
    if body.space_id is not None:
        await _space_for(body.space_id, user)
    return await svc.core("PUT", f"/v1/question-sets/{set_id}", json={"actor": user, **body.model_dump()})


@router.delete("/api/question-sets/{set_id}")
async def delete_question_set(set_id: str, user: str = Depends(current_user)) -> dict:
    _check_id(set_id, _SET_ID_RE, "question set id")
    return await svc.core("DELETE", f"/v1/question-sets/{set_id}", params={"actor": user})


# ------------------------------------------------------------------ Grids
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


class GridCellChangeBody(BaseModel):
    action: Literal["correct", "confirm", "withdraw"] = "correct"
    stated: bool = True
    value: str | list[str] = Field(default="", max_length=4000)
    reason: str = Field(default="", max_length=500)


@router.get("/api/grids")
async def list_grids(
    space_id: str | None = None,
    limit: int = 60,
    user: str = Depends(current_user),
) -> list[dict]:
    params: dict[str, Any] = {"viewer": user, "limit": limit}
    if space_id:
        await _space_for(space_id, user)
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/grids", params=params)


@router.post("/api/spaces/{space_id}/grids", status_code=201)
async def create_grid(
    space_id: str, body: GridCreateBody, user: str = Depends(current_user)
) -> dict:
    await _space_for(space_id, user)
    return await svc.core(
        "POST",
        f"/v1/spaces/{space_id}/grids",
        json={"created_by": user, **body.model_dump()},
    )


@router.get("/api/grids/{grid_id}")
async def get_grid(grid_id: str, user: str = Depends(current_user)) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core("GET", f"/v1/grids/{grid_id}", params={"viewer": user})


@router.patch("/api/grids/{grid_id}")
async def rename_grid(
    grid_id: str, body: GridRenameBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core("PATCH", f"/v1/grids/{grid_id}", json={"actor": user, "title": body.title})


@router.delete("/api/grids/{grid_id}")
async def delete_grid(grid_id: str, user: str = Depends(current_user)) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core("DELETE", f"/v1/grids/{grid_id}", params={"actor": user})


@router.get("/api/grids/{grid_id}/rows")
async def get_grid_rows(
    grid_id: str,
    offset: int = 0,
    limit: int = 100,
    since: str | None = None,
    user: str = Depends(current_user),
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    params: dict[str, Any] = {"viewer": user, "offset": offset, "limit": limit}
    if since is not None:
        params["since"] = since
    return await svc.core("GET", f"/v1/grids/{grid_id}/rows", params=params)


@router.post("/api/grids/{grid_id}/rows")
async def add_grid_rows(
    grid_id: str, body: GridRowsBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core(
        "POST", f"/v1/grids/{grid_id}/rows", json={"actor": user, "artifact_ids": body.artifact_ids}
    )


@router.delete("/api/grids/{grid_id}/rows/{row_id}")
async def remove_grid_row(
    grid_id: str, row_id: str, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    _check_id(row_id, _ROW_ID_RE, "row id")
    return await svc.core("DELETE", f"/v1/grids/{grid_id}/rows/{row_id}", params={"actor": user})


@router.post("/api/grids/{grid_id}/columns")
async def add_grid_columns(
    grid_id: str, body: GridColumnsBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core(
        "POST",
        f"/v1/grids/{grid_id}/columns",
        json={"actor": user, **body.model_dump()},
    )


@router.patch("/api/grids/{grid_id}/columns/{column_id}")
async def patch_grid_column(
    grid_id: str, column_id: str, body: GridColumnPatchBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    _check_id(column_id, _COL_ID_RE, "column id")
    return await svc.core(
        "PATCH",
        f"/v1/grids/{grid_id}/columns/{column_id}",
        json={"actor": user, "question": body.question},
    )


@router.delete("/api/grids/{grid_id}/columns/{column_id}")
async def remove_grid_column(
    grid_id: str, column_id: str, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    _check_id(column_id, _COL_ID_RE, "column id")
    return await svc.core("DELETE", f"/v1/grids/{grid_id}/columns/{column_id}", params={"actor": user})


@router.post("/api/grids/{grid_id}/columns/order")
async def order_grid_columns(
    grid_id: str, body: GridColumnsOrderBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core(
        "POST",
        f"/v1/grids/{grid_id}/columns/order",
        json={"actor": user, "column_ids": body.column_ids},
    )


@router.post("/api/grids/{grid_id}/ask-again")
async def ask_grid_again(
    grid_id: str, body: GridAskAgainBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core(
        "POST",
        f"/v1/grids/{grid_id}/ask-again",
        json={"actor": user, **body.model_dump()},
    )


@router.post("/api/grids/{grid_id}/stop")
async def stop_grid_work(
    grid_id: str, body: GridStopBody, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    return await svc.core(
        "POST",
        f"/v1/grids/{grid_id}/stop",
        json={"actor": user, **body.model_dump()},
    )


@router.get("/api/grids/{grid_id}/cells/{row_id}/{column_id}")
async def get_grid_cell(
    grid_id: str, row_id: str, column_id: str, user: str = Depends(current_user)
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    _check_id(row_id, _ROW_ID_RE, "row id")
    _check_id(column_id, _COL_ID_RE, "column id")
    return await svc.core(
        "GET", f"/v1/grids/{grid_id}/cells/{row_id}/{column_id}", params={"viewer": user}
    )


@router.post("/api/grids/{grid_id}/cells/{row_id}/{column_id}")
async def change_grid_cell(
    grid_id: str,
    row_id: str,
    column_id: str,
    body: GridCellChangeBody,
    user: str = Depends(current_user),
) -> dict:
    _check_id(grid_id, _GRID_ID_RE, "grid id")
    _check_id(row_id, _ROW_ID_RE, "row id")
    _check_id(column_id, _COL_ID_RE, "column id")
    return await svc.core(
        "POST",
        f"/v1/grids/{grid_id}/cells/{row_id}/{column_id}",
        json={"actor": user, **body.model_dump()},
    )


@router.post("/api/grids/{grid_id}/export")
async def export_grid_excel(
    grid_id: str,
    save: bool = True,
    user: str = Depends(current_user),
) -> Response:
    """Export a review grid to Excel with live formulas, saving it to the room through core when permitted."""
    _check_id(grid_id, _GRID_ID_RE, "grid id")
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
