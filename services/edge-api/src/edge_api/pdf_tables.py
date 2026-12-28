"""Keeps the columns of a PDF table that has blank cells.

The plain text of a page puts one space between the figures of a row, so a figure after a blank cell reads as if it
stood in an earlier column. Here the rows of such a table are lined up again from where the words stand on the page. Only
spaces are added, so a quote of a row still matches it, and every other line keeps its plain text.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

MAX_WORDS = 20_000  # on one page
MAX_WIDTH = 400  # characters in one lined-up row
CELL_GAP = 0.9  # of the text height: a wider gap starts a new cell. A space is about 0.3
FIGURE_GAP = 0.5  # the same between two figures, which stand closer together than words do

_MONTH = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
_PERIOD = re.compile(
    rf"(?:(?:fy|cy|q[1-4]|h[12]|[1-4]q|[12]h|{_MONTH})[\s\-]?){{1,3}}(?:\d\d?,\s?)?['’]?(?:\d\d){{0,2}}[aefbp]?"
    r"|(?:19|20)\d\d\s?[aefbp]?|ltm|ttm|ytd|ntm",
    re.IGNORECASE,
)
_FIGURE = re.compile(
    r"[(\[+\-–−]*\s?[$€£¥]?\s?[(+\-–−]?\d[\d.,]*(?: \d{3}[\d.,]*)*\s?(?:%|x|bps|[kmb]n?)?\s?\)?\s?[%x]?[*†‡]*"  # a figure
    r"|[$€£¥]?\s?[-–—−]+|n/?[am]\.?|nmf?|nil",  # what stands for one
    re.IGNORECASE,
)
_LONGEST = 40  # characters in a figure or period
_SIGN = re.compile(r"[$€£¥(]+")
_CLOSE = re.compile(r"[)%x*]+")


@dataclass
class _Cell:
    x0: float
    x1: float
    text: str

    @property
    def period(self) -> bool:
        return len(self.text) <= _LONGEST and bool(_PERIOD.fullmatch(self.text))

    @property
    def value(self) -> bool:
        return self.period or (len(self.text) <= _LONGEST and bool(_FIGURE.fullmatch(self.text)))


Row = list[_Cell]


def _squeeze(text: str) -> str:
    return re.sub(r"\s+", "", text)


def may_have_gaps(text: str) -> bool:
    """Whether the plain text looks like a table whose rows have differing numbers of figures. Cheap: run on all pages."""
    ends, alone = [], 0
    for line in text.split("\n"):
        words = line.split()
        n = figures = 0
        for w in reversed(words):
            if len(w) <= _LONGEST and (_FIGURE.fullmatch(w) or _PERIOD.fullmatch(w)):
                figures += 1
            elif not (_SIGN.fullmatch(w) or _CLOSE.fullmatch(w)):
                break
            n += 1
        if figures == 1 and n == len(words):
            alone += 1
        if figures:
            ends.append(figures)
    return alone >= 4 or (len(ends) >= 3 and max(ends) >= 2 and min(ends) < max(ends))


def _words(page: Any) -> Iterator[tuple[float, float, float, float, str]]:
    """``(line position, height, left, right, text)`` for each word, or part of one, as it is drawn."""
    from pypdf._page import _create_fonts, _get_font_resources, _get_page_resources
    from pypdf._text_extraction._layout_mode._fixed_width_page import recurse_to_target_op, set_font_operation
    from pypdf._text_extraction._layout_mode._text_state_manager import TextStateManager
    from pypdf.generic import ContentStream

    fonts = _create_fonts(_get_font_resources(_get_page_resources(page)))
    contents = page.get("/Contents")
    if contents is None:
        return
    ops = iter(ContentStream(contents.get_object(), page.pdf, "bytes").operations)
    state = TextStateManager()
    if turn := {90: (0, -1, 1, 0, 0, 0), 180: (-1, 0, 0, -1, 0, 0), 270: (0, 1, -1, 0, 0, 0)}.get(page.rotation % 360):
        state.add_cm(*turn)  # a page kept on its side reads as it is shown
    for operands, op in ops:
        if op == b"Tf":
            set_font_operation(state, fonts, operands)
        elif op not in (b"BT", b"q"):
            state.set_state_param(op, operands)
        else:
            for t in recurse_to_target_op(ops, state, b"ET" if op == b"BT" else b"Q", fonts)[1]:
                if t.rotated or not t.font.interpretable:
                    continue
                y, size = -t.ty * (-1 if t.flip_vertical else 1), t.font_height
                if not re.search(r"\s", t.text):
                    if t.text:
                        yield y, size, t.tx, t.displaced_tx, t.text
                    continue
                raw = t._raw_chars if len(t._raw_chars) == len(t.text) else t.text
                whole = t.word_tx(raw)
                scale = (t.displaced_tx - t.tx) / whole if whole else 0.0
                for m in re.finditer(r"\S+", t.text):
                    left = t.tx + scale * t.word_tx(raw[: m.start()])
                    yield y, size, left, t.tx + scale * t.word_tx(raw[: m.end()]), m[0]


def _rows(page: Any) -> list[Row]:
    words = []
    for w in _words(page):
        words.append(w)
        if len(words) > MAX_WORDS:
            raise ValueError("too many words on the page")
    words.sort(key=lambda w: w[0])
    lines: list[list[tuple[float, float, float, float, str]]] = []
    for w in words:
        if lines and w[0] - lines[-1][0][0] < 0.5 * min(w[1], lines[-1][0][1]):
            lines[-1].append(w)
        else:
            lines.append([w])
    return [_cells(line) for line in lines]


def _cells(line: list[tuple[float, float, float, float, str]]) -> Row:
    parts: Row = []
    size = max(w[1] for w in line)
    for _, _, x0, x1, text in sorted(line, key=lambda w: w[2]):  # letters and pieces of words first
        if parts and x0 - parts[-1].x1 < 0.12 * size:
            parts[-1].text += text
            parts[-1].x1 = max(parts[-1].x1, x1)
        else:
            parts.append(_Cell(x0, x1, text))
    cells: Row = []
    for p in parts:
        last = cells[-1] if cells else None
        if last and _SIGN.fullmatch(last.text):  # a "$" at the left edge of the column belongs to its figure
            last.x0, last.x1, last.text = p.x0, p.x1, f"{last.text} {p.text}"
        elif last and (
            p.x0 - last.x1 < (FIGURE_GAP if last.value and p.value else CELL_GAP) * size
            or (last.value and _CLOSE.fullmatch(p.text) and p.x0 - last.x1 < 2 * size)
        ):
            last.x1, last.text = max(last.x1, p.x1), f"{last.text} {p.text}"
        else:
            cells.append(p)
    return cells


def _tables(rows: list[Row]) -> Iterator[list[Row]]:
    """Runs of rows with figures in cells of their own, with the column names above them."""
    at = [i for i, r in enumerate(rows) if any(c.value for c in r[1:])]
    while at:
        n = 1
        while n < len(at) and at[n] - at[n - 1] <= 3:
            n += 1
        first, last = at[0], at[n - 1]
        for _ in range(3):
            if first and len(rows[first - 1]) > 1:
                first -= 1
        while last + 1 < len(rows) and len(rows[last + 1]) == 1 and rows[last + 1][0].value:
            last += 1  # a figure with no label, under the last row
        yield rows[first : last + 1]
        at = [i for i in at[n:] if i > last]


def _overlap(c: _Cell, x0: float, x1: float) -> bool:
    return min(c.x1, x1) - max(c.x0, x0) > 0.15 * min(c.x1 - c.x0, x1 - x0)


def _columns(cells: list[_Cell]) -> list[tuple[float, float]]:
    out: list[tuple[float, float]] = []
    for c in sorted(cells, key=lambda c: c.x0):
        if out and _overlap(c, *out[-1]):
            out[-1] = (out[-1][0], max(out[-1][1], c.x1))
        else:
            out.append((c.x0, c.x1))
    return out


def _place(table: list[Row]) -> tuple[list[list[tuple[int, int]]], int] | None:
    """The first and last column of each cell (-1 for a row's label), if this is a table with blank cells. Raises
    ``ValueError`` if it is one but its columns run into each other."""
    columns = _columns([c for r in table for c in r if c.value and not c.period])
    if not columns:
        return None
    body = next(i for i, r in enumerate(table) if any(c.value and not c.period for c in r))
    # The row of column names. A heading above it may stand over several columns.
    names = max((i for i in range(body) if len(table[i]) > 1), default=0)
    for periods in (True, False):  # then the columns with only a year or a name at the top, or words in them
        cells = [c for r in table[names:] for c in (r if periods else r[1:]) if c.period or not (periods or c.value)]
        columns = sorted(columns + _columns([c for c in cells if not any(_overlap(c, *k) for k in columns)]))
        if len(columns) < 2:
            return None
    head, rest = ([c for r in part for c in r] for part in (table[:body], table[body:]))
    # A name that is centered over right-aligned figures may stand just beside them
    k = 0
    while k < len(columns):
        if not any(_overlap(c, *columns[k]) for c in rest):
            near = [
                j for j in (k - 1, k + 1)
                if 0 <= j < len(columns) and not any(_overlap(c, *columns[j]) for c in head)
            ]  # fmt: skip
            if len(near) == 1:
                a, b = sorted((k, near[0]))
                columns[a : b + 1] = [(columns[a][0], max(columns[a][1], columns[b][1]))]
                k = a
        k += 1
    full = sum(sum(c.value for c in r) >= 2 for r in table)
    if not full or any(len(c.text) > 60 for r in table for c in r[1:]):
        return None  # prose in columns
    gaps = clash = False
    placed = []
    for at, r in enumerate(table):
        spots: list[tuple[int, int]] = []
        for i, c in enumerate(r):
            hit = [k for k, (x0, x1) in enumerate(columns) if _overlap(c, x0, x1)]
            if not c.value and i == 0 and (not hit or c.x0 < columns[0][0] - 2):
                hit = [-1]
            if not hit and at < names:  # between two columns, so over both
                right = sum(x0 < c.x0 for x0, _ in columns)
                hit = sorted({max(right - 1, 0), min(right, len(columns) - 1)})
            clash |= not hit or bool(spots and hit[0] <= spots[-1][1]) or (c.value and not c.period and len(hit) > 1)
            spots.append((hit[0], hit[-1]) if hit else (-1, -1))
        placed.append(spots)
        filled = {k for a, b in spots for k in range(max(a, 0), b + 1)}
        gaps |= any(c.value for c in r) and len(filled) < len(columns)
    if not gaps:
        return None
    if clash:
        raise ValueError("the columns run into each other")
    return placed, len(columns)


def _line_up(texts: list[list[str]], placed: list[list[tuple[int, int]]], n: int) -> list[str]:
    """Figures end where their column ends; a heading over several columns starts where the first of them does."""
    out = [""] * len(texts)
    end = max((len(t[0]) for t, s in zip(texts, placed, strict=True) if len(t) > 1 and s[0][0] < 0), default=0)
    for r, (t, s) in enumerate(zip(texts, placed, strict=True)):
        if s and s[0][0] < 0:
            out[r] = t[0]
    for k in range(n):
        start = end + 2 if end else 0
        here = [(r, texts[r][i], s) for r, spots in enumerate(placed) for i, s in enumerate(spots) if s[0] == k]
        single = [t for _, t, s in here if s[1] == k]
        starts = {r: max(start, len(out[r]) + 2 if out[r] else 0) for r, _, _ in here}
        end = max([start + 1, *(starts[r] + len(t) for r, t, s in here if s[1] == k)]) if single else start + 1
        for r, t, s in here:
            out[r] = out[r].ljust(end - len(t) if s[1] == k else starts[r]) + t
    if max(map(len, out)) > MAX_WIDTH:
        raise ValueError("the table is too wide")
    return out


def _cut(line: str, cells: Row) -> list[str]:
    """The plain line cut into the row's cells, so that the words in a cell keep their own spacing."""
    out, at = [], 0
    for c in cells:
        need, start = len(_squeeze(c.text)), at
        while need:
            need -= not line[at].isspace()
            at += 1
        out.append(line[start:at].strip())
    return out


def _find(lines: list[str], want: str) -> tuple[int, int] | None:
    """The run of lines that has these characters, in whichever order the file draws them."""
    size, count = [len(x) for x in lines], Counter(want)
    for i in range(len(lines)):
        total, j = 0, i
        while j < len(lines) and total < len(want):
            total += size[j]
            j += 1
        if size[i] and total == len(want) and Counter("".join(lines[i:j])) == count:
            return i, j
    return None


def keep_columns(page: Any, text: str) -> tuple[str, bool]:
    """The page's text with its gappy tables lined up, and whether there is one whose columns could not be told."""
    try:
        rows = _rows(page)
        drawn = sum(len(_squeeze(c.text)) for r in rows for c in r)
        lost = drawn < 0.8 * len(_squeeze(text))  # some of it is drawn in a way that has no positions here
    except Exception:  # noqa: BLE001 - the plain text is still there
        return text, True
    lines = text.split("\n")
    for table in _tables(rows):
        try:
            if not (found := _place(table)):
                continue
            row_text = ["".join(_squeeze(c.text) for c in r) for r in table]
            squeezed = [_squeeze(x) for x in lines]
            span = _find(squeezed, "".join(row_text))
            if not span:
                raise ValueError("the table is not in one piece in the text")
            plain = dict(zip(squeezed[span[0] : span[1]], lines[span[0] : span[1]], strict=True))
            texts = [
                _cut(plain[key], r) if key in plain else [c.text for c in r]
                for key, r in zip(row_text, table, strict=True)
            ]
            lines[span[0] : span[1]] = _line_up(texts, *found)
        except Exception:  # noqa: BLE001
            lost = True
    return "\n".join(lines), lost
