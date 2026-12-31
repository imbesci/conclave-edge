"""Open an Office file, change some of its XML parts, and write it back with every other part byte for byte as it was."""

from __future__ import annotations

import io
import posixpath
import re
import zipfile
from collections.abc import Callable

from lxml import etree

from edge_api.uploads.archives import _open_ooxml_zip, _read_zip_member_bounded
from edge_api.uploads.limits import MAX_OOXML_UNCOMPRESSED

MAX_PART_BYTES = 16 * 1024 * 1024
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_CONTENT_TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"


class CannotEdit(ValueError):
    """Why a file can't be changed, in words for the person who asked."""


def parse_xml(raw: bytes) -> etree._Element:
    """Parse one part without entities, a DTD, the network, or unusually deep nesting."""
    if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw or b"<!DOCTYPE" in raw.replace(b"\x00", b""):
        raise CannotEdit("This file contains content that isn't allowed in Office documents.")
    parser = etree.XMLParser(
        resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False, remove_blank_text=False
    )
    try:
        return etree.fromstring(raw, parser)
    except etree.XMLSyntaxError as exc:
        raise CannotEdit("This file is damaged and can't be changed.") from exc


def clean_text(text: str) -> str:
    """Drop characters that XML can't hold."""
    return _CONTROL_RE.sub("", text.replace("\r\n", "\n").replace("\r", "\n"))


class Package:
    """The parts of a ``.docx``, ``.xlsx`` or ``.pptx``. Reading a part through ``xml`` keeps it for writing back."""

    def __init__(self, data: bytes, label: str) -> None:
        try:
            self._zip = _open_ooxml_zip(data, label)
        except ValueError as exc:
            raise CannotEdit("This file can't be opened as an Office document.") from exc
        self._label = label
        self._budget = [MAX_OOXML_UNCOMPRESSED]
        self.names = set(self._zip.namelist())
        self._trees: dict[str, etree._Element] = {}
        self._added: list[str] = []
        self._dropped: set[str] = set()
        self._touched: set[str] = set()
        if any(n.startswith("_xmlsignatures/") for n in self.names):
            self.signed = True
        else:
            self.signed = False

    def raw(self, name: str) -> bytes:
        try:
            return _read_zip_member_bounded(self._zip, name, self._budget, self._label)
        except (ValueError, KeyError, zipfile.BadZipFile, EOFError) as exc:
            raise CannotEdit("This file is damaged or too large to change.") from exc

    def xml(self, name: str) -> etree._Element:
        if name not in self._trees:
            raw = self.raw(name)
            if len(raw) > MAX_PART_BYTES:
                raise CannotEdit("This file is too large to change here.")
            self._trees[name] = parse_xml(raw)
        return self._trees[name]

    def touch(self, name: str) -> None:
        self._touched.add(name)

    def add(self, name: str, root: etree._Element, content_type: str) -> None:
        self._trees[name] = root
        self._touched.add(name)
        if name not in self.names:
            self.names.add(name)
            self._added.append(name)
            types = self.xml("[Content_Types].xml")
            etree.SubElement(
                types, f"{{{_CONTENT_TYPES}}}Override", PartName=f"/{name}", ContentType=content_type
            )
            self.touch("[Content_Types].xml")

    def drop(self, name: str) -> None:
        """Remove a part with its content type and every relationship to it."""
        if name not in self.names:
            return
        self.names.discard(name)
        self._dropped.add(name)
        types = self.xml("[Content_Types].xml")
        for node in types.findall(f"{{{_CONTENT_TYPES}}}Override"):
            if node.get("PartName", "").lstrip("/") == name:
                types.remove(node)
                self.touch("[Content_Types].xml")
        folder, leaf = name.rsplit("/", 1)
        for rels in [n for n in self.names if n.endswith(".rels") and n.startswith(f"{folder}/_rels/")]:
            root = self.xml(rels)
            for rel in list(root):
                if rel.get("Target", "").lstrip("/") in (leaf, name):
                    root.remove(rel)
                    self.touch(rels)

    def related(self, part: str, kind: str) -> str | None:
        """The part that ``part`` points to with a relationship of this kind."""
        folder, leaf = part.rsplit("/", 1)
        name = f"{folder}/_rels/{leaf}.rels"
        for rel in self.xml(name) if name in self.names else ():
            if rel.get("Type") == kind and rel.get("TargetMode") != "External":
                target = rel.get("Target", "")
                full = (
                    target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"{folder}/{target}")
                )
                if full in self.names:
                    return full
        return None

    def relate(self, part: str, kind: str, target: str) -> None:
        """Add a relationship from ``part`` to ``target`` (a name in the same folder) if there isn't one yet."""
        folder, leaf = part.rsplit("/", 1)
        name = f"{folder}/_rels/{leaf}.rels"
        if name not in self.names:
            self._trees[name] = etree.Element(f"{{{_RELS}}}Relationships", nsmap={None: _RELS})
            self.names.add(name)
            self._added.append(name)
        root = self.xml(name)
        if any(r.get("Type") == kind for r in root):
            return
        used = {r.get("Id") for r in root}
        rid = next(f"rId{n}" for n in range(1, 100_000) if f"rId{n}" not in used)
        etree.SubElement(root, f"{{{_RELS}}}Relationship", Id=rid, Type=kind, Target=target)
        self.touch(name)

    def save(self) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
            for info in self._zip.infolist():
                if info.filename in self._dropped:
                    continue
                if info.filename in self._touched:
                    zf.writestr(info.filename, self._serialized(info.filename))
                else:
                    copy = zipfile.ZipInfo(info.filename, info.date_time)
                    copy.external_attr, copy.compress_type = info.external_attr, info.compress_type
                    zf.writestr(copy, self._zip.read(info.filename))
            for name in self._added:
                if name not in self._dropped:
                    zf.writestr(name, self._serialized(name))
        return out.getvalue()

    def _serialized(self, name: str) -> bytes:
        return etree.tostring(self._trees[name], xml_declaration=True, encoding="UTF-8", standalone=True)


_QUOTES = {"'": "['\u2018\u2019]", '"': '["\u201c\u201d]', "-": "[-\u2010\u2011\u2013]"}


def find_spans(haystack: str, needle: str) -> list[tuple[int, int]]:
    """Up to three places where ``needle`` occurs, allowing only for different spacing and quote styles."""
    words = needle.split()
    if not words:
        return []
    found, at = [], haystack.find(needle)
    while at != -1 and len(found) < 3:
        found.append((at, at + len(needle)))
        at = haystack.find(needle, at + 1)
    if found:
        return found
    pattern = r"\s+".join("".join(_QUOTES.get(ch, re.escape(ch)) for ch in w) for w in words)
    for m in re.finditer(pattern, haystack):
        found.append(m.span())
        if len(found) == 3:
            break
    return found


GONE = "The text to change is no longer there."
AMBIGUOUS = "The text to change appears more than once, so it isn't clear which one was meant."
OVERLAP = "This overlaps with another change to the same text."
SAME = "The text already says this."
BAD_ACTION = "This kind of edit isn't supported."
BAD_EDIT = "This edit couldn't be read."
VALID_ACTIONS = frozenset({"replace", "insert_after"})


def edit_str(edit: dict, key: str) -> str:
    value = edit.get(key)
    return "" if value is None else str(value)


def refuse(edit: object, reason: str, place: str = "") -> dict:
    if not isinstance(edit, dict):
        return {
            "comment_id": "",
            "status": "refused",
            "place": place,
            "reason": reason,
            "before": "",
            "after": "",
        }
    return {
        "comment_id": edit_str(edit, "comment_id"),
        "status": "refused",
        "place": place,
        "reason": reason,
        "before": edit_str(edit, "old"),
        "after": edit_str(edit, "new"),
    }


def applied(edit: dict, place: str, before: str, after: str) -> dict:
    return {
        "comment_id": edit_str(edit, "comment_id"),
        "status": "applied",
        "place": place,
        "reason": "",
        "before": before,
        "after": after,
    }


def pick_spans(edits: list[dict], find: Callable[[dict], tuple[str, str] | None]) -> list[dict]:
    """Check edits against the text they name. Adds ``span`` to those that fit and ``refused`` (a reason) to the rest.

    ``find`` gives ``(text of the place, its name in words)`` for an edit. Spans are places in that text, and two edits
    that touch the same characters don't both go in.
    """
    taken: dict[str, list[tuple[int, int]]] = {}
    out = []
    for e in edits:
        if not isinstance(e, dict):
            out.append(
                {"comment_id": "", "old": "", "new": "", "span": None, "refused": BAD_EDIT, "place": ""}
            )
            continue
        place = find(e)
        row = {**e, "span": None, "refused": "", "place": place[1] if place else ""}
        out.append(row)
        action = e.get("action")
        if action is not None and action not in VALID_ACTIONS:
            row["refused"] = BAD_ACTION
            continue
        spans = find_spans(place[0], edit_str(e, "old")) if place else []
        if len(spans) != 1:
            row["refused"] = AMBIGUOUS if spans else GONE
            continue
        start, end = spans[0]
        if action != "insert_after":
            new = edit_str(e, "new")
            if place[0][start:end] == new or clean_text(place[0][start:end]) == clean_text(new):
                row["refused"] = SAME
                continue
            mine = taken.setdefault(edit_str(e, "ref"), [])
            if any(start < b and a < end for a, b in mine):
                row["refused"] = OVERLAP
                continue
            mine.append((start, end))
        row["span"] = (start, end)
    return out
