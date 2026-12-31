from __future__ import annotations

import re
import zipfile
from collections.abc import Iterator

from edge_api.uploads.xml_stream import _iter_zip_xml


def read_notes(zf: zipfile.ZipFile, member: str, budget: list[int], name: str, order: list[str]) -> list[str]:
    """``Footnote 3: …`` for each note the text refers to, numbered in the order they appear, as Word does."""
    element, texts, note, fallback = name.lower(), {}, None, 0
    for event, tag, attrs, text in _iter_zip_xml(zf, member, budget, "DOCX", text_tags=frozenset({"t"})):
        if tag == "Fallback":
            fallback += 1 if event == "start" else -1
        elif fallback:
            continue
        elif tag == element:
            note = (
                next((v for k, v in attrs.items() if k.rsplit(":", 1)[-1] == "id"), None)
                if event == "start"
                else None
            )
        elif note is not None and (event == "end") == (tag in ("t", "p")):
            texts.setdefault(note, []).append(
                text if tag == "t" else " " if tag in ("p", "tab", "br", "cr") else ""
            )
    out = []
    for i, ref in enumerate(dict.fromkeys(order), start=1):
        if body := re.sub(r"\s+", " ", "".join(texts.get(ref, []))).strip():
            out.append(f"{name} {i}: {body}")
    return out


def _line(parts: list[str]) -> str:
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def read_plain_part(zf: zipfile.ZipFile, budget: list[int], member: str) -> Iterator[str]:
    """The paragraphs of a header, a footer or the comments."""
    parts: list[str] = []
    fallback_depth = 0
    for event, tag, _attrs, text in _iter_zip_xml(zf, member, budget, "DOCX", text_tags=frozenset({"t"})):
        if tag == "Fallback":
            fallback_depth += 1 if event == "start" else -1
        elif fallback_depth or event == "start":
            continue
        elif tag == "t" and text:
            parts.append(text)
        elif tag in ("tab", "br", "cr"):
            parts.append(" ")
        elif tag == "p":
            if line := _line(parts):
                yield line
            parts.clear()
    if line := _line(parts):
        yield line
