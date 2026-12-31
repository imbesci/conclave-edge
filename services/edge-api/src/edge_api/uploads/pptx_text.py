from __future__ import annotations

import io
import posixpath
import re
import zipfile
import zlib
from pathlib import Path
from typing import Any

from edge_api.uploads.archives import _open_ooxml_zip
from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED, MAX_PPTX_SLIDES
from edge_api.uploads.sections import _pack_chunks, _SectionSink
from edge_api.uploads.sensitivity_labels import _extract_ooxml_sensitivity_labels
from edge_api.uploads.xml_stream import _iter_zip_xml


def _extract_a_paragraphs_streaming(zf: zipfile.ZipFile, member: str, budget: list[int]) -> list[str]:
    lines: list[str] = []
    p_depth = 0
    cur_parts: list[str] = []
    for event, tag, _attrs, text in _iter_zip_xml(zf, member, budget, "PPTX", text_tags=frozenset({"t"})):
        if event == "start":
            if tag == "p":
                if p_depth == 0:
                    cur_parts.clear()
                elif cur_parts and cur_parts[-1] != " ":
                    cur_parts.append(" ")
                p_depth += 1
            elif tag in ("br", "tab") and p_depth > 0:
                cur_parts.append(" ")
        else:
            if tag == "t" and p_depth > 0 and text:
                cur_parts.append(text)
            elif tag == "p":
                p_depth = max(0, p_depth - 1)
                if p_depth == 0:
                    txt = "".join(cur_parts).strip()
                    if txt:
                        lines.append(txt)
                    cur_parts.clear()
    return lines


def _presentation_slide_order(zf: zipfile.ZipFile, names: set[str], budget: list[int]) -> list[str]:
    ordered: list[str] = []
    if "ppt/presentation.xml" in names and "ppt/_rels/presentation.xml.rels" in names:
        rid_to_target: dict[str, str] = {}
        for event, tag, attrs, _txt in _iter_zip_xml(
            zf, "ppt/_rels/presentation.xml.rels", budget, "PPTX", text_tags=frozenset()
        ):
            if event == "start" and tag == "Relationship":
                rid = attrs.get("Id", "")
                tgt = attrs.get("Target", "")
                if rid and tgt and not tgt.startswith(("http:", "https:")):
                    resolved = (
                        posixpath.normpath(tgt.lstrip("/"))
                        if tgt.startswith("/")
                        else posixpath.normpath(posixpath.join("ppt", tgt)).lstrip("/")
                    )
                    if resolved in names and not resolved.startswith(".."):
                        rid_to_target[rid] = resolved
        for event, tag, attrs, _txt in _iter_zip_xml(
            zf, "ppt/presentation.xml", budget, "PPTX", text_tags=frozenset()
        ):
            if event == "start" and tag == "sldId":
                rid = next((v for k, v in attrs.items() if k.endswith(":id")), "")
                tgt = rid_to_target.get(rid)
                if tgt and tgt not in ordered:
                    ordered.append(tgt)
    if ordered:
        return ordered
    return sorted(
        (n for n in names if re.match(r"^ppt/slides/slide\d+\.xml$", n)),
        key=lambda n: int(re.search(r"slide(\d+)\.xml$", n).group(1)),
    )


def _slide_notes_target(zf: zipfile.ZipFile, names: set[str], sfile: str, budget: list[int]) -> str | None:
    stem = Path(sfile).name
    rels_path = f"ppt/slides/_rels/{stem}.rels"
    if rels_path not in names:
        return None
    for event, tag, attrs, _txt in _iter_zip_xml(zf, rels_path, budget, "PPTX", text_tags=frozenset()):
        if event == "start" and tag == "Relationship":
            rtype = attrs.get("Type", "")
            tgt = attrs.get("Target", "")
            if rtype.endswith("/notesSlide") and tgt and not tgt.startswith(("http:", "https:")):
                resolved = (
                    posixpath.normpath(tgt.lstrip("/"))
                    if tgt.startswith("/")
                    else posixpath.normpath(posixpath.join("ppt/slides", tgt)).lstrip("/")
                )
                if resolved in names and not resolved.startswith(".."):
                    return resolved
    return None


def _pptx_has_template_content_type(zf: zipfile.ZipFile, names: set[str], budget: list[int]) -> bool:
    if "[Content_Types].xml" not in names:
        return False
    for event, tag, attrs, _txt in _iter_zip_xml(
        zf, "[Content_Types].xml", budget, "PPTX", text_tags=frozenset()
    ):
        if event == "start" and tag == "Override":
            ct = (attrs.get("ContentType") or "").lower()
            if "presentationml.template.main+xml" in ct or "powerpoint.template.macroenabled.main+xml" in ct:
                return True
    return False


def _pptx_template_summary(zf: zipfile.ZipFile, names: set[str], budget: list[int]) -> tuple[list[str], str]:
    layout_files = sorted(
        (n for n in names if re.match(r"^ppt/slideLayouts/slideLayout\d+\.xml$", n)),
        key=lambda n: int(re.search(r"slideLayout(\d+)\.xml$", n).group(1)),
    )
    layout_names: list[str] = []
    for lf in layout_files[:40]:
        for event, tag, attrs, _txt in _iter_zip_xml(zf, lf, budget, "PPTX", text_tags=frozenset()):
            if event == "start" and tag == "cSld":
                lname = (attrs.get("name") or "").strip()
                if lname:
                    layout_names.append(lname[:80])
                break
    theme_name = ""
    theme_files = sorted(n for n in names if re.match(r"^ppt/theme/theme\d+\.xml$", n))
    if theme_files:
        for event, tag, attrs, _txt in _iter_zip_xml(
            zf, theme_files[0], budget, "PPTX", text_tags=frozenset()
        ):
            if event == "start" and tag == "theme":
                theme_name = (attrs.get("name") or "").strip()[:80]
                break
    return layout_names, theme_name


def _stream_pptx(source: Path | io.BytesIO, sink: _SectionSink) -> tuple[int, dict[str, Any], str]:
    zf = _open_ooxml_zip(source, "PPTX")
    budget = [MAX_OOXML_UNCOMPRESSED]
    try:
        with zf:
            names = set(zf.namelist())
            is_template = _pptx_has_template_content_type(zf, names, budget) or (
                isinstance(source, Path) and source.suffix.lower() == ".potx"
            )
            slide_files = _presentation_slide_order(zf, names, budget)
            if not slide_files:
                layout_files = sorted(
                    (n for n in names if re.match(r"^ppt/slideLayouts/slideLayout\d+\.xml$", n)),
                    key=lambda n: int(re.search(r"slideLayout(\d+)\.xml$", n).group(1)),
                )
                if "ppt/presentation.xml" not in names or not layout_files:
                    raise ValueError("PPTX archive has no slides")
                layout_names, theme_name = _pptx_template_summary(zf, names, budget)
                kind_lbl = "PowerPoint template" if is_template else "PowerPoint deck (0 slides)"
                summary_parts = [f"{kind_lbl} ({len(layout_files)} slide layouts)"]
                if theme_name:
                    summary_parts.append(f"Theme: {theme_name}")
                if layout_names:
                    summary_parts.append("Layouts: " + ", ".join(layout_names[:30]))
                for ch in _pack_chunks("\n".join(summary_parts), page=1, heading=kind_lbl):
                    sink.add(ch, pages_read=1)
                meta: dict[str, Any] = {
                    "slides": 0,
                    "is_template": is_template,
                    "layouts": layout_names[:30],
                    "truncated": False,
                }
                if theme_name:
                    meta["theme"] = theme_name
                mips = _extract_ooxml_sensitivity_labels(zf, budget, "PPTX")
                if mips:
                    meta["sensitivity_labels"] = mips
                return 0, meta, ""
            notices: list[str] = []
            truncated = len(slide_files) > MAX_PPTX_SLIDES
            if truncated:
                notices.append(f"Slides {MAX_PPTX_SLIDES + 1:,} to {len(slide_files):,} were not read.")
            for idx, sfile in enumerate(slide_files[:MAX_PPTX_SLIDES], start=1):
                lines = _extract_a_paragraphs_streaming(zf, sfile, budget)
                note_file = _slide_notes_target(zf, names, sfile, budget)
                if note_file:
                    note_clean = [
                        ln
                        for ln in _extract_a_paragraphs_streaming(zf, note_file, budget)
                        if not ln.isdigit()
                    ]
                    if note_clean:
                        lines.append("Notes: " + " ".join(note_clean))
                heading = f"Slide {idx}" + (f": {lines[0][:80]}" if lines else "")
                if lines:
                    for ch in _pack_chunks("\n".join(lines), page=idx, heading=heading):
                        if not sink.add(ch, pages_read=idx):
                            truncated = True
                            break
                if sink.capped:
                    notices.append(
                        f"Only the first {idx:,} of {len(slide_files):,} slides fit in the text limit."
                    )
                    break
            notice = " ".join(dict.fromkeys(notices))[:600]
            meta: dict[str, Any] = {"slides": len(slide_files), "truncated": truncated}
            if is_template:
                layout_names, theme_name = _pptx_template_summary(zf, names, budget)
                meta["is_template"] = True
                if layout_names:
                    meta["layouts"] = layout_names[:30]
                if theme_name:
                    meta["theme"] = theme_name
            if sink.total == 0:
                meta["no_text"] = True
            if notice:
                meta["notice"] = notice
            mips = _extract_ooxml_sensitivity_labels(zf, budget, "PPTX")
            if mips:
                meta["sensitivity_labels"] = mips
            return len(slide_files), meta, notice
    except ValueError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, KeyError, RuntimeError) as exc:
        raise ValueError(f"corrupt or unsupported PPTX archive: {exc}") from exc
