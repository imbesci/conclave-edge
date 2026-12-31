from __future__ import annotations

import posixpath
import re
from pathlib import Path
from typing import Any

from lxml import etree as LET

from edge_api.office.pptx_catalog.archive import (
    _load_bounded_zip,
    _parse_xml,
    _rel_map_for_slide,
    _rel_path,
    _resolve_target,
)
from edge_api.office.pptx_catalog.icons import (
    _el_box,
    _el_cnvpr,
    _el_has_disallowed_icon_xml,
    _el_icon_media_safe,
    _el_text,
    _extract_slide_heading,
)
from edge_api.office.pptx_catalog.limits import (
    _GENERIC_SHAPE_NAME_RE,
    _HEX6_RE,
    _ICON_MAX_EMU,
    _ICON_MIN_EMU,
    _ICON_SHEET_KEYWORDS,
    _MAX_HARVESTED_ICONS,
    _NS_A,
    _NS_ASVG,
    _NS_OREL,
    _NS_P,
    _NS_REL,
    _REL_SLIDE_LAYOUT,
    _REL_SLIDE_MASTER,
    _REL_THEME,
    _TRIVIAL_PRST_GEOMS,
)
from edge_api.office.pptx_catalog.text import _clean, _icon_tokens, _slug_icon


def _infer_layout_role(
    ltype: str,
    lname: str,
    ph_specs: list[tuple[str, int, int]],
    *,
    slide_w: int = 12_192_000,
    slide_h: int = 6_858_000,
) -> str:
    lt = (ltype or "").strip().lower()
    ln = (lname or "").strip().lower()
    ph_types = {t for t, _, _ in ph_specs}
    text_phs = [(t, cx, cy) for t, cx, cy in ph_specs if t in ("body", "obj", "tbl", "chart")]
    pic_phs = [(t, cx, cy) for t, cx, cy in ph_specs if t == "pic"]
    content_phs = text_phs + pic_phs

    real_body_phs = [
        (t, cx, cy)
        for t, cx, cy in text_phs
        if (cx <= 0 or cy <= 0) or (cx >= int(slide_w * 0.25) and cy >= int(slide_h * 0.28))
    ]

    if (
        lt in ("title", "ctrtitle")
        or "ctrTitle" in ph_types
        or any(k in ln for k in ("title slide", "cover", "front page"))
    ):
        return "cover"
    if lt in ("sechead", "sechdr") or any(k in ln for k in ("section", "divider", "chapter")):
        return "section"
    if (
        lt == "blank"
        or ln == "blank"
        or (not content_phs and "title" not in ph_types and "ctrTitle" not in ph_types)
    ):
        return "blank"
    if lt in ("pictx", "txandmedia") or (pic_phs and len(text_phs) <= 1):
        return "picture"
    if (
        lt in ("twoobj", "twotxtwoobj", "objtx", "txandobj", "objandtwoobj", "twoobjandobj")
        or len(real_body_phs) >= 2
    ) and (len(real_body_phs) >= 2 or any(k in ln for k in ("two", "2 col", "comparison", "split"))):
        return "two_column"
    if lt == "titleonly" or ("title" in ph_types and not content_phs) or "title only" in ln:
        return "title_only"
    if lt in ("obj", "tx", "chart", "tbl", "dgm", "chartandtx"):
        return "content"
    if "title" in ph_types and real_body_phs:
        title_cx = next((cx for t, cx, _ in ph_specs if t == "title"), 0)
        if title_cx <= 0 or title_cx >= int(slide_w * 0.45):
            return "content"
    return "custom"


def _read_masters(
    parts,
    master_parts: list[str],
    theme_name,
    clr_scheme: dict[str, str],
    major_font,
    minor_font,
    ordered_layouts: list[str],
    seen_layouts: set[str],
):
    for mi, mpart in enumerate(master_parts):
        mrp = _rel_path(mpart)
        if mrp not in parts:
            continue
        try:
            mr_root = _parse_xml(parts[mrp])
        except Exception:
            continue
        for rel in mr_root.findall(f"{{{_NS_REL}}}Relationship"):
            if (rel.get("TargetMode") or "").lower() == "external":
                continue
            rt = rel.get("Type", "")
            tgt = _resolve_target(mpart, rel.get("Target", ""))
            if rt == _REL_SLIDE_LAYOUT and tgt in parts and tgt not in seen_layouts:
                seen_layouts.add(tgt)
                ordered_layouts.append(tgt)
            elif mi == 0 and rt == _REL_THEME and tgt in parts:
                try:
                    troot = _parse_xml(parts[tgt])
                    theme_name = _clean(troot.get("name"), 64) or theme_name
                    cs = troot.find(f".//{{{_NS_A}}}clrScheme")
                    if cs is not None:
                        for slot in cs:
                            sname = slot.tag.rsplit("}", 1)[-1]
                            srgb = slot.find(f"{{{_NS_A}}}srgbClr")
                            sysc = slot.find(f"{{{_NS_A}}}sysClr")
                            val = (
                                srgb.get("val")
                                if srgb is not None
                                else (sysc.get("lastClr") if sysc is not None else "")
                            ) or ""
                            if _HEX6_RE.fullmatch(val.strip()):
                                clr_scheme[sname] = val.strip().upper()
                    fs = troot.find(f".//{{{_NS_A}}}fontScheme")
                    if fs is not None:
                        maj = fs.find(f"{{{_NS_A}}}majorFont/{{{_NS_A}}}latin")
                        minf = fs.find(f"{{{_NS_A}}}minorFont/{{{_NS_A}}}latin")
                        if maj is not None and (maj.get("typeface") or "").strip():
                            major_font = _clean(maj.get("typeface"), 64)
                        if minf is not None and (minf.get("typeface") or "").strip():
                            minor_font = _clean(minf.get("typeface"), 64)
                except Exception:
                    pass
    return theme_name, major_font, minor_font


def _read_layouts(
    parts, slide_w, slide_h, master_parts: list[str], ordered_layouts: list[str], seen_layouts: set[str]
):
    for extra_l in sorted(
        k for k in parts if re.fullmatch(r"ppt/slideLayouts/slideLayout\d+\.xml", k) and k not in seen_layouts
    ):
        seen_layouts.add(extra_l)
        ordered_layouts.append(extra_l)

    if not ordered_layouts:
        raise ValueError("slide pack template contains no slide layouts")

    master_ph_boxes: dict[str, dict[tuple[str, str | None], tuple[int, int]]] = {}
    for mp in master_parts:
        if mp not in parts:
            continue
        try:
            mroot = _parse_xml(parts[mp])
            mboxes: dict[tuple[str, str | None], tuple[int, int]] = {}
            for sp in list(mroot.findall(f".//{{{_NS_P}}}sp")) + list(mroot.findall(f".//{{{_NS_P}}}pic")):
                ph = sp.find(f".//{{{_NS_P}}}ph")
                if ph is None:
                    continue
                pt = (ph.get("type") or "obj").strip()
                pidx = ph.get("idx")
                box = _el_box(sp)
                if box:
                    mboxes[(pt, pidx)] = (box[2], box[3])
                    mboxes.setdefault((pt, None), (box[2], box[3]))
            master_ph_boxes[mp] = mboxes
        except Exception:
            continue

    layouts: list[dict[str, Any]] = []
    layout_by_part: dict[str, dict[str, Any]] = {}
    default_master = master_parts[0] if master_parts else ""
    for idx, lpart in enumerate(ordered_layouts):
        try:
            lroot = _parse_xml(parts[lpart])
            csld = lroot.find(f"{{{_NS_P}}}cSld")
            lname = _clean(csld.get("name") if csld is not None else "", 80) or f"Layout {idx + 1}"
            ltype = _clean(lroot.get("type"), 32)
            l_master = default_master
            lr_dir, lr_base = posixpath.split(lpart)
            lr_path = f"{lr_dir}/_rels/{lr_base}.rels" if lr_dir else f"_rels/{lr_base}.rels"
            if lr_path in parts:
                try:
                    for rel in _parse_xml(parts[lr_path]).findall(f"{{{_NS_REL}}}Relationship"):
                        if (rel.get("TargetMode") or "").lower() != "external" and rel.get(
                            "Type"
                        ) == _REL_SLIDE_MASTER:
                            cand_m = _resolve_target(lpart, rel.get("Target", ""))
                            if cand_m in master_ph_boxes:
                                l_master = cand_m
                            break
                except Exception:
                    pass
            mboxes = master_ph_boxes.get(l_master, {})
            ph_specs: list[tuple[str, int, int]] = []
            for sp in list(lroot.findall(f".//{{{_NS_P}}}sp")) + list(lroot.findall(f".//{{{_NS_P}}}pic")):
                ph = sp.find(f".//{{{_NS_P}}}ph")
                if ph is None:
                    continue
                pt = (ph.get("type") or "obj").strip()
                pidx = ph.get("idx")
                box = _el_box(sp)
                if box:
                    ph_specs.append((pt, box[2], box[3]))
                else:
                    inh = (
                        mboxes.get((pt, pidx))
                        or mboxes.get((pt, None))
                        or (mboxes.get(("body", None)) if pt == "obj" else None)
                    )
                    ph_specs.append((pt, inh[0], inh[1]) if inh else (pt, 0, 0))
            ph_types = [pt for pt, _, _ in ph_specs]
            role = _infer_layout_role(ltype, lname, ph_specs, slide_w=slide_w, slide_h=slide_h)
            ld = {"index": idx, "name": lname, "role": role, "type": ltype, "placeholders": ph_types[:12]}
            layouts.append(ld)
            layout_by_part[lpart] = ld
        except Exception:
            continue
    return layouts, layout_by_part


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
                continue
            kind = "svg_picture" if blip.find(f".//{{{_NS_ASVG}}}svgBlip") is not None else "raster_picture"
        elif tag == "grpSp":
            has_vis = (
                child.find(f".//{{{_NS_A}}}custGeom") is not None
                or child.find(f".//{{{_NS_A}}}prstGeom") is not None
                or child.find(f".//{{{_NS_P}}}pic") is not None
            )
            if not has_vis:
                continue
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
                continue
            if len(_el_text(child)) > 3:
                continue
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


def index_slide_pack_path(path: Path, filename: str = "pack.potx") -> dict[str, Any]:
    """Validate and index a corporate `.pptx`/`.potx` slide pack from disk into a compact catalog JSON dict."""
    parts, entry_sizes = _load_bounded_zip(path)
    try:
        pres_root = _parse_xml(parts["ppt/presentation.xml"])
        pres_rels_root = _parse_xml(parts["ppt/_rels/presentation.xml.rels"])
    except (LET.XMLSyntaxError, UnicodeDecodeError, ValueError) as exc:
        raise ValueError("slide pack template contains malformed PowerPoint XML") from exc
    pres_rels: dict[str, tuple[str, str]] = {}
    for rel in pres_rels_root.findall(f"{{{_NS_REL}}}Relationship"):
        rid = rel.get("Id", "")
        if rid and (rel.get("TargetMode") or "").lower() != "external":
            pres_rels[rid] = (
                rel.get("Type", ""),
                _resolve_target("ppt/presentation.xml", rel.get("Target", "")),
            )

    sld_sz = pres_root.find(f"{{{_NS_P}}}sldSz")
    slide_w = (
        int(sld_sz.get("cx", "12192000"))
        if sld_sz is not None and str(sld_sz.get("cx", "")).isdigit()
        else 12_192_000
    )
    slide_h = (
        int(sld_sz.get("cy", "6858000"))
        if sld_sz is not None and str(sld_sz.get("cy", "")).isdigit()
        else 6_858_000
    )
    ratio = slide_w / float(max(1, slide_h))
    aspect = (
        "16:9" if abs(ratio - 16 / 9) < 0.08 else ("4:3" if abs(ratio - 4 / 3) < 0.08 else f"{ratio:.2f}:1")
    )

    master_parts: list[str] = []
    for m_el in pres_root.findall(f"{{{_NS_P}}}sldMasterIdLst/{{{_NS_P}}}sldMasterId"):
        rid = m_el.get(f"{{{_NS_OREL}}}id", "")
        if rid in pres_rels and pres_rels[rid][1] in parts:
            master_parts.append(pres_rels[rid][1])
    if not master_parts:
        master_parts = sorted(k for k in parts if re.fullmatch(r"ppt/slideMasters/slideMaster\d+\.xml", k))

    theme_name = "Corporate Theme"
    clr_scheme: dict[str, str] = {}
    major_font = "Calibri"
    minor_font = "Calibri"
    ordered_layouts: list[str] = []
    seen_layouts: set[str] = set()

    theme_name, major_font, minor_font = _read_masters(
        parts, master_parts, theme_name, clr_scheme, major_font, minor_font, ordered_layouts, seen_layouts
    )

    layouts, layout_by_part = _read_layouts(
        parts, slide_w, slide_h, master_parts, ordered_layouts, seen_layouts
    )

    ordered_slides: list[str] = []
    for sid_el in pres_root.findall(f"{{{_NS_P}}}sldIdLst/{{{_NS_P}}}sldId"):
        rid = sid_el.get(f"{{{_NS_OREL}}}id", "")
        if rid in pres_rels and pres_rels[rid][1] in parts:
            ordered_slides.append(pres_rels[rid][1])

    icons: list[dict[str, Any]] = []
    used_icon_ids: set[str] = set()
    sample_slides: list[dict[str, Any]] = []
    max_w = min(_ICON_MAX_EMU, int(slide_w * 0.32))
    max_h = min(_ICON_MAX_EMU, int(slide_h * 0.35))

    for s_idx, spath in enumerate(ordered_slides[:120]):
        try:
            sroot = _parse_xml(parts[spath])
        except Exception:
            continue
        sp_tree = sroot.find(f"{{{_NS_P}}}cSld/{{{_NS_P}}}spTree")
        if sp_tree is None:
            continue

        slide_heading = _extract_slide_heading(sroot)
        slide_rels = _rel_map_for_slide(parts, spath)

        title_hints_icons = any(kw in slide_heading.lower() for kw in _ICON_SHEET_KEYWORDS)
        candidates: list[dict[str, Any]] = []
        captions: list[tuple[int, int, int, int, str]] = []

        _collect_icon_candidates(
            entry_sizes, slide_w, max_w, max_h, spath, sp_tree, slide_rels, candidates, captions
        )

        _record_slide_icons(
            parts,
            layout_by_part,
            icons,
            used_icon_ids,
            sample_slides,
            s_idx,
            spath,
            sp_tree,
            slide_heading,
            title_hints_icons,
            candidates,
            captions,
        )

    icon_categories = list(dict.fromkeys(ic["category"] for ic in icons if ic.get("category")))[:16]
    return {
        "slide_size": {"width_emu": slide_w, "height_emu": slide_h, "aspect": aspect},
        "is_template": filename.lower().endswith(".potx") or len(ordered_slides) == 0,
        "styling_mode": "theme_master",
        "theme": {
            "name": theme_name,
            "colors": clr_scheme,
            "heading_font": major_font,
            "body_font": minor_font,
            "major_font": major_font,
            "minor_font": minor_font,
        },
        "layout_count": len(layouts),
        "layouts": layouts[:60],
        "sample_slide_count": len(ordered_slides),
        "sample_slides": sample_slides[:30],
        "icon_count": len(icons),
        "icon_categories": icon_categories,
        "icons": icons[:200],
    }
