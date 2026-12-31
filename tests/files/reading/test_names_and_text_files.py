from __future__ import annotations

import io
import time
import zipfile

import pytest
from edge_api.uploads import extracting
from edge_api.uploads import names as uploads_names
from edge_api.uploads.extracting import parse_upload

from tests.files.reading.helpers import _all_text
from tests.helpers import minimal_docx


@pytest.mark.parametrize(
    ("given", "kept"),
    [
        ("Prüfbericht Müller.pdf", "Prüfbericht Müller.pdf"),
        ("契約書 (最終版) & notes.docx", "契約書 (最終版) & notes.docx"),
        ("../../etc/passwd", "passwd"),
        (".env", "env"),
        ("", "upload"),
        ("a" * 400 + ".xlsx", "a" * 155 + ".xlsx"),
    ],
)
def test_file_names_keep_their_letters_and_travel_in_headers(given, kept):
    name = uploads_names.sanitize_filename(given)
    assert name == kept
    header = uploads_names.content_disposition("attachment", name)
    header.encode("latin-1")
    assert ("filename*=UTF-8''" in header) == (not name.isascii())


def test_a_grid_title_with_a_slash_keeps_all_its_words():
    assert uploads_names.sanitize_filename("Q1/Q2 covenants.xlsx".replace("/", "-")) == "Q1-Q2 covenants.xlsx"


def test_two_additions_after_one_paragraph_keep_their_order():
    import pptx
    from edge_api.office import pptx_review as pr
    from edge_api.office.docx_review import applying as docx_review_applying
    from edge_api.office.docx_review import reading
    from pptx.util import Inches

    doc_bytes = minimal_docx(["Intro.", "Close."])
    ref = next(b["ref"] for b in reading.list_blocks(doc_bytes) if b["text"] == "Intro.")
    edits = [
        {"comment_id": f"c{i}", "ref": ref, "old": "Intro.", "new": text, "action": "insert_after"}
        for i, text in enumerate(["First.\nFirst, part two.", "Second.", "Third."])
    ]
    new, out = docx_review_applying.apply_edits(doc_bytes, edits, [], asked_by="Ana")
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in reading.list_blocks(new)] == [
        "Intro.",
        "First.",
        "First, part two.",
        "Second.",
        "Third.",
        "Close.",
    ]

    deck = pptx.Presentation()
    box = deck.slides.add_slide(deck.slide_layouts[6]).shapes.add_textbox(
        Inches(1), Inches(1), Inches(4), Inches(2)
    )
    box.text_frame.text = "Intro."
    buf = io.BytesIO()
    deck.save(buf)
    ref = next(b["ref"] for b in pr.list_blocks(buf.getvalue()) if b["text"] == "Intro.")
    new, out = pr.apply_edits(buf.getvalue(), [{**e, "ref": ref} for e in edits])
    assert [o["status"] for o in out] == ["applied"] * 3, out
    assert [b["text"] for b in pr.list_blocks(new)] == [
        "Intro.",
        "First.",
        "First, part two.",
        "Second.",
        "Third.",
    ]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "cp1252", "utf-16"])
def test_csv_with_semicolons_between_fields_keeps_its_figures_whole(encoding, tmp_path):
    data = 'Name;Amount;Rate\r\nMüller;1.250,50;4,5\r\n"Beta; Co";300;\r\n'.encode(encoding)
    path = tmp_path / "eu.csv"
    path.write_bytes(data)
    for parsed in (
        parse_upload("eu.csv", data),
        extracting.parse_upload_path(path, "eu.csv", raw_sha256="x")[0],
    ):
        assert parsed.meta["columns"] == ["Name", "Amount", "Rate"]
        assert _all_text(parsed) == "Name | Amount | Rate\nMüller | 1.250,50 | 4,5\nBeta; Co | 300 | "


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (
            "Name,Notes\nAcme,senior; secured\nBeta,none\n",
            "Name | Notes\nAcme | senior; secured\nBeta | none",
        ),
        ('Name,"Notes; other"\nAcme,"a; b"\nBeta,"c; d"\n', "Name | Notes; other\nAcme | a; b\nBeta | c; d"),
        ("US;CA,5\nFR;DE,6\n", "US;CA | 5\nFR;DE | 6"),
        ("Notes\nsenior; secured\nnone\n", "Notes\nsenior; secured\nnone"),
        ("Smith; John\n", "Smith; John"),
        ("Name\tNotes\nAcme\ta; b\n", "Name\tNotes\nAcme\ta; b"),
        ("a;b\tc\nd;e\tf\n", "a;b\tc\nd;e\tf"),
    ],
)
def test_csv_is_read_at_its_commas_unless_semicolons_clearly_separate_it(text, expected):
    assert _all_text(parse_upload("plain.csv", text.encode())) == expected


def test_csv_separator_is_found_when_the_first_rows_are_longer_than_the_sample():
    row = "Acme;1,5;" + "x" * 9_000
    parsed = parse_upload("wide.csv", ("Name;Rate;Notes\n" + f"{row}\n" * 30).encode())
    assert parsed.meta["columns"] == ["Name", "Rate", "Notes"]
    assert parsed.meta["rows"] == 31


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "cp1252", "utf-16"])
def test_text_files_from_windows_keep_their_signs(encoding, tmp_path):
    data = "Facility,Größe\r\nTLB,£250m\r\nRCF,€40m\r\n".encode(encoding)
    parsed = parse_upload("debt.csv", data)
    assert parsed.meta["columns"] == ["Facility", "Größe"]
    assert "TLB | £250m\nRCF | €40m" in parsed.chunks[0]["text"]
    path = tmp_path / "debt.csv"
    path.write_bytes(data)
    streamed, _ = extracting.parse_upload_path(path, "debt.csv", raw_sha256="x")
    assert streamed.chunks == parsed.chunks
    note = parse_upload("note.txt", "Zinssatz für Müller: 4,5 % – fällig".encode(encoding))
    assert "Zinssatz für Müller: 4,5 % – fällig" in note.chunks[0]["text"]
    if encoding != "cp1252":
        assert '"é": 1' in parse_upload("x.json", '{"é": 1}'.encode(encoding)).chunks[0]["text"]


def test_one_damaged_byte_does_not_change_the_whole_file():
    data = "Müller £5 €6 ü ö ä".encode() + b" \xff end"
    assert "Müller £5 €6" in parse_upload("a.txt", data).chunks[0]["text"]
    with pytest.raises(ValueError, match="null bytes"):
        parse_upload("a.csv", b"a,b\x00c")


def test_footnotes_and_endnotes_are_read_in_order():
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

    def note(kind: str, i: int, text: str, extra: str = "") -> str:
        return f'<w:{kind} w:id="{i}"{extra}><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:{kind}>'

    foot = (
        f"<w:footnotes {w}>"
        f"{note('footnote', -1, 'line', ' w:type="separator"')}"
        f"{note('footnote', 2, 'Before synergies of $12m.')}"
        f"{note('footnote', 5, 'Net of cash.')}</w:footnotes>"
    )
    end = f"<w:endnotes {w}>{note('endnote', 3, 'Source: lender call.')}</w:endnotes>"
    out = io.BytesIO()
    with (
        zipfile.ZipFile(io.BytesIO(minimal_docx(["Leverage was 4.5x"]))) as src,
        zipfile.ZipFile(out, "w") as dst,
    ):
        for n in src.namelist():
            raw = src.read(n)
            if n == "word/document.xml":
                refs = b'<w:r><w:footnoteReference w:id="5"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="3"/></w:r></w:p>'
                raw = raw.replace(b"</w:p>", refs, 1)
            dst.writestr(n, raw)
        dst.writestr("word/footnotes.xml", foot)
        dst.writestr("word/endnotes.xml", end)
    by_heading = {c["heading"]: c["text"] for c in parse_upload("memo.docx", out.getvalue()).chunks}
    assert by_heading["Footnotes"] == "Footnote 1: Net of cash.\n\nFootnote 2: Before synergies of $12m."
    assert by_heading["Endnotes"] == "Endnote 1: Source: lender call."


def test_a_large_file_being_read_does_not_hold_up_a_small_one():
    held = [extracting._BACKGROUND_SEM.acquire(timeout=1) for _ in range(2)]
    try:
        start = time.perf_counter()
        assert parse_upload("a.txt", b"hello").chunks
        assert time.perf_counter() - start < 1
    finally:
        for _ in held:
            extracting._BACKGROUND_SEM.release()


def test_files_with_one_name_get_their_folder():
    assert uploads_names.distinct_names(
        ["A/Credit Agreement.pdf", "B/credit agreement.pdf", "B/Fees.pdf"]
    ) == [
        "Credit Agreement (A).pdf",
        "credit agreement (B).pdf",
        "Fees.pdf",
    ]
    assert uploads_names.distinct_names(["2024/Q1/Model.xlsx", "2025/Q1/Model.xlsx", "Model.xlsx"]) == [
        "Model (2024 - Q1).xlsx",
        "Model (2025 - Q1).xlsx",
        "Model.xlsx",
    ]


def test_grid_figures_show_every_digit_that_was_read():
    from edge_api.office.grid_excel.values import _number_format as fmt

    assert fmt("%", [5.125, 4.5]) == '0.000"%"'
    assert fmt("$m", [12.25]) == '"$"#,##0.00"m"' and fmt("$m", [12]) == '"$"#,##0.0"m"'
    assert fmt("", [12, None]) == "#,##0" and fmt("", [12.5]) == "#,##0.0"
    assert fmt("bps", [250]) == '#,##0" bps"' and fmt("x", [4.5]) == '0.00"x"'
    assert fmt("years", [0.1 + 0.2]) == '#,##0.0" years"'
