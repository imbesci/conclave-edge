"""Shared API helpers and minimal Office/PDF fixture builders for conclave-edge tests."""

from __future__ import annotations

import io
from collections.abc import Sequence
from typing import Any


def as_user(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def create_room(
    client,
    who: str,
    name: str,
    members: list[str] | None = None,
    *,
    kind: str = "private",
    **extra: Any,
) -> str:
    payload: dict[str, Any] = {"kind": kind, "name": name, "members": members or [who], **extra}
    r = client.post("/api/spaces", headers=as_user(who), json=payload)
    assert r.status_code == 201, r.text
    return r.json()["space_id"]


def minimal_pdf(pages: Sequence[str] | str = ("Hello PDF",)) -> bytes:
    """Build a valid multi-page PDF with real text streams (no external dependencies)."""
    texts = [pages] if isinstance(pages, str) else list(pages)
    objs: list[bytes] = []

    def add(body: bytes) -> int:
        objs.append(body)
        return len(objs)

    catalog_id = add(b"")  # placeholder
    pages_id = add(b"")  # placeholder
    font_id = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    page_ids: list[int] = []
    for text in texts:
        esc = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        lines = esc.splitlines() or [""]
        cmds = ["BT", "/F1 12 Tf", "72 720 Td", "16 TL"]
        for i, line in enumerate(lines):
            cmds.append(f"({line}) Tj" if i == 0 else f"T* ({line}) Tj")
        cmds.append("ET")
        stream = "\n".join(cmds).encode("latin-1", errors="replace")
        content_id = add(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
        page_id = add(
            f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {content_id} 0 R >>".encode()
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objs[pages_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
    objs[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode()

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objs, 1):
        offsets.append(len(out))
        out.extend(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode())
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    )
    return bytes(out)


def minimal_xlsx(sheets: dict[str, list[list[Any]]] | None = None) -> bytes:
    import openpyxl

    wb = openpyxl.Workbook()
    data = sheets or {"Sheet1": [["Metric", "Value"], ["Revenue", 100]]}
    first = True
    for title, rows in data.items():
        ws = wb.active if first else wb.create_sheet(title=title)
        ws.title = title
        first = False
        for row in rows:
            ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def minimal_docx(paragraphs: Sequence[str] = ("Hello DOCX",)) -> bytes:
    from docx import Document

    doc = Document()
    for p in paragraphs:
        doc.add_paragraph(p)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def minimal_pptx(slides: Sequence[str] = ("Hello PPTX",)) -> bytes:
    from pptx import Presentation

    prs = Presentation()
    layout = prs.slide_layouts[1]
    for text in slides:
        slide = prs.slides.add_slide(layout)
        slide.shapes.title.text = text
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()
