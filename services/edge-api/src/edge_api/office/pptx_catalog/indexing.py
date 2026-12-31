from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from lxml import etree as LET

from edge_api.office.pptx_catalog.archive import (
    _load_bounded_zip,
    _parse_xml,
    _rel_map_for_slide,
    _resolve_target,
)
from edge_api.office.pptx_catalog.icon_reading import _collect_icon_candidates, _record_slide_icons
from edge_api.office.pptx_catalog.icons import _extract_slide_heading
from edge_api.office.pptx_catalog.layout_reading import _read_layouts, _read_masters
from edge_api.office.pptx_catalog.limits import _ICON_MAX_EMU, _ICON_SHEET_KEYWORDS, _NS_OREL, _NS_P, _NS_REL


def _read_icons_and_samples(parts, entry_sizes, slide_w, slide_h, layout_by_part, ordered_slides: list[str]):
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
    return icons, sample_slides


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

    icons, sample_slides = _read_icons_and_samples(
        parts, entry_sizes, slide_w, slide_h, layout_by_part, ordered_slides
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
