from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Any

from edge_api.document_worker.frames import DocWorkerError
from edge_api.document_worker.running import _run_worker

if TYPE_CHECKING:
    from edge_api.office.workbook_check.findings import WorkbookReport
    from edge_api.uploads.models import ParsedUpload


async def validate_ooxml_header_isolated(path: Path | None, kind: str, *, data: bytes | None = None) -> None:
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    await _run_worker("validate_ooxml_header", args, input_bytes=data)


async def extract_sensitivity_labels_isolated(
    path: Path | None, kind: str, *, data: bytes | None = None
) -> list[str]:
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("extract_sensitivity_labels", args, input_bytes=data)
    return [str(x) for x in (res.get("labels") or []) if isinstance(x, str) and x.strip()]


async def validate_ooxml_header_and_labels_isolated(
    path: Path | None, kind: str, *, data: bytes | None = None
) -> list[str]:
    """Validate an OOXML header and extract Purview sensitivity labels in a single worker round-trip."""
    args: dict[str, Any] = {"kind": kind}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("validate_ooxml_header_and_labels", args, input_bytes=data)
    return [str(x) for x in (res.get("labels") or []) if isinstance(x, str) and x.strip()]


async def validate_ooxml_headers_batch_isolated(items: list[tuple[Path, str]]) -> dict[int, str]:
    """Validate many OOXML files in a single worker process; returns ``{index: error_msg}`` for invalid entries (M4)."""
    if not items:
        return {}
    res, _ = await _run_worker(
        "validate_ooxml_headers_batch",
        {"items": [[str(p), kind] for p, kind in items]},
    )
    return {int(k): str(v) for k, v in (res.get("errors") or {}).items()}


async def parse_upload_path_isolated(
    path: Path | None,
    filename: str,
    *,
    raw_sha256: str,
    max_sections: int,
    data: bytes | None = None,
) -> tuple[ParsedUpload, bool]:
    from edge_api.uploads import csv_text
    from edge_api.uploads.models import ParsedUpload

    args: dict[str, Any] = {
        "filename": filename,
        "raw_sha256": raw_sha256,
        "max_sections": int(max_sections),
        "max_csv_rows": int(csv_text.MAX_CSV_ROWS),
    }
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker("parse_upload_path", args, input_bytes=data)
    p = res["parsed"]
    parsed = ParsedUpload(
        name=str(p["name"]),
        kind=str(p["kind"]),
        page_count=p["page_count"],
        meta=dict(p["meta"]),
        chunks=list(p["chunks"]),
        notice=str(p.get("notice") or ""),
    )
    return parsed, bool(res["overflowed"])


async def analyze_workbook_isolated(data: bytes) -> WorkbookReport:
    from edge_api.office.workbook_check.findings import WorkbookReport

    res, _ = await _run_worker("analyze_workbook", {}, input_bytes=data)
    return WorkbookReport(
        findings=list(res["findings"]),
        formulas=int(res["formulas"]),
        sheets=int(res["sheets"]),
        truncated=bool(res["truncated"]),
    )


async def index_slide_pack_isolated(
    path: Path | None, filename: str, *, data: bytes | None = None
) -> dict[str, Any]:
    """Validate and index a corporate `.pptx`/`.potx` slide pack inside the isolated worker subprocess."""
    args: dict[str, Any] = {"filename": filename}
    if path is not None and data is None:
        args["path"] = str(path)
    res, _ = await _run_worker(
        "index_slide_pack",
        args,
        input_bytes=data,
        timeout=30.0,
    )
    return dict(res["catalog"])


async def validate_slide_pack_logo_isolated(path: Path | None, *, data: bytes | None = None) -> None:
    """Validate an uploaded slide pack logo via Pillow inside the isolated worker subprocess (H4)."""
    args: dict[str, Any] = {}
    if path is not None and data is None:
        args["path"] = str(path)
    await _run_worker(
        "validate_slide_pack_logo",
        args,
        input_bytes=data,
        timeout=15.0,
    )


async def review_list_blocks_isolated(
    mode: str, data: bytes, near: list[tuple[str, str]] | None = None
) -> tuple[list[dict[str, Any]], bool]:
    res, _ = await _run_worker(
        "review_list_blocks",
        {"mode": mode, "near": [list(pair) for pair in (near or [])]},
        input_bytes=data,
    )
    return list(res["blocks"]), bool(res["partial"])


async def docx_read_changes_isolated(data: bytes) -> tuple[list[dict[str, Any]], int]:
    res, _ = await _run_worker("docx_read_changes", {}, input_bytes=data)
    return list(res["changes"]), int(res["unsupported"])


async def docx_settle_changes_isolated(
    data: bytes, *, decisions: dict[str, str], all_choice: str | None, remove_comments: bool
) -> tuple[bytes, dict[str, int]]:
    res, out_bytes = await _run_worker(
        "docx_settle_changes",
        {"decisions": decisions, "all_choice": all_choice, "remove_comments": bool(remove_comments)},
        input_bytes=data,
        expect_output_bytes=True,
    )
    if out_bytes is None:
        raise DocWorkerError("Document worker produced no output file.")
    return out_bytes, dict(res["counts"])


async def review_apply_edits_isolated(
    mode: str,
    data: bytes,
    edits: list[dict[str, Any]],
    comments: list[dict[str, Any]],
    *,
    asked_by: str = "Someone",
    background: bool = True,
) -> tuple[bytes, list[dict[str, Any]]]:
    res, out_bytes = await _run_worker(
        "review_apply_edits",
        {"mode": mode, "edits": edits, "comments": comments, "asked_by": asked_by},
        input_bytes=data,
        expect_output_bytes=True,
        background=background,
    )
    if out_bytes is None:
        raise DocWorkerError("Document worker produced no output file.")
    return out_bytes, list(res["outcomes"])
