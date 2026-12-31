from __future__ import annotations

from typing import Any

from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.datastructures import UploadFile

from edge_api.clients.artifact_storage import OutsideStorageError, open_artifact
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.routes.slide_packs.form_fields import _USER, _check_pack_id, _parse_bool, _parse_tags
from edge_api.routes.slide_packs.router import router
from edge_api.routes.slide_packs.storing import (
    _check_pack_budget,
    _cleanup_uris,
    _store_fonts,
    _store_logo,
    _store_template,
    _stored_blob_size,
)
from edge_api.uploads.names import content_disposition


@router.patch("/api/slide-packs/{pack_id}")
async def patch_slide_pack(pack_id: str, request: Request, user: str = _USER) -> dict[str, Any]:
    _check_pack_id(pack_id)
    ct = (request.headers.get("content-type") or "").lower()
    if ct.startswith("application/json"):
        body = await request.json()
        if not isinstance(body, dict):
            raise HTTPException(400, "JSON body must be an object")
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

    await svc.core("GET", "/v1/slide-packs/authorize", params={"actor": user, "pack_id": pack_id})
    form = await request.form()
    stored_uris: list[str] = []
    try:
        payload = {"actor": user}
        for field in (
            "slug",
            "name",
            "description",
            "when_to_use",
            "logo_position",
            "brand_name",
            "footer_text",
        ):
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
        font_uploads = [
            item for item in form.getlist("fonts") if isinstance(item, UploadFile) and item.filename
        ]
        replacing_fonts = bool(font_uploads)

        total_bytes = 0
        if not (replacing_tpl and replacing_ll and replacing_ld and replacing_fonts):
            existing = await svc.core(
                "GET", f"/v1/slide-packs/{pack_id}", params={"viewer": user, "include_uris": "true"}
            )
            if isinstance(existing, dict):
                if not replacing_tpl:
                    total_bytes += int(existing.get("template_size_bytes") or 0)
                if (
                    not replacing_ll
                    and not payload.get("clear_logo_light")
                    and existing.get("logo_light_uri")
                ):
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
            payload.update(
                {"logo_light_uri": ll_uri, "logo_light_filename": ll_fname, "logo_light_sha256": ll_sha}
            )
        if replacing_ld:
            assert isinstance(logo_dark, UploadFile)
            ld_uri, ld_fname, ld_sha, ld_size = await _store_logo(logo_dark, stored_uris, "dark logo")
            total_bytes += ld_size
            _check_pack_budget(total_bytes)
            payload.update(
                {"logo_dark_uri": ld_uri, "logo_dark_filename": ld_fname, "logo_dark_sha256": ld_sha}
            )
        if replacing_fonts:
            fonts = await _store_fonts(font_uploads, stored_uris)
            total_bytes += sum(int(f["size_bytes"]) for f in fonts)
            _check_pack_budget(total_bytes)
            payload["fonts"] = fonts
    except BaseException:
        await _cleanup_uris(stored_uris)
        raise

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
