"""Corporate PowerPoint Slide Pack management routes (upload, inspect, update defaults, download, archive)."""

from __future__ import annotations

import contextlib
import json
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.datastructures import UploadFile

from ..auth import current_user
from ..clients import (
    OutsideStorageError,
    Upstream,
    artifact_file_path,
    delete_artifact,
    open_artifact,
    stream_upload_to_storage,
)
from ..deps import svc
from ..doc_worker import DocWorkerError, index_slide_pack_isolated, validate_slide_pack_logo_isolated
from ..pptx_catalog import MAX_TEMPLATE_BYTES, validate_font_head, validate_logo_head
from ..uploads import content_disposition, sanitize_filename

router = APIRouter()
_USER = Depends(current_user)

_PACK_ID_RE = re.compile(r"^spk_[a-z0-9]{6,40}$")
_MAX_LOGO_BYTES = 5_000_000
_MAX_FONT_BYTES = 4_000_000
_MAX_FONTS = 4
_MAX_PACK_TOTAL_BYTES = MAX_TEMPLATE_BYTES  # H4: matches sandbox's 9.5 MB aggregate PPTX asset budget


def _check_pack_id(pack_id: str) -> str:
    if not _PACK_ID_RE.fullmatch(pack_id):
        raise HTTPException(404, "slide pack not found")
    return pack_id


def _strip_sha256_prefix(sha: str) -> str:
    """Strip `sha256:` prefix returned by `stream_upload_to_storage` to match core's 64-hex contract (C2)."""
    s = str(sha or "").strip().lower()
    return s.removeprefix("sha256:")


def _parse_bool(raw: Any, default: bool = False) -> bool:
    if raw is None or raw == "":
        return default
    if isinstance(raw, bool):
        return raw
    return str(raw).strip().lower() in ("1", "true", "yes", "on")


def _parse_tags(raw: Any) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()][:16]
    s = str(raw).strip()
    if s.startswith("["):
        with contextlib.suppress(ValueError, TypeError):
            arr = json.loads(s)
            if isinstance(arr, list):
                return [str(x).strip() for x in arr if str(x).strip()][:16]
    return [t.strip() for t in s.split(",") if t.strip()][:16]


async def _cleanup_uris(uris: list[str] | None) -> None:
    for u in uris or []:
        if isinstance(u, str) and u:
            with contextlib.suppress(Exception):
                await delete_artifact(u)


async def _stored_blob_size(uri: str | None) -> int:
    """Measure the exact byte size of an existing stored slide-pack asset for PATCH budget checks (v2 M2)."""
    if not uri:
        return 0
    try:
        size, stream = await open_artifact(uri)
        with contextlib.suppress(Exception):
            await stream.aclose()
        return max(0, int(size))
    except (FileNotFoundError, OutsideStorageError, OSError):
        return 0


def _check_pack_budget(total_bytes: int) -> None:
    if total_bytes > _MAX_PACK_TOTAL_BYTES:
        raise HTTPException(
            413,
            f"slide pack assets combined ({total_bytes} bytes) exceed maximum pack budget ({_MAX_PACK_TOTAL_BYTES / 1_000_000:.1f} MB)",
        )


async def _store_template(upload: UploadFile, stored_uris: list[str]) -> tuple[str, str, str, int, dict[str, Any]]:
    fname = sanitize_filename(upload.filename or "template.potx")
    if not fname.lower().endswith((".pptx", ".potx")):
        raise HTTPException(400, "slide pack template must be a .pptx or .potx file")
    try:
        uri, size_bytes, sha, head = await stream_upload_to_storage(
            "slide-packs", 0, fname, upload, max_bytes=MAX_TEMPLATE_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    stored_uris.append(uri)
    if size_bytes <= 0 or head[:4] != b"PK\x03\x04":
        raise HTTPException(400, "slide pack template must be a valid OOXML .pptx or .potx file")
    try:
        async with artifact_file_path(uri) as path:
            catalog = await index_slide_pack_isolated(path, fname)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, "Could not inspect this PowerPoint template right now. Please try again.") from exc
    return uri, fname, _strip_sha256_prefix(sha), size_bytes, catalog


async def _store_logo(upload: UploadFile, stored_uris: list[str], label: str) -> tuple[str, str, str, int]:
    fname = sanitize_filename(upload.filename or f"{label}.png")
    if not fname.lower().endswith((".png", ".jpg", ".jpeg")):
        raise HTTPException(400, f"{label} must be a .png or .jpg image")
    try:
        uri, size_bytes, sha, head = await stream_upload_to_storage(
            "slide-packs", 0, fname, upload, max_bytes=_MAX_LOGO_BYTES
        )
    except OverflowError as exc:
        raise HTTPException(413, str(exc)) from exc
    stored_uris.append(uri)
    if size_bytes <= 0:
        raise HTTPException(400, f"{label} is empty")
    try:
        validate_logo_head(head)
        # H4: Full Pillow decode & 25 MP dimension check inside isolated doc_worker
        async with artifact_file_path(uri) as path:
            await validate_slide_pack_logo_isolated(path)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except DocWorkerError as exc:
        raise HTTPException(503, f"Could not validate {label} right now. Please try again.") from exc
    return uri, fname, _strip_sha256_prefix(sha), size_bytes


async def _store_fonts(uploads: list[UploadFile], stored_uris: list[str]) -> list[dict[str, Any]]:
    if len(uploads) > _MAX_FONTS:
        raise HTTPException(400, f"at most {_MAX_FONTS} font files may be attached per slide pack")
    out: list[dict[str, Any]] = []
    for f in uploads:
        fname = sanitize_filename(f.filename or "brand.ttf")
        if not fname.lower().endswith((".ttf", ".otf")):
            raise HTTPException(400, "custom fonts must be .ttf or .otf files")
        try:
            uri, size_bytes, sha, head = await stream_upload_to_storage(
                "slide-packs", 0, fname, f, max_bytes=_MAX_FONT_BYTES
            )
        except OverflowError as exc:
            raise HTTPException(413, str(exc)) from exc
        stored_uris.append(uri)
        try:
            validate_font_head(head)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        out.append({"uri": uri, "filename": fname, "sha256": _strip_sha256_prefix(sha), "size_bytes": size_bytes})
    return out


@router.get("/api/slide-packs")
async def list_slide_packs(
    scope: str | None = None,
    space_id: str | None = None,
    q: str | None = None,
    user: str = _USER,
) -> dict[str, Any]:
    params: dict[str, Any] = {"viewer": user}
    if scope:
        params["scope"] = scope
    if space_id:
        params["space_id"] = space_id
    if q:
        params["q"] = q
    return await svc.core("GET", "/v1/slide-packs", params=params)


@router.get("/api/slide-packs/{pack_id}")
async def get_slide_pack(pack_id: str, user: str = _USER) -> dict[str, Any]:
    _check_pack_id(pack_id)
    return await svc.core("GET", f"/v1/slide-packs/{pack_id}", params={"viewer": user})


@router.post("/api/slide-packs", status_code=201)
async def create_slide_pack(request: Request, user: str = _USER) -> dict[str, Any]:
    # M10: Pre-check that the caller can manage at least one scope before reading multipart uploads.
    await svc.core("GET", "/v1/slide-packs/authorize", params={"actor": user})
    form = await request.form()
    scope_val = str(form.get("scope") or "global").strip().lower()
    div_id = str(form.get("division_id") or "").strip() or None
    grp_id = str(form.get("group_id") or "").strip() or None
    sp_id = str(form.get("space_id") or "").strip() or None

    # M10: Authorize target scope BEFORE writing any blob to storage or spawning doc_worker!
    auth_params: dict[str, Any] = {"actor": user, "scope": scope_val}
    if div_id:
        auth_params["division_id"] = div_id
    if grp_id:
        auth_params["group_id"] = grp_id
    if sp_id:
        auth_params["space_id"] = sp_id
    await svc.core("GET", "/v1/slide-packs/authorize", params=auth_params)

    tpl = form.get("template")
    if not isinstance(tpl, UploadFile) or not tpl.filename:
        raise HTTPException(400, "template file (.pptx or .potx) is required")

    stored_uris: list[str] = []
    try:
        tpl_uri, tpl_fname, tpl_sha, tpl_size, catalog = await _store_template(tpl, stored_uris)
        total_bytes = tpl_size

        logo_light = form.get("logo_light")
        ll_uri = ll_fname = ll_sha = None
        if isinstance(logo_light, UploadFile) and logo_light.filename:
            ll_uri, ll_fname, ll_sha, ll_size = await _store_logo(logo_light, stored_uris, "light logo")
            total_bytes += ll_size
            _check_pack_budget(total_bytes)

        logo_dark = form.get("logo_dark")
        ld_uri = ld_fname = ld_sha = None
        if isinstance(logo_dark, UploadFile) and logo_dark.filename:
            ld_uri, ld_fname, ld_sha, ld_size = await _store_logo(logo_dark, stored_uris, "dark logo")
            total_bytes += ld_size
            _check_pack_budget(total_bytes)

        font_uploads = [item for item in form.getlist("fonts") if isinstance(item, UploadFile) and item.filename]
        fonts = await _store_fonts(font_uploads, stored_uris)
        total_bytes += sum(int(f["size_bytes"]) for f in fonts)
        _check_pack_budget(total_bytes)

        raw_w = str(form.get("logo_width_in") or "").strip()
        logo_width_in = None
        if raw_w:
            try:
                logo_width_in = float(raw_w)
            except ValueError as exc:
                raise HTTPException(400, "logo_width_in must be a number") from exc

        payload: dict[str, Any] = {
            "actor": user,
            "slug": str(form.get("slug") or "").strip().lower(),
            "scope": scope_val,
            "division_id": div_id,
            "group_id": grp_id,
            "space_id": sp_id,
            "name": str(form.get("name") or "").strip(),
            "description": str(form.get("description") or "").strip(),
            "when_to_use": str(form.get("when_to_use") or "").strip(),
            "tags": _parse_tags(form.get("tags")),
            "is_default": _parse_bool(form.get("is_default"), False),
            "enabled": _parse_bool(form.get("enabled"), True),
            "template_uri": tpl_uri,
            "template_filename": tpl_fname,
            "template_sha256": tpl_sha,
            "template_size_bytes": tpl_size,
            "logo_light_uri": ll_uri,
            "logo_light_filename": ll_fname,
            "logo_light_sha256": ll_sha,
            "logo_dark_uri": ld_uri,
            "logo_dark_filename": ld_fname,
            "logo_dark_sha256": ld_sha,
            "logo_position": str(form.get("logo_position") or "top_right").strip(),
            "logo_width_in": logo_width_in,
            "brand_name": str(form.get("brand_name") or "").strip(),
            "footer_text": str(form.get("footer_text") or "").strip(),
            "fonts": fonts,
            "catalog": catalog,
        }
    except BaseException:
        await _cleanup_uris(stored_uris)
        raise

    # M9: Only delete newly uploaded blobs if core definitively rejects with 4xx (never on timeout/5xx where core may have committed).
    try:
        return await svc.core("POST", "/v1/slide-packs", json=payload)
    except Upstream as exc:
        if 400 <= exc.status < 500:
            await _cleanup_uris(stored_uris)
        raise


@router.patch("/api/slide-packs/{pack_id}")
async def patch_slide_pack(pack_id: str, request: Request, user: str = _USER) -> dict[str, Any]:
    _check_pack_id(pack_id)
    ct = (request.headers.get("content-type") or "").lower()
    if ct.startswith("application/json"):
        body = await request.json()
        if not isinstance(body, dict):
            raise HTTPException(400, "JSON body must be an object")
        # Never allow browser JSON callers to supply raw storage URIs directly.
        safe_keys = {
            "slug",
            "name",
            "description",
            "when_to_use",
            "tags",
            "is_default",
            "enabled",
            "logo_position",
            "logo_width_in",
            "clear_logo_width",
            "brand_name",
            "footer_text",
            "clear_logo_light",
            "clear_logo_dark",
        }
        payload = {k: v for k, v in body.items() if k in safe_keys}
        payload["actor"] = user
        res = await svc.core("PATCH", f"/v1/slide-packs/{pack_id}", json=payload)
        replaced_uris = res.pop("replaced_uris", None) if isinstance(res, dict) else None
        if replaced_uris:
            await _cleanup_uris(replaced_uris)
        return res

    # M10: Authorize BEFORE reading multipart body, writing blobs, or spawning doc_worker!
    await svc.core("GET", "/v1/slide-packs/authorize", params={"actor": user, "pack_id": pack_id})
    form = await request.form()
    stored_uris: list[str] = []
    try:
        payload = {"actor": user}
        for field in ("slug", "name", "description", "when_to_use", "logo_position", "brand_name", "footer_text"):
            if field in form:
                payload[field] = str(form.get(field) or "").strip()
        if "tags" in form:
            payload["tags"] = _parse_tags(form.get("tags"))
        if "is_default" in form:
            payload["is_default"] = _parse_bool(form.get("is_default"))
        if "enabled" in form:
            payload["enabled"] = _parse_bool(form.get("enabled"), True)
        if "clear_logo_light" in form:
            payload["clear_logo_light"] = _parse_bool(form.get("clear_logo_light"))
        if "clear_logo_dark" in form:
            payload["clear_logo_dark"] = _parse_bool(form.get("clear_logo_dark"))
        if "clear_logo_width" in form:
            payload["clear_logo_width"] = _parse_bool(form.get("clear_logo_width"))
        if "logo_width_in" in form and str(form.get("logo_width_in") or "").strip():
            try:
                payload["logo_width_in"] = float(str(form.get("logo_width_in")).strip())
            except ValueError as exc:
                raise HTTPException(400, "logo_width_in must be a number") from exc

        tpl = form.get("template")
        replacing_tpl = isinstance(tpl, UploadFile) and bool(tpl.filename)
        logo_light = form.get("logo_light")
        replacing_ll = isinstance(logo_light, UploadFile) and bool(logo_light.filename)
        logo_dark = form.get("logo_dark")
        replacing_ld = isinstance(logo_dark, UploadFile) and bool(logo_dark.filename)
        font_uploads = [item for item in form.getlist("fonts") if isinstance(item, UploadFile) and item.filename]
        replacing_fonts = bool(font_uploads)

        # v2 M2: Sum EVERY kept asset (template + kept light/dark logos + kept fonts) so PATCH cannot bypass 9.5 MB cap!
        total_bytes = 0
        if not (replacing_tpl and replacing_ll and replacing_ld and replacing_fonts):
            existing = await svc.core(
                "GET", f"/v1/slide-packs/{pack_id}", params={"viewer": user, "include_uris": "true"}
            )
            if isinstance(existing, dict):
                if not replacing_tpl:
                    total_bytes += int(existing.get("template_size_bytes") or 0)
                if not replacing_ll and not payload.get("clear_logo_light") and existing.get("logo_light_uri"):
                    total_bytes += await _stored_blob_size(str(existing["logo_light_uri"]))
                if not replacing_ld and not payload.get("clear_logo_dark") and existing.get("logo_dark_uri"):
                    total_bytes += await _stored_blob_size(str(existing["logo_dark_uri"]))
                if not replacing_fonts and isinstance(existing.get("fonts"), list):
                    for ef in existing["fonts"]:
                        if isinstance(ef, dict):
                            if ef.get("size_bytes"):
                                total_bytes += int(ef["size_bytes"])
                            elif ef.get("uri"):
                                total_bytes += await _stored_blob_size(str(ef["uri"]))

        if replacing_tpl:
            assert isinstance(tpl, UploadFile)
            tpl_uri, tpl_fname, tpl_sha, tpl_size, catalog = await _store_template(tpl, stored_uris)
            total_bytes += tpl_size
            _check_pack_budget(total_bytes)
            payload.update(
                {
                    "template_uri": tpl_uri,
                    "template_filename": tpl_fname,
                    "template_sha256": tpl_sha,
                    "template_size_bytes": tpl_size,
                    "catalog": catalog,
                }
            )
        if replacing_ll:
            assert isinstance(logo_light, UploadFile)
            ll_uri, ll_fname, ll_sha, ll_size = await _store_logo(logo_light, stored_uris, "light logo")
            total_bytes += ll_size
            _check_pack_budget(total_bytes)
            payload.update({"logo_light_uri": ll_uri, "logo_light_filename": ll_fname, "logo_light_sha256": ll_sha})
        if replacing_ld:
            assert isinstance(logo_dark, UploadFile)
            ld_uri, ld_fname, ld_sha, ld_size = await _store_logo(logo_dark, stored_uris, "dark logo")
            total_bytes += ld_size
            _check_pack_budget(total_bytes)
            payload.update({"logo_dark_uri": ld_uri, "logo_dark_filename": ld_fname, "logo_dark_sha256": ld_sha})
        if replacing_fonts:
            fonts = await _store_fonts(font_uploads, stored_uris)
            total_bytes += sum(int(f["size_bytes"]) for f in fonts)
            _check_pack_budget(total_bytes)
            payload["fonts"] = fonts
    except BaseException:
        await _cleanup_uris(stored_uris)
        raise

    # M9: Cleanup newly uploaded blobs only on definitive 4xx; after core commits, delete replaced old blobs!
    try:
        res = await svc.core("PATCH", f"/v1/slide-packs/{pack_id}", json=payload)
    except Upstream as exc:
        if 400 <= exc.status < 500:
            await _cleanup_uris(stored_uris)
        raise
    replaced_uris = res.pop("replaced_uris", None) if isinstance(res, dict) else None
    if replaced_uris:
        await _cleanup_uris(replaced_uris)
    return res


@router.delete("/api/slide-packs/{pack_id}")
async def archive_slide_pack(pack_id: str, user: str = _USER) -> dict[str, Any]:
    _check_pack_id(pack_id)
    res = await svc.core("DELETE", f"/v1/slide-packs/{pack_id}", params={"actor": user})
    archived_uris = res.pop("archived_uris", None) if isinstance(res, dict) else None
    if archived_uris:
        await _cleanup_uris(archived_uris)
    return res


@router.get("/api/slide-packs/{pack_id}/download")
async def download_slide_pack(pack_id: str, user: str = _USER) -> StreamingResponse:
    _check_pack_id(pack_id)
    pack = await svc.core(
        "GET",
        f"/v1/slide-packs/{pack_id}",
        params={"viewer": user, "include_uris": "true"},
    )
    uri = pack.get("template_uri")
    if not uri:
        raise HTTPException(404, "slide pack file not found")
    fname = str(pack.get("template_filename") or f"{pack.get('slug', 'slide-pack')}.potx")
    media_type = (
        "application/vnd.openxmlformats-officedocument.presentationml.template"
        if fname.lower().endswith(".potx")
        else "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    )
    try:
        size, stream = await open_artifact(uri)
    except (FileNotFoundError, OutsideStorageError) as exc:
        raise HTTPException(404, "slide pack file not found") from exc
    return StreamingResponse(
        stream,
        media_type=media_type,
        headers={
            "Content-Disposition": content_disposition("attachment", fname),
            "Content-Length": str(size),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )
