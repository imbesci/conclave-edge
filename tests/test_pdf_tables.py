"""A PDF table with blank cells keeps its columns in the text."""

from __future__ import annotations

import re

import pytest
from edge_api import pdf_tables, uploads

from .helpers import minimal_pdf

# Widths in Helvetica, thousandths of the font size
WIDE = {**dict.fromkeys("0123456789", 556), **dict.fromkeys(".,/ ", 278), "(": 333, ")": 333, "x": 500, "$": 556, "-": 333}
RIGHT = (300, 370, 440, 510)
HEAD = ["($ in millions)", "FY2022", "FY2023", "FY2024", "LTM"]
ROWS = [
    ["Revenue", "1,204.5", "1,310.2", "1,455.0", "1,502.3"],
    ["Restructuring", "", "(12.4)", "", ""],
    ["Impairment", "", "", "(45.0)", "(45.0)"],
    ["One-off gain", "8.1", "", "", ""],
    ["Net debt / EBITDA", "", "3.1x", "", "2.8x"],
]


def _width(text: str) -> float:
    return sum(WIDE.get(c, 667) for c in text) / 100  # at 10 points


def _pdf(cells: list[tuple[float, float, str]]) -> bytes:
    """One page with each text drawn at its own place."""
    esc = lambda t: t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = "BT /F1 10 Tf " + " ".join(f"1 0 0 1 {x:.2f} {y} Tm ({esc(t)}) Tj" for x, y, t in cells) + " ET"
    # The helper's page with its text replaced
    data = minimal_pdf("@")
    old = re.search(rb"<< /Length \d+ >>\nstream\n.*?\nendstream", data, re.DOTALL)
    body = f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream".encode()
    return data[: old.start()] + body + data[old.end() :]  # pypdf finds the objects again


def _cells(rows: list[list[str]], top: int = 700) -> list[tuple[float, float, str]]:
    out = []
    for i, row in enumerate(rows):
        for k, t in enumerate(row):
            if t:
                out.append((72.0 if k == 0 else RIGHT[k - 1] - _width(t), top - 14 * i, t))
    return out


def _read(data: bytes) -> tuple[str, str]:
    parsed = uploads.parse_upload("q.pdf", data)
    return "\n".join(s["text"] for s in parsed.chunks), parsed.meta.get("notice", "")


def _column(lines: list[str], row: str, figure: str) -> list[str]:
    """The column names a figure ends under."""
    head = next(x for x in lines if "FY2022" in x)
    line = next(x for x in lines if x.startswith(row))
    return [n for n in HEAD[1:] if head.index(n) + len(n) in [m.end() for m in re.finditer(re.escape(figure), line)]]


@pytest.mark.parametrize("order", ["by row", "by column"])
@pytest.mark.parametrize("corner", ["($ in millions)", ""])
def test_a_figure_after_a_blank_cell_stays_under_its_column(order, corner):
    cells = _cells([[corner, *HEAD[1:]], *ROWS])
    if order == "by column":
        cells.sort(key=lambda c: (c[0] > 200, round((c[0] + _width(c[2])) / 10) if c[0] > 200 else 0, -c[1]))
    text, notice = _read(_pdf(cells))
    lines = text.split("\n")
    assert _column(lines, "Restructuring", "(12.4)") == ["FY2023"]
    assert _column(lines, "Impairment", "(45.0)") == ["FY2024", "LTM"]
    assert _column(lines, "One-off gain", "8.1") == ["FY2022"]
    assert _column(lines, "Net debt", "2.8x") == ["LTM"]
    assert "Restructuring (12.4)" in re.sub(r"\s+", " ", text)  # quotes are matched apart from spacing
    assert notice == ""


def test_headings_over_two_columns_and_a_column_with_nothing_in_it():
    names = ["$m", "Actual", "Budget", "Actual", "Budget"]
    top = [(300.0, 714, "FY2023"), (440.0, 714, "FY2024")]
    over, under, _, short, *_ = _read(_pdf([*top, *_cells([names, *ROWS])]))[0].split("\n")
    second = under.index("Budget") + len("Budget")  # where the first Budget column ends and FY2024 begins
    assert over.index("FY2023") < under.index("Budget") and second < over.index("FY2024") < under.rindex("Budget")
    assert short.index("(12.4)") + len("(12.4)") == second

    rows = [HEAD, ["Income"], ["Revenue", "1.0", "2.0", "", "4.0"], ["", "", "9.9", "", ""], ["Costs"], ["Wages", "5.0", "", "", "6.0"]]
    lines = _read(_pdf(_cells(rows)))[0].split("\n")
    assert _column(lines, "Revenue", "4.0") == _column(lines, "Wages", "6.0") == ["LTM"]
    assert _column(lines, " ", "9.9") == ["FY2023"]  # a subtotal with no label


def test_a_page_kept_on_its_side_is_read_as_it_is_shown():
    # Drawn up the page, and turned a quarter when shown
    data = _pdf(_cells([HEAD, *ROWS])).replace(b"/MediaBox", b"/Rotate 90 /MediaBox")
    data = re.sub(rb"1 0 0 1 (\S+) (\d+) Tm", lambda m: b"0 1 -1 0 %d %s Tm" % (792 - int(m[2]), m[1]), data)
    data = re.sub(rb"/Length \d+", b"/Length %d" % len(re.search(rb"stream\n(.*?)\nendstream", data, re.DOTALL)[1]), data)
    lines = _read(data)[0].split("\n")
    assert _column(lines, "Restructuring", "(12.4)") == ["FY2023"]


def test_only_the_table_changes_on_its_page():
    prose = [(72, 760, "Results for the year are set out below."), (72, 600, "Leverage fell to 2.8x in 2024.")]
    text, _ = _read(_pdf([prose[0], *_cells([HEAD, *ROWS]), prose[1]]))
    lines = text.split("\n")
    assert lines[0] == prose[0][2] and lines[-1] == prose[1][2]


def _plain(data: bytes) -> str:
    import io

    from pypdf import PdfReader

    return PdfReader(io.BytesIO(data)).pages[0].extract_text().strip()


@pytest.mark.parametrize(
    "cells",
    [
        _cells([HEAD, *(r for r in ROWS if all(r)), ["EBITDA", "210.0", "240.1", "260.4", "271.9"]]),
        [
            (x, 700 - 14 * i, t)
            for x in (72, 320)
            for i, t in enumerate(["Sales rose in 2024", "to 1,455.0 from", "1,310.2 2023", "and 12.4 12.5 13.0", "2022", "8.1"])
        ],
    ],
    ids=["full table", "prose in two columns"],
)
def test_other_pages_read_as_before(cells):
    data = _pdf(cells)
    assert _read(data) == (_plain(data), "")


@pytest.mark.parametrize("why", ["error", "no time", "too long"])
def test_a_table_that_cannot_be_lined_up_keeps_its_text_and_says_so(monkeypatch, why):
    data = _pdf(_cells([HEAD, *ROWS]))
    if why == "error":
        monkeypatch.setattr(pdf_tables, "_words", lambda page: 1 / 0)
    elif why == "no time":
        monkeypatch.setattr(uploads, "PDF_TABLE_SECONDS", 0.0)
    else:
        monkeypatch.setattr(uploads, "MAX_SECTION_CHARS", 200)
    text, notice = _read(data)
    assert text == _plain(data)
    assert "page 1" in notice and "which column" in notice
