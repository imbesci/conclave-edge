from __future__ import annotations

from typing import Any

from fastapi import HTTPException, Request
from starlette.datastructures import UploadFile

from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.routes.slide_packs.form_fields import _USER, _parse_bool, _parse_tags
from edge_api.routes.slide_packs.router import router
from edge_api.routes.slide_packs.storing import (
    _check_pack_budget,
    _cleanup_uris,
    _store_fonts,
    _store_logo,
    _store_template,
)


@router.post("/api/slide-packs", status_code=201)
async def create_slide_pack(request: Request, user: str = _USER) -> dict[str, Any]:
    await svc.core("GET", "/v1/slide-packs/authorize", params={"actor": user})
    form = await request.form()
    scope_val = str(form.get("scope") or "global").strip().lower()
    div_id = str(form.get("division_id") or "").strip() or None
    grp_id = str(form.get("group_id") or "").strip() or None
    sp_id = str(form.get("space_id") or "").strip() or None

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

        font_uploads = [
            item for item in form.getlist("fonts") if isinstance(item, UploadFile) and item.filename
        ]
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

    try:
        return await svc.core("POST", "/v1/slide-packs", json=payload)
    except Upstream as exc:
        if 400 <= exc.status < 500:
            await _cleanup_uris(stored_uris)
        raise
