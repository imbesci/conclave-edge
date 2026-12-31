"""Safe, bounded OOXML PowerPoint (.pptx / .potx) catalog and accessible corporate icon indexer.

Runs inside `doc_worker` (env-stripped, non-dumpable, resource-capped child process) whenever an admin or space
member uploads a corporate slide pack. Extracts:
- Slide dimensions & aspect ratio
- Corporate theme color scheme (`clrScheme`) and heading/body fonts (`fontScheme`)
- Slide Masters & named Slide Layouts (roles, placeholders)
- Sample slides (marking Icon Library / Icon Sheet slides)
- Accessibility-labeled corporate icons (`cNvPr/@descr`, `@title`, meaningful `@name`, and paired icon-sheet
  captions across `<p:sp>`, `<p:grpSp>`, and `<p:pic>` including `<asvg:svgBlip>`)

Mirrors `sandbox_mcp.pptx_templates` bounds and icon-harvesting rules so edge-indexed catalogs and sandbox
runtime cloning agree cleanly.
"""

from __future__ import annotations

import posixpath
import re
import zipfile
import zlib
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from lxml import etree as LET

_NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships"
_NS_OREL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_NS_ASVG = "http://schemas.microsoft.com/office/drawing/2016/SVG/main"

_REL_SLIDE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"
_REL_SLIDE_LAYOUT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout"
_REL_SLIDE_MASTER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster"
_REL_THEME = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme"

_XML_PARSER = LET.XMLParser(resolve_entities=False, no_network=True, huge_tree=False, recover=False)

MAX_TEMPLATE_BYTES = 9_500_000
MAX_ICON_MEDIA_BYTES = 5_000_000
MAX_LOGO_PIXELS = 25_000_000
MAX_ARCHIVE_ENTRIES = 5_000
MAX_ARCHIVE_ENTRY_BYTES = 10_000_000
MAX_ARCHIVE_TOTAL_BYTES = 50_000_000
MAX_ARCHIVE_RATIO = 100

_ICON_MIN_EMU = 137_160
_ICON_MAX_EMU = 2_286_000
_MAX_HARVESTED_ICONS = 200
_SAFE_ICON_MEDIA_EXTS = frozenset({".svg", ".png", ".jpg", ".jpeg", ".gif"})
_DISALLOWED_ICON_LOCAL_TAGS = frozenset(
    {
        "AlternateContent",
        "graphicFrame",
        "oleObj",
        "chart",
        "videoFile",
        "audioFile",
        "wavAudioFile",
        "quickTimeFile",
        "control",
        "contentPart",
    }
)
_ICON_SHEET_KEYWORDS = (
    "icon",
    "icons",
    "pictogram",
    "pictograms",
    "symbol",
    "symbols",
    "glyph",
    "glyphs",
    "visual library",
    "asset library",
    "brand assets",
    "graphics library",
)
_GENERIC_SHAPE_NAME_RE = re.compile(
    r"^(?:picture|image|graphic|group|shape|rectangle|oval|ellipse|line|connector|freeform|"
    r"text ?box|title|subtitle|content|placeholder|slide number|footer|date|object|chart|table|"
    r"diagram|straight connector|rounded rectangle|right arrow|left arrow|up arrow|down arrow|"
    r"callout|frame|graphicframe|isosceles triangle|isoceles triangle|parallelogram|chevron|"
    r"google shape|slide)\s*[\d#:_-]*$",
    re.IGNORECASE,
)
_TRIVIAL_PRST_GEOMS = frozenset({"rect", "roundRect", "line", "straightConnector1", "accentBorderCallout1"})
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_WS_RE = re.compile(r"[\r\n\t]+")
_HEX6_RE = re.compile(r"^[0-9A-Fa-f]{6}$")
_STOPWORDS = frozenset(
    {
        "icon",
        "icons",
        "pictogram",
        "symbol",
        "shape",
        "graphic",
        "image",
        "picture",
        "the",
        "a",
        "an",
        "of",
        "for",
        "with",
        "and",
        "or",
        "in",
        "on",
        "to",
    }
)

_SFNT_MAGICS = (b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf")


def validate_logo_head(head: bytes) -> None:
    if not head or len(head) < 8:
        raise ValueError("logo must be a valid PNG or JPEG image")
    if head.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")):
        return
    raise ValueError("logo must be a valid PNG or JPEG image")


def validate_logo_path(path: Path) -> None:
    """Validate an uploaded corporate logo file with Pillow (format, decode, and <= 25 MP cap, H4)."""
    from PIL import Image, UnidentifiedImageError

    raw_size = path.stat().st_size
    if raw_size <= 0 or raw_size > MAX_ICON_MEDIA_BYTES:
        raise ValueError(f"logo must be non-empty and at most {MAX_ICON_MEDIA_BYTES // 1_000_000} MB")
    prev_max = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = MAX_LOGO_PIXELS
    try:
        with Image.open(path) as img:
            fmt = (img.format or "").upper()
            if fmt not in ("PNG", "JPEG", "MPO"):
                raise ValueError("logo must be a valid PNG or JPEG image")
            w, h = img.size
            if w <= 0 or h <= 0 or w * h > MAX_LOGO_PIXELS:
                raise ValueError(f"logo dimensions exceed maximum pixel limit ({MAX_LOGO_PIXELS} pixels)")
            img.verify()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise ValueError(
            "logo must be a valid, uncorrupted PNG or JPEG image within safe dimensions"
        ) from exc
    finally:
        Image.MAX_IMAGE_PIXELS = prev_max


def validate_font_head(head: bytes) -> None:
    if not head or len(head) < 12 or head[:4] not in _SFNT_MAGICS:
        raise ValueError("font must be a valid TrueType (.ttf) or OpenType (.otf) font file")


def _clean(raw: str | None, max_len: int) -> str:
    if not raw:
        return ""
    s = _CTRL_RE.sub("", str(raw))
    s = _WS_RE.sub(" ", s)
    s = re.sub(r" {2,}", " ", s).strip()
    return s[:max_len]


def _slug_icon(raw: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", raw.lower()).strip("_")
    return s[:48] or "corp_icon"


def _icon_tokens(raw: str) -> list[str]:
    toks = [t for t in re.findall(r"[a-z0-9]+", raw.lower()) if len(t) >= 2 and t not in _STOPWORDS]
    return list(dict.fromkeys(toks))


def _rel_path(part: str) -> str:
    return f"{posixpath.dirname(part)}/_rels/{posixpath.basename(part)}.rels".lstrip("/")


def _resolve_target(owner: str, target: str) -> str:
    t = target.split("#", 1)[0]
    if t.startswith("/"):
        return posixpath.normpath(t).lstrip("/")
    return posixpath.normpath(posixpath.join(posixpath.dirname(owner), t)).lstrip("/")


def _parse_xml(raw: bytes) -> LET._Element:
    return LET.fromstring(raw, parser=_XML_PARSER)


def _load_bounded_zip(path: Path) -> tuple[dict[str, bytes], dict[str, int]]:
    raw_size = path.stat().st_size
    if raw_size <= 0 or raw_size > MAX_TEMPLATE_BYTES:
        raise ValueError(
            f"slide pack template must be between 1 byte and {MAX_TEMPLATE_BYTES / 1_000_000:.1f} MB"
        )
    with path.open("rb") as fh:
        if fh.read(4) != b"PK\x03\x04":
            raise ValueError("slide pack template must be a valid OOXML .pptx or .potx file")
    parts: dict[str, bytes] = {}
    entry_sizes: dict[str, int] = {}
    total_uncomp = 0
    try:
        with zipfile.ZipFile(path, "r") as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ARCHIVE_ENTRIES:
                raise ValueError("slide pack template contains too many ZIP entries")
            for info in infos:
                name = info.filename.replace("\\", "/")
                if name.startswith("/") or ".." in name.split("/"):
                    raise ValueError("slide pack template contains unsafe archive path")
                if info.is_dir():
                    continue
                if info.file_size > MAX_ARCHIVE_ENTRY_BYTES:
                    raise ValueError("slide pack template contains an oversized entry")
                if info.compress_size > 0 and info.file_size / info.compress_size > MAX_ARCHIVE_RATIO:
                    raise ValueError("slide pack template exceeds safe compression ratio")
                total_uncomp += info.file_size
                if total_uncomp > MAX_ARCHIVE_TOTAL_BYTES:
                    raise ValueError("slide pack template uncompressed size exceeds safety limit")
                entry_sizes[name] = int(info.file_size)
                low = name.lower()
                if low.endswith((".xml", ".rels")):
                    parts[name] = zf.read(info)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, zlib.error, RuntimeError) as exc:
        raise ValueError("slide pack template is not a valid PowerPoint archive") from exc
    if "ppt/presentation.xml" not in parts or "ppt/_rels/presentation.xml.rels" not in parts:
        raise ValueError("slide pack template is missing ppt/presentation.xml")
    return parts, entry_sizes


def _rel_map_for_slide(parts: dict[str, bytes], slide_part: str) -> dict[str, tuple[str, str, str]]:
    rpath = _rel_path(slide_part)
    if rpath not in parts:
        return {}
    out: dict[str, tuple[str, str, str]] = {}
    try:
        for rel in _parse_xml(parts[rpath]).findall(f"{{{_NS_REL}}}Relationship"):
            rid = (rel.get("Id") or "").strip()
            rtype = (rel.get("Type") or "").strip()
            tgt = (rel.get("Target") or "").strip()
            tmode = (rel.get("TargetMode") or "").strip().lower()
            if rid:
                out[rid] = (rtype, tgt, tmode)
    except Exception:
        return {}
    return out


def _resolve_media_entry_ci(entry_sizes: dict[str, int], owner_part: str, target: str) -> str | None:
    raw = _resolve_target(owner_part, target)
    if raw and raw in entry_sizes:
        return raw
    dec = _resolve_target(owner_part, unquote(target or ""))
    if dec and dec in entry_sizes:
        return dec
    lower_map = {k.lower(): k for k in entry_sizes}
    for cand in (raw, dec):
        if cand and cand.lower() in lower_map:
            return lower_map[cand.lower()]
    return None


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
                raw_name
                if (len(raw_name) >= 2 and _GENERIC_SHAPE_NAME_RE.fullmatch(raw_name) is None)
                else ""
            )

            kind: str | None = None
            if tag == "pic":
                bf = child.find(f"{{{_NS_P}}}blipFill")
                blip = bf.find(f"{{{_NS_A}}}blip") if bf is not None else None
                if blip is None or not (blip.get(f"{{{_NS_OREL}}}embed") or "").strip():
                    continue
                kind = (
                    "svg_picture" if blip.find(f".//{{{_NS_ASVG}}}svgBlip") is not None else "raster_picture"
                )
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
                        if (
                            len(sn) >= 2
                            and _GENERIC_SHAPE_NAME_RE.fullmatch(sn) is None
                            and not meaningful_name
                        ):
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
                if not has_cust and (
                    not prst or (prst in _TRIVIAL_PRST_GEOMS and not descr and not title_attr)
                ):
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
