"""A PDF table with blank cells keeps its columns in the text."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from edge_api.uploads import csv_text, extracting, pdf_tables, pdf_text, sections
from edge_api.uploads.xlsx import row_chunks, sheet_rows

from tests.helpers import minimal_pdf

WIDE = {
    **dict.fromkeys("0123456789", 556),
    **dict.fromkeys(".,/ ", 278),
    "(": 333,
    ")": 333,
    "x": 500,
    "$": 556,
    "-": 333,
}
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
    return sum(WIDE.get(c, 667) for c in text) / 100


def _pdf(cells: list[tuple[float, float, str]]) -> bytes:
    """One page with each text drawn at its own place."""
    esc = lambda t: t.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = "BT /F1 10 Tf " + " ".join(f"1 0 0 1 {x:.2f} {y} Tm ({esc(t)}) Tj" for x, y, t in cells) + " ET"
    data = minimal_pdf("@")
    old = re.search(rb"<< /Length \d+ >>\nstream\n.*?\nendstream", data, re.DOTALL)
    body = f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream".encode()
    return data[: old.start()] + body + data[old.end() :]


def _cells(rows: list[list[str]], top: int = 700) -> list[tuple[float, float, str]]:
    out = []
    for i, row in enumerate(rows):
        for k, t in enumerate(row):
            if t:
                out.append((72.0 if k == 0 else RIGHT[k - 1] - _width(t), top - 14 * i, t))
    return out


def _read(data: bytes) -> tuple[str, str]:
    parsed = extracting.parse_upload("q.pdf", data)
    return "\n".join(s["text"] for s in parsed.chunks), parsed.meta.get("notice", "")


def _column(lines: list[str], row: str, figure: str) -> list[str]:
    """The column names a figure ends under."""
    head = next(x for x in lines if "FY2022" in x)
    line = next(x for x in lines if x.startswith(row))
    return [
        n
        for n in HEAD[1:]
        if head.index(n) + len(n) in [m.end() for m in re.finditer(re.escape(figure), line)]
    ]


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
    assert "Restructuring (12.4)" in re.sub(r"\s+", " ", text)
    assert notice == ""


def test_headings_over_two_columns_and_a_column_with_nothing_in_it():
    names = ["$m", "Actual", "Budget", "Actual", "Budget"]
    top = [(300.0, 714, "FY2023"), (440.0, 714, "FY2024")]
    over, under, _, short, *_ = _read(_pdf([*top, *_cells([names, *ROWS])]))[0].split("\n")
    second = under.index("Budget") + len("Budget")
    assert over.index("FY2023") < under.index("Budget") and second < over.index("FY2024") < under.rindex(
        "Budget"
    )
    assert short.index("(12.4)") + len("(12.4)") == second

    rows = [
        HEAD,
        ["Income"],
        ["Revenue", "1.0", "2.0", "", "4.0"],
        ["", "", "9.9", "", ""],
        ["Costs"],
        ["Wages", "5.0", "", "", "6.0"],
    ]
    lines = _read(_pdf(_cells(rows)))[0].split("\n")
    assert _column(lines, "Revenue", "4.0") == _column(lines, "Wages", "6.0") == ["LTM"]
    assert _column(lines, " ", "9.9") == ["FY2023"]


def test_a_page_kept_on_its_side_is_read_as_it_is_shown():
    data = _pdf(_cells([HEAD, *ROWS])).replace(b"/MediaBox", b"/Rotate 90 /MediaBox")
    data = re.sub(rb"1 0 0 1 (\S+) (\d+) Tm", lambda m: b"0 1 -1 0 %d %s Tm" % (792 - int(m[2]), m[1]), data)
    data = re.sub(
        rb"/Length \d+",
        b"/Length %d" % len(re.search(rb"stream\n(.*?)\nendstream", data, re.DOTALL)[1]),
        data,
    )
    lines = _read(data)[0].split("\n")
    assert _column(lines, "Restructuring", "(12.4)") == ["FY2023"]


def test_only_the_table_changes_on_its_page():
    prose = [
        (72, 760, "Results for the year are set out below."),
        (72, 600, "Leverage fell to 2.8x in 2024."),
    ]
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
            for i, t in enumerate(
                ["Sales rose in 2024", "to 1,455.0 from", "1,310.2 2023", "and 12.4 12.5 13.0", "2022", "8.1"]
            )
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
        monkeypatch.setattr(pdf_text, "PDF_TABLE_SECONDS", 0.0)
    else:
        monkeypatch.setattr(csv_text, "MAX_SECTION_CHARS", 200)
        monkeypatch.setattr(pdf_text, "MAX_SECTION_CHARS", 200)
        monkeypatch.setattr(sections, "MAX_SECTION_CHARS", 200)
        monkeypatch.setattr(row_chunks, "MAX_SECTION_CHARS", 200)
        monkeypatch.setattr(sheet_rows, "MAX_SECTION_CHARS", 200)
    text, notice = _read(data)
    assert text == _plain(data)
    assert "page 1" in notice and "which column" in notice


SAMPLES = Path(__file__).parents[2] / "web/src/test/pdf-tables.json"
INCOME = [
    ["", "2025", "2024", "2023"],
    ["Revenue", "$ 1,310.8", "$ 1,204.2", "$ 1,101.0"],
    ["Cost of revenue", "(812.4)", "(760.1)", "(701.5)"],
    ["Gross profit", "498.4", "444.1", "399.5"],
    ["Selling, general and administrative", "(262.8)", "(251.0)", "(240.2)"],
    ["Provision for income taxes", "47.4", "41.0", "36.2"],
    ["Net income", "142.2", "118.9", "97.3"],
    ["Diluted earnings per share", "2.35", "1.97", "1.61"],
]
STATEMENTS: dict[str, tuple[list[list[str]], tuple[int, ...]]] = {
    "pnl": (INCOME, (330, 420, 510)),
    "blank": ([*INCOME[:5], ["Restructuring charges", "", "(9.0)", ""], *INCOME[5:]], (330, 420, 510)),
    "debt": (
        [
            ["Facility", "Outstanding", "Rate", "Maturity"],
            ["Revolving credit facility", "$ 85.0", "S+225", "June 2029"],
            ["Term Loan A", "$ 250.0", "S+275", "June 2029"],
            ["Term Loan B", "$ 400.0", "S+325", "June 2031"],
            ["7.00% Senior Notes", "$ 300.0", "7.00%", "March 2030"],
            ["6.50% Senior Notes", "$ 300.0", "6.50%", "March 2032"],
            ["Total debt", "$ 1,335.0", "", ""],
        ],
        (300, 380, 480),
    ),
    "single": (
        [
            ["", "December 31, 2025"],
            ["Cash and equivalents", "112.4"],
            ["Restricted cash", "31.0"],
            ["Total current assets", "640.2"],
            ["Goodwill", "1,020.7"],
        ],
        (420,),
    ),
    "cap": (
        [
            ["", "Amount", "x EBITDA"],
            ["Senior secured debt", "650.0", "2.6x"],
            ["Total debt", "1,250.0", "5.0x"],
            ["Net debt", "1,137.6", "4.5x"],
        ],
        (330, 420),
    ),
}


def statement(name: str) -> bytes:
    """A page with a table between two pieces of prose."""
    rows, right = STATEMENTS[name]
    prose = [
        (720, "The following table presents our results of operations for the periods shown."),
        (704, "Amounts are in millions, except per share data."),
        (
            300,
            "Net debt was $398 million at year end, down from $410 million a year earlier. We expect it to",
        ),
        (286, "fall further in 2026."),
    ]
    table = [
        (72.0 if k == 0 else right[k - 1] - _width(t), 640 - 14 * i, t)
        for i, row in enumerate(rows)
        for k, t in enumerate(row)
        if t
    ]
    return _pdf([(72, y, t) for y, t in prose[:2]] + table + [(72, y, t) for y, t in prose[2:]])


def test_the_samples_the_web_tests_use_are_what_the_reader_gives():
    assert {name: _read(statement(name))[0] for name in STATEMENTS} == json.loads(SAMPLES.read_text())
