from __future__ import annotations

import posixpath
import re
import zipfile
from pathlib import Path
from typing import Any
from xml.parsers import expat

from edge_api.uploads.archives import _open_ooxml_zip
from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED
from edge_api.uploads.patterns import _MSIP_PROP_RE, MAX_PDF_XMP_BYTES, UNREADABLE_MIP_SENTINEL
from edge_api.uploads.xml_stream import _iter_zip_xml


def _combine_msip_pairs(
    enabled_map: dict[str, bool], name_map: dict[str, str], extras: list[str]
) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for guid in sorted(set(enabled_map) | set(name_map)):
        if enabled_map.get(guid) is False:
            continue
        nm = (name_map.get(guid) or "").strip()
        entry = f"{guid}|{nm}" if nm else guid
        key = entry.casefold()
        if key not in seen:
            seen.add(key)
            out.append(entry)
    for raw in extras:
        cleaned = raw.strip()
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            out.append(cleaned)
    return out[:50]


def _find_ooxml_label_info_member(
    zf: zipfile.ZipFile, budget: list[int], label: str, names: set[str]
) -> str | None:
    """Resolve the modern Purview ``docMetadata/LabelInfo.xml`` part via OPC ``_rels/.rels`` (P2-H8)."""
    if "_rels/.rels" in names:
        for event, tag, attrs, _text in _iter_zip_xml(zf, "_rels/.rels", budget, label, max_elements=10_000):
            if event != "start" or tag.lower() != "relationship":
                continue
            rel_type = (attrs.get("Type") or attrs.get("type") or "").strip().lower()
            target = (attrs.get("Target") or attrs.get("target") or "").strip()
            if not target:
                continue
            norm_target = posixpath.normpath(target.lstrip("/"))
            if "classificationlabels" in rel_type or norm_target.lower() == "docmetadata/labelinfo.xml":
                if norm_target in names:
                    return norm_target
                for cand in names:
                    if cand.lower() == norm_target.lower():
                        return cand
    for cand in names:
        if cand.lower() == "docmetadata/labelinfo.xml":
            return cand
    return None


def _extract_ooxml_sensitivity_labels(zf: zipfile.ZipFile, budget: list[int], label: str) -> list[str]:
    """Extract Microsoft Purview / MIP sensitivity labels from OOXML (P2-H8).

    Modern co-authored Office documents store authoritative labels in ``docMetadata/LabelInfo.xml``
    (resolved via OPC ``_rels/.rels``), including ``removed="1"`` tombstones that take precedence over
    legacy ``docProps/custom.xml`` properties. Malformed classification parts fail closed.
    """
    names = set(zf.namelist())
    has_label_info = False
    li_enabled: dict[str, bool] = {}
    li_names: dict[str, str] = {}
    li_removed: set[str] = set()

    try:
        label_info_member = _find_ooxml_label_info_member(zf, budget, label, names)
        if label_info_member:
            has_label_info = True
            for event, tag, attrs, _text in _iter_zip_xml(
                zf, label_info_member, budget, label, max_elements=50_000
            ):
                if event != "start" or tag.lower() != "label":
                    continue
                low_attrs = {k.rsplit(":", 1)[-1].lower(): (v or "").strip() for k, v in attrs.items()}
                guid = low_attrs.get("id", "").strip("{}").lower()
                if not guid:
                    continue
                removed = low_attrs.get("removed", "").lower() in ("1", "true", "yes")
                enabled_raw = low_attrs.get("enabled", "")
                enabled = (enabled_raw.lower() in ("1", "true", "yes")) if enabled_raw else True
                if removed or not enabled:
                    li_removed.add(guid)
                    li_enabled[guid] = False
                else:
                    li_enabled[guid] = True
                    nm = low_attrs.get("name", "")
                    if nm:
                        li_names[guid] = nm
    except Exception:
        return [UNREADABLE_MIP_SENTINEL]

    custom_enabled: dict[str, bool] = {}
    custom_names: dict[str, str] = {}
    custom_extras: list[str] = []
    if "docProps/custom.xml" in names:
        try:
            cur_prop: str | None = None
            cur_val_parts: list[str] = []
            for event, tag, attrs, text in _iter_zip_xml(
                zf,
                "docProps/custom.xml",
                budget,
                label,
                max_elements=100_000,
                text_tags=frozenset({"lpwstr", "bstr", "bool"}),
            ):
                if event == "start" and tag == "property":
                    cur_prop = (attrs.get("name") or "").strip()
                    cur_val_parts.clear()
                elif event == "end":
                    if cur_prop is not None and tag in ("lpwstr", "bstr", "bool") and text:
                        cur_val_parts.append(text)
                    elif tag == "property" and cur_prop is not None:
                        val = "".join(cur_val_parts).strip()
                        m = _MSIP_PROP_RE.match(cur_prop)
                        if m:
                            guid = m.group(1).strip("{}").lower()
                            field = m.group(2).lower()
                            if field == "enabled":
                                custom_enabled[guid] = val.lower() in ("true", "1", "yes")
                            elif field == "name" and val:
                                custom_names[guid] = val
                        elif cur_prop.casefold() == "sensitivity" and val:
                            custom_extras.append(val)
                        cur_prop = None
                        cur_val_parts.clear()
        except Exception:
            return [UNREADABLE_MIP_SENTINEL]

    if has_label_info:
        merged_enabled: dict[str, bool] = {}
        merged_names: dict[str, str] = {}
        for guid, is_en in li_enabled.items():
            if not is_en or guid in li_removed:
                continue
            merged_enabled[guid] = True
            nm = li_names.get(guid) or custom_names.get(guid) or ""
            if nm:
                merged_names[guid] = nm
        for guid, is_en in custom_enabled.items():
            if not is_en or guid in li_removed or li_enabled.get(guid) is False:
                continue
            merged_enabled[guid] = True
            nm = merged_names.get(guid) or custom_names.get(guid) or ""
            if nm:
                merged_names[guid] = nm
        return _combine_msip_pairs(merged_enabled, merged_names, custom_extras)
    return _combine_msip_pairs(custom_enabled, custom_names, custom_extras)


def _decode_xmp_to_utf8(raw_xmp: bytes) -> bytes | None:
    """Decode UTF-16/UTF-32 XMP streams (BOM or BOM-less) to UTF-8 bytes; return None if NULs remain (R3-7)."""
    if raw_xmp.startswith(b"\xff\xfe\x00\x00"):
        out = raw_xmp.decode("utf-32-le", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\x00\x00\xfe\xff"):
        out = raw_xmp.decode("utf-32-be", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\xff\xfe"):
        out = raw_xmp.decode("utf-16-le", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif raw_xmp.startswith(b"\xfe\xff"):
        out = raw_xmp.decode("utf-16-be", errors="strict").lstrip("\ufeff").encode("utf-8")
    elif b"\x00" in raw_xmp:

        def _find_aligned(pat: bytes, width: int) -> int:
            pos = raw_xmp.find(pat)
            while pos != -1:
                if pos % width == 0:
                    return pos
                pos = raw_xmp.find(pat, pos + 1)
            return -1

        best_enc: str | None = None
        min_lt_pos = len(raw_xmp)
        for pat, width, enc in (
            (b"<\x00\x00\x00", 4, "utf-32-le"),
            (b"\x00\x00\x00<", 4, "utf-32-be"),
            (b"<\x00", 2, "utf-16-le"),
            (b"\x00<", 2, "utf-16-be"),
        ):
            idx = _find_aligned(pat, width)
            if idx == -1:
                continue
            lt_pos = idx + pat.index(b"<")
            if lt_pos < min_lt_pos:
                min_lt_pos = lt_pos
                best_enc = enc
        if not best_enc:
            return None
        out = raw_xmp.decode(best_enc, errors="strict").lstrip("\ufeff").encode("utf-8")
    else:
        out = raw_xmp
    if b"\x00" in out:
        return None
    return out


def _record_pair(
    enabled_map: dict[str, bool], name_map: dict[str, str], extras: list[str], prop_name: str, val: str
) -> None:
    m = _MSIP_PROP_RE.match(prop_name)
    if m:
        guid = m.group(1).strip("{}").lower()
        field = m.group(2).lower()
        if field == "enabled":
            enabled_map[guid] = val.lower() in ("true", "1", "yes")
        elif field == "name" and val:
            name_map[guid] = val
    elif prop_name.casefold() == "sensitivity" and val:
        extras.append(val)


def _parse_xmp_msip_linear(
    raw_xmp: bytes, enabled_map: dict[str, bool], name_map: dict[str, str], extras: list[str]
) -> bool:
    """Strictly linear-time expat XML parse of PDF XMP metadata (zero backtracking regexes, P2-M2/P2-M9/P2-N14/R3-7/R4-N6).

    Returns False if the XMP stream exceeds MAX_PDF_XMP_BYTES or is malformed so callers fail closed.
    """
    if len(raw_xmp) > MAX_PDF_XMP_BYTES:
        return False
    try:
        norm_xmp = _decode_xmp_to_utf8(raw_xmp)
    except UnicodeDecodeError:
        return False
    if norm_xmp is None:
        return False
    if not norm_xmp.strip():
        return True
    if not re.sub(rb"<\?xpacket\b[^?]*\?>", b"", norm_xmp).strip():
        return True
    start_idx = norm_xmp.find(b"<x:xmpmeta")
    if start_idx == -1:
        start_idx = norm_xmp.find(b"<rdf:RDF")
    if start_idx == -1:
        return False
    end_tag = b"</x:xmpmeta>" if norm_xmp[start_idx : start_idx + 10] == b"<x:xmpmeta" else b"</rdf:RDF>"
    end_idx = norm_xmp.find(end_tag, start_idx)
    xml_bytes = norm_xmp[start_idx : end_idx + len(end_tag)] if end_idx != -1 else norm_xmp[start_idx:]

    parser = expat.ParserCreate(namespace_separator=None)
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    elements = 0
    cur_tag_match: tuple[str, str] | None = None
    cur_is_sens = False
    cur_text: list[str] = []

    def _forbid_dtd(*_a: Any) -> None:
        raise ValueError("DTD forbidden in PDF XMP")

    def _start(name: str, attrs: dict[str, str]) -> None:
        nonlocal elements, cur_tag_match, cur_is_sens
        elements += 1
        if elements > 50_000:
            raise ValueError("XMP element limit exceeded")
        for ak, av in attrs.items():
            local_ak = ak.rsplit(":", 1)[-1].strip()
            _record_pair(enabled_map, name_map, extras, local_ak, (av or "").strip())
        local = name.rsplit(":", 1)[-1].strip()
        m = _MSIP_PROP_RE.match(local)
        cur_text.clear()
        if m:
            cur_tag_match = (m.group(1).strip("{}").lower(), m.group(2).lower())
            cur_is_sens = False
        elif local.casefold() == "sensitivity":
            cur_tag_match = None
            cur_is_sens = True
        else:
            cur_tag_match = None
            cur_is_sens = False

    def _char(data: str) -> None:
        if (cur_tag_match is not None or cur_is_sens) and sum(len(p) for p in cur_text) < 512:
            cur_text.append(data)

    def _end(_name: str) -> None:
        nonlocal cur_tag_match, cur_is_sens
        val = "".join(cur_text).strip()
        if cur_tag_match is not None:
            guid, field = cur_tag_match
            if field == "enabled":
                enabled_map[guid] = val.lower() in ("true", "1", "yes")
            elif field == "name" and val:
                name_map[guid] = val
        elif cur_is_sens and val:
            extras.append(val)
        cur_tag_match = None
        cur_is_sens = False
        cur_text.clear()

    parser.StartDoctypeDeclHandler = _forbid_dtd
    parser.EntityDeclHandler = _forbid_dtd
    parser.StartElementHandler = _start
    parser.CharacterDataHandler = _char
    parser.EndElementHandler = _end
    try:
        parser.Parse(xml_bytes, True)
    except Exception:
        return False
    return True


def _extract_pdf_sensitivity_labels(reader: Any) -> list[str]:
    """Extract Microsoft Purview / MIP sensitivity labels from PDF /Info and XMP metadata (fail-closed, P2-M2/M9)."""
    enabled_map: dict[str, bool] = {}
    name_map: dict[str, str] = {}
    extras: list[str] = []
    try:
        meta = reader.metadata or {}
        for raw_k, raw_v in meta.items():
            k = str(raw_k or "").lstrip("/").strip()
            v = str(raw_v or "").strip()
            m = _MSIP_PROP_RE.match(k)
            if m:
                guid = m.group(1).strip("{}").lower()
                field = m.group(2).lower()
                if field == "enabled":
                    enabled_map[guid] = v.lower() in ("true", "1", "yes")
                elif field == "name" and v:
                    name_map[guid] = v
            elif k.casefold() == "sensitivity" and v:
                extras.append(v)
    except Exception:
        return [UNREADABLE_MIP_SENTINEL]
    try:
        root = reader.trailer.get("/Root")
        if root is not None:
            root_obj = root.get_object() if hasattr(root, "get_object") else root
            xmp_ref = root_obj.get("/Metadata") if hasattr(root_obj, "get") else None
            if xmp_ref is not None:
                xmp_obj = xmp_ref.get_object() if hasattr(xmp_ref, "get_object") else xmp_ref
                raw_xmp = xmp_obj.get_data() if hasattr(xmp_obj, "get_data") else b""
                if (
                    isinstance(raw_xmp, (bytes, bytearray))
                    and raw_xmp
                    and not _parse_xmp_msip_linear(bytes(raw_xmp), enabled_map, name_map, extras)
                ):
                    return [UNREADABLE_MIP_SENTINEL]
    except Exception:
        return [UNREADABLE_MIP_SENTINEL]
    return _combine_msip_pairs(enabled_map, name_map, extras)


def extract_sensitivity_labels(path: Path, kind: str) -> list[str]:
    """Fast metadata-only extraction of MIP/Purview sensitivity labels for deferred/large uploads (fail-closed)."""
    if kind in ("docx", "xlsx", "pptx"):
        try:
            zf = _open_ooxml_zip(path, kind.upper())
            budget = [min(MAX_OOXML_UNCOMPRESSED, 8 * 1024 * 1024)]
            with zf:
                return _extract_ooxml_sensitivity_labels(zf, budget, kind.upper())
        except Exception:
            return [UNREADABLE_MIP_SENTINEL]
    if kind == "pdf":
        from pypdf import PdfReader

        try:
            reader = PdfReader(str(path))
            if reader.is_encrypted:
                try:
                    if not bool(reader.decrypt("")):
                        return [UNREADABLE_MIP_SENTINEL]
                except Exception:
                    return [UNREADABLE_MIP_SENTINEL]
            return _extract_pdf_sensitivity_labels(reader)
        except Exception:
            return [UNREADABLE_MIP_SENTINEL]
    return []
