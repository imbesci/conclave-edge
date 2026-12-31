from __future__ import annotations

import io

import pytest
from edge_api.uploads.extracting import parse_upload
from pypdf import PdfWriter

from tests.files.reading.helpers import _all_text
from tests.helpers import minimal_pdf


def _encrypted_pdf(text: str, *, user_password: str, owner_password: str, algorithm: str) -> bytes:
    writer = PdfWriter(clone_from=io.BytesIO(minimal_pdf([text])))
    writer.encrypt(user_password=user_password, owner_password=owner_password, algorithm=algorithm)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_pdf_with_bad_pages(pages: list[str | None]) -> bytes:
    """Build a valid multi-page PDF where ``None`` pages raise PdfStreamError during text extraction."""
    objs: list[bytes] = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"",
        b"3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    kids, oid = [], 4
    for content in pages:
        p_id, c_id = oid, oid + 1
        oid += 2
        kids.append(f"{p_id} 0 R")
        objs.append(
            f"{p_id} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {c_id} 0 R >> endobj\n".encode()
        )
        if content is None:
            bad = b"ZZZZZZ>"
            objs.append(
                f"{c_id} 0 obj << /Filter /ASCIIHexDecode /Length {len(bad)} >> stream\n".encode()
                + bad
                + b"\nendstream endobj\n"
            )
        else:
            esc = content.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            stream = f"BT /F1 11 Tf 72 720 Td ({esc}) Tj ET".encode("latin-1") if esc else b""
            objs.append(
                f"{c_id} 0 obj << /Length {len(stream)} >> stream\n".encode()
                + stream
                + b"\nendstream endobj\n"
            )
    objs[1] = f"2 0 obj << /Type /Pages /Kids [{' '.join(kids)}] /Count {len(pages)} >> endobj\n".encode()
    buf, offs = bytearray(b"%PDF-1.4\n"), [0]
    for o in objs:
        offs.append(len(buf))
        buf.extend(o)
    xref = len(buf)
    buf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offs[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode())
    buf.extend(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(buf)


def test_pdf_unreadable_page_does_not_fail_whole_file():
    parsed = parse_upload(
        "agreement.pdf",
        _make_pdf_with_bad_pages(["Credit Agreement Page One", None, "Covenant Schedule Page Three"]),
    )
    text = _all_text(parsed)
    assert parsed.page_count == 3
    assert "Credit Agreement Page One" in text and "Covenant Schedule Page Three" in text
    assert "page 2" in parsed.notice.lower()
    assert parsed.meta["extracted_pages"] == 2 and parsed.meta["unreadable_pages"] == [2]


def test_pdf_multiple_unreadable_pages_listed_compactly():
    parsed = parse_upload(
        "mixed.pdf", _make_pdf_with_bad_pages(["P1", None, None, None, "P5", "P6", None, "P8"])
    )
    assert parsed.page_count == 8
    assert parsed.meta["extracted_pages"] == 4 and parsed.meta["unreadable_pages"] == [2, 3, 4, 7]
    assert "2-4" in parsed.notice and "7" in parsed.notice


def test_pdf_all_pages_unreadable_keeps_file_and_reports_pages():
    parsed = parse_upload("broken_pages.pdf", _make_pdf_with_bad_pages([None, None]))
    assert parsed.page_count == 2 and parsed.meta["extracted_pages"] == 0 and parsed.meta["no_text"] is True
    assert "1-2" in parsed.notice and "scan" not in parsed.notice.lower()


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-128", "AES-256"])
def test_pdf_with_permissions_lock_only_opens_and_extracts(algorithm: str):
    raw = _encrypted_pdf(
        "Confidential Term Sheet Facility B",
        user_password="",
        owner_password="dataroom-owner-lock",
        algorithm=algorithm,
    )
    parsed = parse_upload("restricted.pdf", raw)
    assert parsed.page_count == 1 and "Confidential Term Sheet Facility B" in _all_text(parsed)


@pytest.mark.parametrize("algorithm", ["RC4-128", "AES-256"])
def test_pdf_requiring_user_password_is_still_refused(algorithm: str):
    raw = _encrypted_pdf(
        "Secret content", user_password="open-sesame", owner_password="owner", algorithm=algorithm
    )
    with pytest.raises(ValueError, match="password"):
        parse_upload("locked.pdf", raw)
