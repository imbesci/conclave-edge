from __future__ import annotations

import re
from collections.abc import Callable, Iterable

from edge_api.uploads.docx.section_writer import SectionWriter
from edge_api.uploads.docx.tables import TableStack
from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_DOCX_PARAGRAPHS


class DocumentFull(Exception):
    """The document has more paragraphs than are read."""


def _attribute(attrs: dict[str, str], ending: str) -> str:
    return next((value for name, value in attrs.items() if name.endswith(ending)), "")


def _is_heading(style: str) -> bool:
    return style.lower().startswith("heading") or style.lower() == "title"


class BodyReader:
    """Reads the main text of a document: its paragraphs, tables and page breaks, and which notes it refers to."""

    def __init__(self, writer: SectionWriter, left_out: LeftOut) -> None:
        self.paragraphs = 0
        self.tables = TableStack(left_out)
        self.note_references: dict[str, list[str]] = {"footnoteReference": [], "endnoteReference": []}
        self._writer = writer
        self._left_out = left_out
        self._depth = 0
        self._style = ""
        self._parts: list[str] = []
        self._on_start: dict[str, Callable[[dict[str, str]], None]] = {
            "tbl": lambda _attrs: self.tables.open_table(),
            "tr": lambda _attrs: self.tables.open_row(),
            "tc": lambda _attrs: self.tables.open_cell(),
            "p": lambda _attrs: self._open_paragraph(),
            "pStyle": self._set_style,
            "lastRenderedPageBreak": lambda _attrs: self._break_page(),
            "br": self._break_line,
            "cr": lambda _attrs: self._add_text("\n"),
            "tab": lambda _attrs: self._add_text(" "),
            "ptab": lambda _attrs: self._add_text(" "),
            "noBreakHyphen": lambda _attrs: self._add_text("-"),
            "footnoteReference": lambda attrs: self._refer_to_note("footnoteReference", attrs),
            "endnoteReference": lambda attrs: self._refer_to_note("endnoteReference", attrs),
        }
        self._on_end: dict[str, Callable[[str], None]] = {
            "t": self._add_text,
            "p": lambda _text: self._close_paragraph(),
            "tc": lambda _text: self.tables.close_cell(),
            "tr": lambda _text: self._close_row(),
            "tbl": lambda _text: self._close_table(),
        }

    def read(self, events: Iterable[tuple]) -> None:
        """Read the events of ``word/document.xml``. ``Fallback`` holds a second copy of a drawing's text, for older
        versions of Word, so it is passed over."""
        fallback_depth = 0
        try:
            for event, tag, attrs, text in events:
                if self._writer.is_full:
                    break
                if tag == "Fallback":
                    fallback_depth += 1 if event == "start" else -1
                elif fallback_depth:
                    continue
                elif event == "start":
                    if tag in self._on_start:
                        self._on_start[tag](attrs)
                elif tag in self._on_end:
                    self._on_end[tag](text)
        except DocumentFull:
            self._left_out.add(f"Only the first {MAX_DOCX_PARAGRAPHS:,} paragraphs were read.")
        self._writer.flush()

    def _add_text(self, text: str) -> None:
        if self._depth and text:
            self._parts.append(text)

    def _open_paragraph(self) -> None:
        self._depth += 1
        if self._depth == 1:
            self._style = ""
            self._parts.clear()
        else:
            self._separate_nested_paragraph()

    def _separate_nested_paragraph(self) -> None:
        if self._parts and self._parts[-1] != "\n":
            self._parts.append("\n")

    def _set_style(self, attrs: dict[str, str]) -> None:
        if self._depth == 1 and not self._style:
            self._style = _attribute(attrs, "val")

    def _break_page(self) -> None:
        if not self.tables:
            self._writer.start_page()

    def _break_line(self, attrs: dict[str, str]) -> None:
        if not self._depth:
            return
        is_page_break = any(name.endswith("type") and value == "page" for name, value in attrs.items())
        if is_page_break and not self.tables:
            self._writer.start_page()
        else:
            self._add_text("\n")

    def _refer_to_note(self, kind: str, attrs: dict[str, str]) -> None:
        note = next((value for name, value in attrs.items() if name.rsplit(":", 1)[-1] == "id"), "")
        self.note_references[kind].append(note)

    def _close_paragraph(self) -> None:
        self._depth = max(0, self._depth - 1)
        if self._depth:
            self._separate_nested_paragraph()
            return
        text = re.sub(r"[ \t]+", " ", "".join(self._parts)).strip()
        self._parts.clear()
        if not text:
            return
        if self.tables.in_cell:
            self.tables.add_to_cell(text)
        elif not self.tables:
            self._add_paragraph(text)

    def _add_paragraph(self, text: str) -> None:
        self.paragraphs += 1
        if self.paragraphs > MAX_DOCX_PARAGRAPHS:
            raise DocumentFull
        if _is_heading(self._style):
            self._writer.start_heading(text[:120])
        self._writer.add(text)

    def _close_row(self) -> None:
        line = self.tables.close_row()
        if line is None:
            return
        if self.paragraphs <= MAX_DOCX_PARAGRAPHS:
            self.paragraphs += 1
            self._writer.add(line)
        else:
            self._left_out.add()

    def _close_table(self) -> None:
        line = self.tables.close_table()
        if line is not None and self.paragraphs <= MAX_DOCX_PARAGRAPHS:
            self.paragraphs += 1
            self._writer.add(line)
        if not self.tables and self.paragraphs > MAX_DOCX_PARAGRAPHS:
            raise DocumentFull
