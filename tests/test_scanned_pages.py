"""Scanned documents: their words are recognized, in reading order, with where each line is on the page."""

from __future__ import annotations

import pytest
from edge_api.uploads import scanned_pages
from edge_api.uploads.extracting import extract_file_streaming, parse_upload_path
from PIL import Image, ImageDraw, ImageFont

W, H = 1240, 1754


def scan(lines: list[tuple[int, int, str]], *, turn: int = 0) -> Image.Image:
    im = Image.new("L", (W, H), 250)
    font = ImageFont.load_default(26)
    for x, y, text in lines:
        ImageDraw.Draw(im).text((x, y), text, fill=20, font=font)
    return im.rotate(turn, expand=True)


def pdf(tmp_path, *pages: Image.Image, name: str = "scan.pdf"):
    path = tmp_path / name
    pages[0].save(path, save_all=True, append_images=pages[1:], resolution=150)
    return path


TERMS = [
    (120, 150, "Facility Agreement"),
    (120, 260, "The Total Net Leverage Ratio may not exceed 4.75 to 1.00"),
    (120, 300, "on the last day of any fiscal quarter."),
    (120, 420, "Interest is paid at SOFR plus 325 basis points."),
]


def read(path):
    sections, layouts = [], {}

    def keep(start, batch, _pages, lays):
        assert start == len(sections)
        sections.extend(batch)
        layouts.update({x["page"]: x["lines"] for x in lays})

    return extract_file_streaming(path, path.name, on_batch=keep), sections, layouts


def test_a_scan_is_read_with_the_place_of_every_line(tmp_path):
    path = pdf(tmp_path, scan(TERMS), scan([]), scan([(120, 150, "Signed on 14 March 2027")]))
    summary, sections, layouts = read(path)
    assert [s["page"] for s in sections] == [1, 3]
    assert (
        "may not exceed 4.75 to 1.00\non the last day of any fiscal quarter.\n\nInterest is paid"
        in sections[0]["text"]
    )
    assert sorted(layouts) == [1, 3]
    line = next(x for x in layouts[1] if "Leverage" in x[0])
    assert (
        abs(line[1] - 120 / W) < 0.01
        and abs(line[2] - 260 / H) < 0.01
        and line[3] > 0.4
        and 0.01 < line[4] < 0.04
    )
    assert "Pages 1, 3 are scans" in summary.notice and "check figures" in summary.notice
    assert summary.meta["scanned_page_count"] == 2 and "no_text" not in summary.meta


def test_a_page_on_its_side_is_turned_and_highlights_stay_on_the_page(tmp_path):
    _, sections, layouts = read(pdf(tmp_path, scan(TERMS, turn=90)))
    assert "SOFR plus 325 basis points" in sections[0]["text"]
    line = next(x for x in layouts[1] if "SOFR" in x[0])
    assert line[4] > line[3], "the line runs up the page"
    assert abs(line[1] - 420 / H) < 0.02 and abs(line[2] + line[4] - (1 - 120 / W)) < 0.02


def test_columns_are_read_one_after_the_other_and_tables_across():
    prose = "The borrower shall deliver reports to the agent"
    left = [(0.1, 0.2 + i * 0.03, 0.47, 0.22 + i * 0.03, f"L{i} {prose}") for i in range(8)]
    right = [(0.53, 0.2 + i * 0.03, 0.9, 0.22 + i * 0.03, f"R{i} {prose}") for i in range(8)]
    title = (0.2, 0.1, 0.8, 0.12, "Title")
    ordered, _ = scanned_pages.in_reading_order([*right, title, *left])
    assert [b[4].split()[0] for b in ordered] == [
        "Title",
        *(f"L{i}" for i in range(8)),
        *(f"R{i}" for i in range(8)),
    ]
    cells = [
        (x, 0.2 + i * 0.03, x + 0.08, 0.22 + i * 0.03, f"{n}{i}")
        for i in range(8)
        for x, n in ((0.1, "a"), (0.8, "b"))
    ]
    _, text = scanned_pages.in_reading_order(cells)
    assert text.splitlines()[:2] == ["a0  b0", "a1  b1"]


def test_a_small_scan_is_left_for_the_background_reader(tmp_path):
    path = pdf(tmp_path, scan(TERMS))
    _, later = parse_upload_path(path, "scan.pdf", raw_sha256="sha256:x")
    assert later


def test_a_crash_costs_the_page_and_not_the_file(tmp_path, monkeypatch):
    path = pdf(tmp_path, scan(TERMS), scan([(120, 150, "Signed on 14 March 2027")]))
    real, seen = scanned_pages.PageReader._start, []

    def start(self):
        proc = real(self)
        seen.append(proc)
        if len(seen) == 1:
            proc.kill()
            proc.wait()
        return proc

    monkeypatch.setattr(scanned_pages.PageReader, "_start", start)
    summary, sections, _ = read(path)
    assert [s["page"] for s in sections] == [2] and "Could not read text from page 1." in summary.notice
    assert all(p.poll() is not None for p in seen), "nothing is left running"


def test_the_other_process_gets_no_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("CONCLAVE_SERVICE_TOKEN", "do-not-pass-on")
    given = {}
    monkeypatch.setattr(
        scanned_pages.subprocess, "Popen", lambda *a, **k: given.update(k) or pytest.fail("enough")
    )
    with pytest.raises(pytest.fail.Exception):
        scanned_pages.PageReader(tmp_path / "x.pdf").read(1)
    assert "CONCLAVE_SERVICE_TOKEN" not in given["env"]


def test_without_the_recognizer_a_scan_is_kept_and_says_so(tmp_path, monkeypatch):
    monkeypatch.setenv("CONCLAVE_READ_SCANS", "0")
    summary, sections, _ = read(pdf(tmp_path, scan(TERMS)))
    assert not sections and summary.meta["no_text"] and "no readable text" in summary.notice


def test_a_long_scan_stops_at_its_time_and_says_what_is_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(scanned_pages, "FILE_SECONDS", 0.001)
    summary, sections, _ = read(pdf(tmp_path, scan(TERMS), scan(TERMS), scan(TERMS)))
    assert {s["page"] for s in sections} == {1}
    assert "Pages 2-3 may be scans and were not read" in summary.notice and summary.meta["truncated"]


def test_a_scan_with_a_long_stamp_typed_on_it_is_still_read(tmp_path):
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    writer = PdfWriter(clone_from=PdfReader(str(pdf(tmp_path, scan(TERMS)))))
    page = writer.pages[0]
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page["/Resources"][NameObject("/Font")] = DictionaryObject({NameObject("/F1"): font})
    stamp = "DocuSign Envelope ID: 7C1B2A9E-55D3-4F0B-9C1E-0A2B3C4D5E6F  Certified copy, page 1 of 1"
    over = DecodedStreamObject()
    over.set_data(
        b"q " + page.get_contents().get_data() + f" Q BT /F1 8 Tf 20 20 Td ({stamp}) Tj ET".encode()
    )
    page[NameObject("/Contents")] = writer._add_object(over)
    path = tmp_path / "stamped.pdf"
    writer.write(path)
    summary, sections, _ = read(path)
    assert "SOFR plus 325" in " ".join(s["text"] for s in sections), summary.notice
