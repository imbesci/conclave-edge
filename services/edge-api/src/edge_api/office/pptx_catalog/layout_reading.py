from __future__ import annotations

import posixpath
import re
from typing import Any

from edge_api.office.pptx_catalog.archive import _parse_xml, _rel_path, _resolve_target
from edge_api.office.pptx_catalog.icons import _el_box
from edge_api.office.pptx_catalog.limits import (
    _HEX6_RE,
    _NS_A,
    _NS_P,
    _NS_REL,
    _REL_SLIDE_LAYOUT,
    _REL_SLIDE_MASTER,
    _REL_THEME,
)
from edge_api.office.pptx_catalog.text import _clean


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
