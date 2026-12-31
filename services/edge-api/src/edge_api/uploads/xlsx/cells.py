from __future__ import annotations

from dataclasses import dataclass

from edge_api.uploads.left_out import LeftOut
from edge_api.uploads.limits import MAX_CELL_CHARS
from edge_api.uploads.xlsx.formats import _format_xlsx_numeric


@dataclass
class CellValues:
    """What the whole workbook shares to read a cell: its texts, its number formats and how it counts dates."""

    strings: list[str]
    formats: dict[str, tuple[int, int, int]]
    date1904: bool
    left_out: LeftOut


class CellReader:
    """Puts one cell together from the tags inside it."""

    def __init__(self, values: CellValues) -> None:
        self._values = values
        self.is_open = False
        self._kind = ""
        self._format: tuple[int, int, int] | None = None
        self._value = ""
        self._formula = ""
        self._in_inline_text = False
        self._inline_parts: list[str] = []

    def open(self, attrs: dict[str, str]) -> None:
        self.is_open = True
        self._kind = attrs.get("t", "")
        self._format = self._values.formats.get(attrs.get("s") or "")
        self._value = ""
        self._formula = ""
        self._in_inline_text = False
        self._inline_parts.clear()

    def open_inline_text(self) -> None:
        if self.is_open:
            self._in_inline_text = True

    def add_inline_text(self, text: str) -> None:
        if self._in_inline_text and text:
            self._inline_parts.append(text)

    def close_inline_text(self) -> None:
        if self._in_inline_text:
            self._in_inline_text = False
            self._value = "".join(self._inline_parts)

    def set_value(self, text: str) -> None:
        if not self.is_open:
            return
        if self._kind == "s":
            self._value = self._shared_string(text)
        elif self._kind == "b":
            self._value = "TRUE" if text.strip().lower() in ("1", "true") else "FALSE"
        elif self._kind in ("", "n"):
            self._value = _format_xlsx_numeric(text, self._format, self._values.date1904)
        else:
            self._value = text

    def set_formula(self, text: str) -> None:
        if self.is_open and text:
            self._formula = f"={text}"

    def close(self) -> str:
        """The cell's text on one line: its value, or its formula when it has no value."""
        self.is_open = False
        text = (self._value or self._formula).replace("\r", " ").replace("\n", " ").strip()
        if len(text) > MAX_CELL_CHARS:
            self._values.left_out.add("Some very long cell values were shortened.")
        return text[:MAX_CELL_CHARS]

    def _shared_string(self, number: str) -> str:
        if number.isdigit() and int(number) < len(self._values.strings):
            return self._values.strings[int(number)]
        self._values.left_out.add("Some text references in the workbook could not be resolved.")
        return ""
