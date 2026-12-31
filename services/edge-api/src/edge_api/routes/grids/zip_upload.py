from __future__ import annotations

import asyncio
import hashlib
import os
import tempfile
import zipfile
import zlib
from pathlib import Path
from typing import Annotated, Any

from fastapi import Depends, File, Form, HTTPException, UploadFile

from edge_api.auth.current import current_user
from edge_api.background.file_reader import wake_reader
from edge_api.clients.artifact_storage import delete_artifact, write_artifact_from_path
from edge_api.deps import _space_for, svc
from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.operations import validate_ooxml_headers_batch_isolated
from edge_api.routes.grids.router import router
from edge_api.uploads.limits import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_BYTES,
    MAX_ZIP_ENTRIES,
    MAX_ZIP_TOTAL_UNCOMPRESSED,
    MAX_ZIP_UPLOAD_BYTES,
)
from edge_api.uploads.names import check_upload_head, distinct_names, sanitize_filename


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
