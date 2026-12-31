from __future__ import annotations

import re
from typing import Any

from edge_api.office.pptx_catalog.archive import _parse_xml, _rel_path, _resolve_target
from edge_api.office.pptx_catalog.icons import (
    _el_box,
    _el_cnvpr,
    _el_has_disallowed_icon_xml,
    _el_icon_media_safe,
    _el_text,
)
from edge_api.office.pptx_catalog.limits import (
    _GENERIC_SHAPE_NAME_RE,
    _ICON_MIN_EMU,
    _MAX_HARVESTED_ICONS,
    _NS_A,
    _NS_ASVG,
    _NS_OREL,
    _NS_P,
    _NS_REL,
    _REL_SLIDE_LAYOUT,
    _TRIVIAL_PRST_GEOMS,
)
from edge_api.office.pptx_catalog.text import _clean, _icon_tokens, _slug_icon


def _add_icon_candidate(candidates: list[dict[str, Any]], child, tag, box, cnv, sid, aspect_ic) -> None:
    descr = _clean(cnv.get("descr"), 200)
    title_attr = _clean(cnv.get("title"), 80)
    raw_name = _clean(cnv.get("name"), 80)
    meaningful_name = (
        raw_name if (len(raw_name) >= 2 and _GENERIC_SHAPE_NAME_RE.fullmatch(raw_name) is None) else ""
    )

    kind: str | None = None
    if tag == "pic":
        bf = child.find(f"{{{_NS_P}}}blipFill")
        blip = bf.find(f"{{{_NS_A}}}blip") if bf is not None else None
        if blip is None or not (blip.get(f"{{{_NS_OREL}}}embed") or "").strip():
            return
        kind = "svg_picture" if blip.find(f".//{{{_NS_ASVG}}}svgBlip") is not None else "raster_picture"
    elif tag == "grpSp":
        has_vis = (
            child.find(f".//{{{_NS_A}}}custGeom") is not None
            or child.find(f".//{{{_NS_A}}}prstGeom") is not None
            or child.find(f".//{{{_NS_P}}}pic") is not None
        )
        if not has_vis:
            return
        kind = "vector_group"
        if not descr and not title_attr and not meaningful_name:
            for scnv in child.findall(f".//{{{_NS_P}}}cNvPr"):
                if scnv is cnv:
                    continue
                sd, st, sn = (
                    _clean(scnv.get("descr"), 200),
                    _clean(scnv.get("title"), 80),
                    _clean(scnv.get("name"), 80),
                )
                if sd and not descr:
                    descr = sd
                if st and not title_attr:
                    title_attr = st
                if len(sn) >= 2 and _GENERIC_SHAPE_NAME_RE.fullmatch(sn) is None and not meaningful_name:
                    meaningful_name = sn
                if descr or title_attr:
                    break
        gtxt = _el_text(child)
        if gtxt and 2 <= len(gtxt) <= 48 and not title_attr and not meaningful_name:
            meaningful_name = gtxt
    else:
        sp_pr = child.find(f"{{{_NS_P}}}spPr")
        has_cust = sp_pr is not None and sp_pr.find(f"{{{_NS_A}}}custGeom") is not None
        prst_el = sp_pr.find(f"{{{_NS_A}}}prstGeom") if sp_pr is not None else None
        prst = (prst_el.get("prst") or "") if prst_el is not None else ""
        if not has_cust and (not prst or (prst in _TRIVIAL_PRST_GEOMS and not descr and not title_attr)):
            return
        if len(_el_text(child)) > 3:
            return
        kind = "vector_shape"

    candidates.append(
        {
            "sid": sid,
            "kind": kind,
            "box": box,
            "aspect": aspect_ic,
            "descr": descr,
            "title": title_attr,
            "name": meaningful_name,
        }
    )


def _collect_icon_candidates(
    entry_sizes,
    slide_w,
    max_w,
    max_h,
    spath,
    sp_tree,
    slide_rels,
    candidates: list[dict[str, Any]],
    captions: list[tuple[int, int, int, int, str]],
) -> None:
    for child in sp_tree:
        tag = child.tag.rsplit("}", 1)[-1]
        if tag not in ("sp", "grpSp", "pic") or child.find(f".//{{{_NS_P}}}ph") is not None:
            continue
        box = _el_box(child)
        cnv = _el_cnvpr(child)
        if box is None or cnv is None:
            continue
        sid = (cnv.get("id") or "").strip()
        if not sid:
            continue
        x, y, cx, cy = box

        if tag == "sp":
            txt = _el_text(child)
            sp_pr = child.find(f"{{{_NS_P}}}spPr")
            has_cust = sp_pr is not None and sp_pr.find(f"{{{_NS_A}}}custGeom") is not None
            prst_el = sp_pr.find(f"{{{_NS_A}}}prstGeom") if sp_pr is not None else None
            prst = (prst_el.get("prst") or "") if prst_el is not None else ""
            if txt and not has_cust and (not prst or prst in _TRIVIAL_PRST_GEOMS):
                if 2 <= len(txt) <= 64 and cy <= 680_000 and cx <= int(slide_w * 0.35):
                    captions.append((x, y, cx, cy, txt))
                continue

        if not (_ICON_MIN_EMU <= cx <= max_w and _ICON_MIN_EMU <= cy <= max_h):
            continue
        aspect_ic = cx / float(cy)
        if not (0.35 <= aspect_ic <= 2.85):
            continue

        if _el_has_disallowed_icon_xml(child):
            continue
        if not _el_icon_media_safe(child, entry_sizes, spath, slide_rels):
            continue

        _add_icon_candidate(candidates, child, tag, box, cnv, sid, aspect_ic)


def _name_and_keep_icons(
    icons: list[dict[str, Any]],
    used_icon_ids: set[str],
    s_idx,
    slide_heading,
    candidates: list[dict[str, Any]],
    captions: list[tuple[int, int, int, int, str]],
    is_icon_sheet,
):
    if is_icon_sheet and captions:
        used_caps: set[int] = set()
        candidates.sort(key=lambda c: (c["box"][1] // 200_000, c["box"][0]))
        for cand in candidates:
            ix, iy, icx, icy = cand["box"]
            icx_mid, ibot = ix + icx / 2.0, iy + icy
            best_ci, best_d = None, float("inf")
            for ci, (cx0, cy0, ccx, _, _) in enumerate(captions):
                if ci in used_caps:
                    continue
                dx = abs((cx0 + ccx / 2.0) - icx_mid)
                dy = cy0 - ibot
                if dx <= max(icx * 1.15, ccx * 0.65, 550_000) and -150_000 <= dy <= 680_000:
                    d = dx + max(0.0, dy) * 1.5
                    if d < best_d:
                        best_d, best_ci = d, ci
            if best_ci is not None:
                used_caps.add(best_ci)
                cand["caption"] = captions[best_ci][4]

    slide_ic_count = 0
    for cand in candidates:
        if len(icons) >= _MAX_HARVESTED_ICONS:
            break
        descr = cand["descr"]
        title_attr = cand["title"]
        caption = cand.get("caption", "")
        label = title_attr or caption or cand["name"] or (descr[:64] if descr else "")
        if not label:
            continue
        alt_text = descr or (
            f"{title_attr}: {caption}"
            if title_attr and caption and title_attr.lower() != caption.lower()
            else label
        )
        clean_lbl = re.sub(r"^(?:icon\s*[-:_]\s*|ic_)", "", label, flags=re.IGNORECASE).strip() or label
        base_slug = _slug_icon(clean_lbl)
        ic_id = base_slug
        sfx = 2
        while ic_id in used_icon_ids:
            ic_id = f"{base_slug[:42]}_{sfx}"
            sfx += 1
        used_icon_ids.add(ic_id)
        cat = slide_heading if is_icon_sheet else ""
        tags = _icon_tokens(f"{clean_lbl} {alt_text}")[:10]
        icons.append(
            {
                "id": ic_id,
                "label": clean_lbl[:80],
                **({"alt_text": alt_text[:200]} if alt_text and alt_text != clean_lbl else {}),
                **({"category": cat[:64]} if cat else {}),
                "kind": cand["kind"],
                "slide_index": s_idx,
                "shape_id": cand["sid"],
                "aspect_ratio": round(cand["aspect"], 3),
                **({"tags": tags} if tags else {}),
            }
        )
        slide_ic_count += 1
    return slide_ic_count


def _record_slide_icons(
    parts,
    layout_by_part: dict[str, dict[str, Any]],
    icons: list[dict[str, Any]],
    used_icon_ids: set[str],
    sample_slides: list[dict[str, Any]],
    s_idx,
    spath,
    sp_tree,
    slide_heading,
    title_hints_icons,
    candidates: list[dict[str, Any]],
    captions: list[tuple[int, int, int, int, str]],
) -> None:
    has_long_prose = any(len(_el_text(sp)) > 80 for sp in sp_tree.findall(f"{{{_NS_P}}}sp"))
    is_icon_sheet = (title_hints_icons and len(candidates) >= 2) or (
        len(candidates) >= 6 and not has_long_prose
    )
    slide_ic_count = _name_and_keep_icons(
        icons, used_icon_ids, s_idx, slide_heading, candidates, captions, is_icon_sheet
    )

    if s_idx < 20 or (is_icon_sheet and slide_ic_count >= 2 and len(sample_slides) < 30):
        slay_name, slay_role = "Unknown", "blank"
        srp = _rel_path(spath)
        if srp in parts:
            try:
                for rel in _parse_xml(parts[srp]).findall(f"{{{_NS_REL}}}Relationship"):
                    if rel.get("Type") == _REL_SLIDE_LAYOUT:
                        ld = layout_by_part.get(_resolve_target(spath, rel.get("Target", "")))
                        if ld:
                            slay_name, slay_role = ld["name"], ld["role"]
                        break
            except Exception:
                pass
        sample_slides.append(
            {
                "slide_index": s_idx,
                "layout_name": slay_name,
                "layout_role": slay_role,
                "title": slide_heading,
                **(
                    {"is_icon_sheet": True, "icon_count": slide_ic_count}
                    if is_icon_sheet and slide_ic_count >= 2
                    else {}
                ),
            }
        )
