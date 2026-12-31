from __future__ import annotations

import contextlib
import json
import os
import struct
import sys
import traceback
from pathlib import Path
from typing import Any

from edge_api.document_worker.environment import _DEFAULT_TIMEOUT, _MAX_STDOUT_BYTES
from edge_api.document_worker.process_control import _harden_child, disable_process_dumpable


def _classify_exc(exc: BaseException) -> tuple[str, str]:
    ox = sys.modules.get("edge_api.office.office_xml")
    if ox is not None and isinstance(exc, ox.CannotEdit):
        return "CannotEdit", str(exc)
    if isinstance(exc, ValueError):
        return "ValueError", str(exc)
    if isinstance(exc, OSError):
        return "OSError", str(exc)
    traceback.print_exc(file=sys.stderr)
    return "InternalError", type(exc).__name__


def _input_path(args: dict[str, Any]) -> Path:
    return Path(args["in_path"]) if args.get("in_path") else Path(args["path"])


def _dispatch_document_op(op: str, args: dict[str, Any]) -> dict[str, Any]:
    if op == "analyze_workbook":
        from edge_api.office.workbook_check.analyzing import analyze_workbook

        rep = analyze_workbook(Path(args["in_path"]).read_bytes())
        return {
            "findings": rep.findings,
            "formulas": rep.formulas,
            "sheets": rep.sheets,
            "truncated": rep.truncated,
        }

    if op == "review_list_blocks":
        data = Path(args["in_path"]).read_bytes()
        mode = str(args["mode"])
        if mode == "docx":
            from edge_api.office.docx_review import applying, reading, settling
            from edge_api.office.docx_review import changes as docx_review_changes

            return {"blocks": reading.list_blocks(data), "partial": False}
        if mode == "xlsx":
            from edge_api.office.xlsx_review import applying as xlsx_review_applying
            from edge_api.office.xlsx_review import listing

            near = [(str(a), str(b)) for a, b in (args.get("near") or [])]
            blocks, partial = listing.list_blocks(data, near)
            return {"blocks": blocks, "partial": partial}
        if mode == "pptx":
            from edge_api.office import pptx_review

            return {"blocks": pptx_review.list_blocks(data), "partial": False}
        return {"blocks": [], "partial": False}

    if op == "docx_read_changes":
        from edge_api.office.docx_review import applying, reading, settling
        from edge_api.office.docx_review import changes as docx_review_changes

        changes, unsupported = docx_review_changes.read_changes(Path(args["in_path"]).read_bytes())
        return {"changes": changes, "unsupported": unsupported}

    if op == "docx_settle_changes":
        from edge_api.office.docx_review import applying, reading, settling
        from edge_api.office.docx_review import changes as docx_review_changes

        all_choice = args.get("all_choice")
        decisions: dict[str, str] = dict(args.get("decisions") or {})

        def decide(cid: str) -> bool | None:
            if all_choice is not None:
                return all_choice == "accept"
            choice = decisions.get(cid)
            return None if choice is None else choice == "accept"

        new_bytes, counts = settling.settle_changes(
            Path(args["in_path"]).read_bytes(),
            accept=decide,
            remove_comments=bool(args.get("remove_comments")),
        )
        Path(args["out_path"]).write_bytes(new_bytes)
        return {"counts": counts}

    if op == "index_slide_pack":
        from edge_api.office.pptx_catalog import indexing, safe_files

        cat = indexing.index_slide_pack_path(_input_path(args), str(args.get("filename") or "pack.potx"))
        return {"catalog": cat}

    if op == "validate_slide_pack_logo":
        from edge_api.office.pptx_catalog import indexing, safe_files

        safe_files.validate_logo_path(_input_path(args))
        return {"ok": True}

    if op == "review_apply_edits":
        data = Path(args["in_path"]).read_bytes()
        mode = str(args["mode"])
        edits = list(args.get("edits") or [])
        comments = list(args.get("comments") or [])
        if mode == "docx":
            from edge_api.office.docx_review import applying, reading, settling
            from edge_api.office.docx_review import changes as docx_review_changes

            new_bytes, outcomes = applying.apply_edits(
                data, edits, comments, asked_by=str(args.get("asked_by") or "Someone")
            )
        elif mode == "xlsx":
            from edge_api.office.xlsx_review import applying as xlsx_review_applying
            from edge_api.office.xlsx_review import listing

            new_bytes, outcomes = xlsx_review_applying.apply_edits(data, edits, comments)
        elif mode == "pptx":
            from edge_api.office import pptx_review

            new_bytes, outcomes = pptx_review.apply_edits(data, edits, comments)
        else:
            from edge_api.office.office_xml import CannotEdit

            raise CannotEdit(f"unsupported Office review mode: {mode}")
        Path(args["out_path"]).write_bytes(new_bytes)
        return {"outcomes": outcomes}

    raise ValueError(f"unknown document worker op: {op}")


def _dispatch_worker_op(op: str, args: dict[str, Any]) -> dict[str, Any]:
    if op == "validate_ooxml_header":
        from edge_api.uploads.archives import validate_ooxml_header

        validate_ooxml_header(_input_path(args), str(args["kind"]))
        return {"ok": True}

    if op == "extract_sensitivity_labels":
        from edge_api.uploads.sensitivity_labels import extract_sensitivity_labels

        return {"labels": extract_sensitivity_labels(_input_path(args), str(args["kind"]))}

    if op == "validate_ooxml_header_and_labels":
        from edge_api.uploads.archives import validate_ooxml_header
        from edge_api.uploads.sensitivity_labels import extract_sensitivity_labels

        p = _input_path(args)
        kind = str(args["kind"])
        validate_ooxml_header(p, kind)
        return {"labels": extract_sensitivity_labels(p, kind)}

    if op == "validate_ooxml_headers_batch":
        from edge_api.uploads.archives import validate_ooxml_header

        errors: dict[str, str] = {}
        for idx, pair in enumerate(args.get("items") or []):
            try:
                validate_ooxml_header(Path(pair[0]), str(pair[1]))
            except ValueError as exc:
                errors[str(idx)] = str(exc)
        return {"errors": errors}

    if op == "parse_upload_path":
        from edge_api.uploads import csv_text, extracting

        prev_max_csv = csv_text.MAX_CSV_ROWS
        if args.get("max_csv_rows"):
            csv_text.MAX_CSV_ROWS = int(args["max_csv_rows"])
        try:
            parsed, overflowed = extracting.parse_upload_path(
                _input_path(args),
                str(args["filename"]),
                raw_sha256=str(args["raw_sha256"]),
                max_sections=int(args["max_sections"]),
            )
        finally:
            csv_text.MAX_CSV_ROWS = prev_max_csv
        return {
            "parsed": {
                "name": parsed.name,
                "kind": parsed.kind,
                "page_count": parsed.page_count,
                "meta": parsed.meta,
                "chunks": parsed.chunks,
                "notice": parsed.notice,
            },
            "overflowed": overflowed,
        }

    return _dispatch_document_op(op, args)


def _read_exact_sync(stream, n: int) -> bytes | None:
    buf = bytearray()
    while len(buf) < n:
        chunk = stream.read(n - len(buf))
        if not chunk:
            return None if not buf else bytes(buf)
        buf.extend(chunk)
    return bytes(buf)


def _write_frame_sync(stream, payload: bytes) -> None:
    stream.write(struct.pack(">I", len(payload)))
    stream.write(payload)
    stream.flush()


def _main_pool() -> int:
    proto_fd = os.dup(1)
    os.dup2(2, 1)
    proto_out = os.fdopen(proto_fd, "wb", buffering=0)
    proto_in = sys.stdin.buffer
    disable_process_dumpable()
    try:
        _write_frame_sync(proto_out, json.dumps({"ready": True}, separators=(",", ":")).encode("utf-8"))
        hdr = _read_exact_sync(proto_in, 4)
        if not hdr or len(hdr) < 4:
            return 0
        (length,) = struct.unpack(">I", hdr)
        if length <= 0 or length > _MAX_STDOUT_BYTES:
            return 2
        raw = _read_exact_sync(proto_in, length)
        if not raw or len(raw) < length:
            return 0
        req = json.loads(raw.decode("utf-8"))
        op = str(req["op"])
        args = dict(req.get("args") or {})
        _harden_child(
            int(req.get("cpu") or (int(_DEFAULT_TIMEOUT) + 5)), clamp_as=bool(req.get("clamp_as", True))
        )
        try:
            res = _dispatch_worker_op(op, args)
            out = json.dumps({"ok": True, "result": res}, separators=(",", ":")).encode("utf-8")
        except Exception as exc:
            err_kind, msg = _classify_exc(exc)
            out = json.dumps({"ok": False, "err": err_kind, "msg": msg}, separators=(",", ":")).encode(
                "utf-8"
            )
            _write_frame_sync(proto_out, out)
            return 0
        if len(out) > _MAX_STDOUT_BYTES:
            return 3
        _write_frame_sync(proto_out, out)
        return 0
    except (BrokenPipeError, ConnectionResetError):
        return 0
    finally:
        with contextlib.suppress(OSError):
            proto_out.close()


def _main() -> int:
    if len(sys.argv) >= 2 and sys.argv[1] == "--pool":
        return _main_pool()

    raw = sys.stdin.buffer.read()
    if not raw:
        return 2
    req = json.loads(raw.decode("utf-8"))
    op = str(req["op"])
    args = dict(req.get("args") or {})
    _harden_child(int(req.get("cpu") or 60), clamp_as=bool(req.get("clamp_as", True)))

    if op == "extract_file_streaming":
        from edge_api.uploads import csv_text, extracting

        if args.get("max_csv_rows"):
            csv_text.MAX_CSV_ROWS = int(args["max_csv_rows"])

        def _emit(obj: dict[str, Any]) -> None:
            sys.stdout.write(json.dumps(obj, separators=(",", ":")) + "\n")
            sys.stdout.flush()

        def _on_batch(
            from_ord: int, sections: list[dict[str, Any]], pages_read: int, layouts: list[dict[str, Any]]
        ) -> None:
            _emit(
                {
                    "type": "batch",
                    "from_ord": from_ord,
                    "sections": sections,
                    "pages_read": pages_read,
                    "layouts": layouts,
                }
            )

        try:
            summary = extracting.extract_file_streaming(
                Path(args["path"]),
                str(args["filename"]),
                kind=args.get("kind"),
                on_batch=_on_batch,
                batch_size=int(args["batch_size"]),
                max_sections=int(args["max_sections"]),
                leave_scans=bool(args["leave_scans"]),
            )
            _emit(
                {
                    "type": "done",
                    "summary": {
                        "name": summary.name,
                        "kind": summary.kind,
                        "page_count": summary.page_count,
                        "meta": summary.meta,
                        "notice": summary.notice,
                        "sections": summary.sections,
                        "pages_read": summary.pages_read,
                    },
                }
            )
            return 0
        except Exception as exc:
            err_kind, msg = _classify_exc(exc)
            _emit({"type": "error", "err": err_kind, "msg": msg})
            return 0

    try:
        res = _dispatch_worker_op(op, args)
        sys.stdout.write(json.dumps({"ok": True, "result": res}, separators=(",", ":")))
        sys.stdout.flush()
        return 0
    except Exception as exc:
        err_kind, msg = _classify_exc(exc)
        sys.stdout.write(json.dumps({"ok": False, "err": err_kind, "msg": msg}, separators=(",", ":")))
        sys.stdout.flush()
        return 0


if __name__ == "__main__":
    raise SystemExit(_main())
