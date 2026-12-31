from __future__ import annotations

import posixpath

from lxml import etree as LET

from edge_api.office.pptx_catalog.archive import _resolve_media_entry_ci
from edge_api.office.pptx_catalog.limits import (
    _DISALLOWED_ICON_LOCAL_TAGS,
    _NS_A,
    _NS_OREL,
    _NS_P,
    _SAFE_ICON_MEDIA_EXTS,
    MAX_ICON_MEDIA_BYTES,
)
from edge_api.office.pptx_catalog.text import _clean


def _el_has_disallowed_icon_xml(el: LET._Element) -> bool:
    for node in el.iter():
        if not isinstance(node.tag, str):
            continue
        if node.tag.rsplit("}", 1)[-1] in _DISALLOWED_ICON_LOCAL_TAGS:
            return True
    return False


def _el_icon_media_safe(
    el: LET._Element,
    entry_sizes: dict[str, int],
    slide_part: str,
    src_rels: dict[str, tuple[str, str, str]],
) -> bool:
    r_embed_attr = f"{{{_NS_OREL}}}embed"
    r_link_attr = f"{{{_NS_OREL}}}link"
    pic_nodes = [el] if el.tag.rsplit("}", 1)[-1] == "pic" else list(el.findall(f".//{{{_NS_P}}}pic"))
    for pnode in pic_nodes:
        bf = pnode.find(f"{{{_NS_P}}}blipFill")
        blip = bf.find(f"{{{_NS_A}}}blip") if bf is not None else None
        if (
            blip is None
            or not (blip.get(r_embed_attr) or "").strip()
            or (blip.get(r_link_attr) or "").strip()
        ):
            return False
    for node in el.iter():
        if not isinstance(node.tag, str):
            continue
        local = node.tag.rsplit("}", 1)[-1]
        if local not in ("blip", "svgBlip"):
            continue
        if (node.get(r_link_attr) or "").strip():
            return False
        rid = (node.get(r_embed_attr) or "").strip()
        if not rid:
            return False
        rel_info = src_rels.get(rid)
        if not rel_info or rel_info[2] == "external":
            return False
        src_media = _resolve_media_entry_ci(entry_sizes, slide_part, rel_info[1])
        if not src_media or src_media not in entry_sizes:
            return False
        ext = posixpath.splitext(src_media)[1].lower()
        if ext not in _SAFE_ICON_MEDIA_EXTS:
            return False
        msize = entry_sizes[src_media]
        if msize <= 0 or msize > MAX_ICON_MEDIA_BYTES:
            return False
    return True


def _extract_slide_heading(sroot: LET._Element) -> str:
    sp_tree = sroot.find(f"{{{_NS_P}}}cSld/{{{_NS_P}}}spTree")
    if sp_tree is None:
        return ""
    for sp in sp_tree.findall(f"{{{_NS_P}}}sp"):
        ph = sp.find(f"{{{_NS_P}}}nvSpPr/{{{_NS_P}}}nvPr/{{{_NS_P}}}ph")
        if ph is not None and (ph.get("type") or "").lower() in ("title", "ctrtitle"):
            txt = _el_text(sp)
            if txt:
                return txt[:64]
    best: tuple[int, str] | None = None
    for sp in sp_tree.findall(f"{{{_NS_P}}}sp"):
        txt = _el_text(sp)
        if not txt or len(txt) < 2:
            continue
        box = _el_box(sp)
        y = box[1] if box else 9_999_999
        if best is None or y < best[0]:
            best = (y, txt[:64])
    return best[1] if best else ""


def _el_cnvpr(el: LET._Element) -> LET._Element | None:
    tag = el.tag.rsplit("}", 1)[-1]
    if tag == "sp":
        return el.find(f"{{{_NS_P}}}nvSpPr/{{{_NS_P}}}cNvPr")
    if tag == "grpSp":
        return el.find(f"{{{_NS_P}}}nvGrpSpPr/{{{_NS_P}}}cNvPr")
    if tag == "pic":
        return el.find(f"{{{_NS_P}}}nvPicPr/{{{_NS_P}}}cNvPr")
    return None


def _el_box(el: LET._Element) -> tuple[int, int, int, int] | None:
    tag = el.tag.rsplit("}", 1)[-1]
    pr = el.find(f"{{{_NS_P}}}grpSpPr") if tag == "grpSp" else el.find(f"{{{_NS_P}}}spPr")
    xfrm = pr.find(f"{{{_NS_A}}}xfrm") if pr is not None else None
    if xfrm is None:
        return None
    off = xfrm.find(f"{{{_NS_A}}}off")
    ext = xfrm.find(f"{{{_NS_A}}}ext")
    if off is None or ext is None:
        return None
    try:
        x, y, cx, cy = (
            int(off.get("x", "0")),
            int(off.get("y", "0")),
            int(ext.get("cx", "0")),
            int(ext.get("cy", "0")),
        )
    except (TypeError, ValueError):
        return None
    return (x, y, cx, cy) if cx > 0 and cy > 0 else None


def _el_text(el: LET._Element) -> str:
    return _clean(" ".join((t.text or "") for t in el.findall(f".//{{{_NS_A}}}t") if t.text), 120)
