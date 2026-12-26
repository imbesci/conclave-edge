"""Security & functional isolation tests for the env-stripped, resource-capped edge document parser worker."""

from __future__ import annotations

import asyncio
import io
import json
import os
import subprocess
import sys

import openpyxl
import pytest


def _sample_xlsx(rows: int = 3) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Model"
    ws["A1"] = "Revenue"
    ws["B1"] = 100
    ws["A2"] = "Cost"
    ws["B2"] = 60
    ws["A3"] = "EBITDA"
    ws["B3"] = "=B1-B2"
    for r in range(4, rows + 1):
        ws[f"A{r}"] = f"Row {r}"
        ws[f"B{r}"] = r
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_clean_worker_env_strips_credentials_and_passes_real_ocr_settings(monkeypatch):
    """H2 & H3: strip all credentials while passing real OCR settings (CONCLAVE_READ_SCANS, CONCLAVE_SCAN_MINUTES)."""
    from edge_api import doc_worker

    monkeypatch.setenv("CONCLAVE_SERVICE_TOKEN", "super-secret-svc-token")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "aws-secret-123")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "aws-sess-456")
    monkeypatch.setenv("DATABASE_URL", "postgres://user:pass@db/prod")
    monkeypatch.setenv("CONCLAVE_ENTRA_CLIENT_SECRET", "entra-secret")
    monkeypatch.setenv("CONCLAVE_READ_SCANS", "0")
    monkeypatch.setenv("CONCLAVE_SCAN_MINUTES", "5")

    env = doc_worker.clean_worker_env()
    for secret_key in (
        "CONCLAVE_SERVICE_TOKEN",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_SESSION_TOKEN",
        "DATABASE_URL",
        "CONCLAVE_ENTRA_CLIENT_SECRET",
    ):
        assert secret_key not in env
    assert env.get("CONCLAVE_READ_SCANS") == "0"
    assert env.get("CONCLAVE_SCAN_MINUTES") == "5"

    proc = subprocess.run(
        [sys.executable, "-c", "import json, os; print(json.dumps(dict(os.environ)))"],
        env=env,
        capture_output=True,
        text=True,
        check=True,
        timeout=10,
    )
    child_env = json.loads(proc.stdout)
    assert "CONCLAVE_SERVICE_TOKEN" not in child_env
    assert "AWS_SECRET_ACCESS_KEY" not in child_env
    assert "DATABASE_URL" not in child_env
    assert child_env.get("CONCLAVE_READ_SCANS") == "0"
    assert child_env.get("CONCLAVE_SCAN_MINUTES") == "5"


def test_isolated_worker_round_trips_workbook_large_xlsx_and_batch_headers(tmp_path):
    """H1 & M4: round-trip parsing, >5000-cell Excel list_blocks with near=None, and single-worker batch OOXML checks."""
    from edge_api import doc_worker
    from edge_api.office_xml import CannotEdit

    xlsx_bytes = _sample_xlsx()
    p = tmp_path / "model.xlsx"
    p.write_bytes(xlsx_bytes)
    bad_p = tmp_path / "bad.xlsx"
    bad_p.write_bytes(b"not-a-zip")

    # H1: workbook with >5,000 filled cells (3,000 rows x 2 cols = 6,000 cells > MAX_BLOCKS=5000)
    big_xlsx = _sample_xlsx(rows=3000)

    async def _run():
        await doc_worker.validate_ooxml_header_isolated(p, "xlsx")

        # M4: batch validation validates valid + invalid in one worker process
        batch_errs = await doc_worker.validate_ooxml_headers_batch_isolated([(p, "xlsx"), (bad_p, "xlsx")])
        assert 0 not in batch_errs
        assert 1 in batch_errs

        parsed, overflowed = await doc_worker.parse_upload_path_isolated(
            p, "model.xlsx", raw_sha256="sha256:abc", max_sections=50
        )
        assert not overflowed
        assert parsed.kind == "xlsx"
        assert parsed.meta["raw_sha256"] == "sha256:abc"

        report = await doc_worker.analyze_workbook_isolated(xlsx_bytes)
        assert report.sheets == 1
        assert report.formulas == 1

        blocks, partial = await doc_worker.review_list_blocks_isolated("xlsx", xlsx_bytes)
        assert not partial
        assert any("Revenue" in b["text"] for b in blocks)

        # H1: >5000 cells with near=None and near=[] must NOT crash with TypeError!
        big_blocks, big_partial = await doc_worker.review_list_blocks_isolated("xlsx", big_xlsx, None)
        assert big_partial is True and len(big_blocks) > 0
        big_blocks2, big_partial2 = await doc_worker.review_list_blocks_isolated("xlsx", big_xlsx, [])
        assert big_partial2 is True and len(big_blocks2) == len(big_blocks)

        batches: list[int] = []

        async def _on_batch(_from_ord, sections, _pages_read, _layouts):
            batches.append(len(sections))

        summary = await doc_worker.extract_file_streaming_isolated(p, "model.xlsx", on_batch=_on_batch)
        assert summary.kind == "xlsx"
        assert sum(batches) == summary.sections

        # Genuine corrupt bytes preserve CannotEdit / ValueError.
        with pytest.raises(CannotEdit):
            await doc_worker.review_list_blocks_isolated("docx", b"not-a-zip")
        with pytest.raises(ValueError):
            await doc_worker.analyze_workbook_isolated(b"not-a-zip")

        # Missing file raises OSError (not ValueError) so file_reader never treats transient storage I/O as corrupt!
        with pytest.raises(OSError):
            await doc_worker.extract_file_streaming_isolated(tmp_path / "missing.csv", "missing.csv")

    asyncio.run(_run())


def test_file_reader_never_discards_bytes_on_worker_crash_timeout_or_core_timeout(client, tmp_path, monkeypatch):
    """C1: transient core TimeoutError, worker DocWorkerError (timeout/SIGKILL), and OSError must set retry=True, discard=False."""
    from edge_api import doc_worker, file_reader

    sample = tmp_path / "valid.csv"
    sample.write_text("col1,col2\na,1\nb,2\n", encoding="utf-8")

    async def _run_case(mode: str):
        calls: list[tuple[str, dict]] = []
        deleted: list[str] = []

        class _FakeSvc:
            async def core(self, _method: str, path: str, json=None, **_kw):
                if path == "/v1/file-text/claim":
                    return {
                        "file": {
                            "artifact_id": "art_c1",
                            "claim": "clm_1",
                            "uri": f"file://{sample}",
                            "name": "valid.csv",
                            "kind": "csv",
                            "uploaded_by": "ana",
                            "space_id": "sp_1",
                        }
                    }
                if path.endswith("/sections") and mode == "core_timeout":
                    raise TimeoutError("core temporarily slow")
                calls.append((path, dict(json or {})))
                return {"ok": True, "delete_bytes": True}

        from contextlib import asynccontextmanager

        @asynccontextmanager
        async def _fake_path(_uri: str):
            yield sample

        async def _fake_delete(uri: str):
            deleted.append(uri)

        monkeypatch.setattr(file_reader, "svc", _FakeSvc())
        monkeypatch.setattr(file_reader, "artifact_file_path", _fake_path)
        monkeypatch.setattr(file_reader, "delete_artifact", _fake_delete)

        if mode == "worker_sigkill":
            async def _sigkill(*_a, **_kw):
                raise doc_worker.DocWorkerError("worker killed by OOM")

            monkeypatch.setattr(file_reader, "extract_file_streaming_isolated", _sigkill)
        elif mode == "os_error":
            async def _io_err(*_a, **_kw):
                raise FileNotFoundError("/mnt/storage/missing")

            monkeypatch.setattr(file_reader, "extract_file_streaming_isolated", _io_err)
        elif mode == "worker_timeout":
            monkeypatch.setattr(doc_worker, "_default_stream_timeout", lambda: 0.0001)
            monkeypatch.setattr(file_reader, "extract_file_streaming_isolated", doc_worker.extract_file_streaming_isolated)
        else:
            monkeypatch.setattr(file_reader, "extract_file_streaming_isolated", doc_worker.extract_file_streaming_isolated)

        assert await file_reader.process_one_file() is True
        fail_calls = [payload for path, payload in calls if path.endswith("/fail")]
        assert len(fail_calls) == 1, f"{mode}: expected 1 /fail call, got {calls}"
        assert fail_calls[0]["retry"] is True and fail_calls[0]["discard"] is False, f"{mode}: {fail_calls[0]}"
        assert deleted == [], f"{mode}: uploaded bytes were deleted!"

    for case in ("core_timeout", "worker_sigkill", "os_error", "worker_timeout"):
        asyncio.run(_run_case(case))


def test_read_regular_file_bounded_refuses_symlinks(tmp_path):
    """H3: O_NOFOLLOW prevents a compromised worker from redirecting out.bin via symlink to another file."""
    from edge_api import doc_worker

    secret = tmp_path / "secret.txt"
    secret.write_text("TOP_SECRET", encoding="utf-8")
    link = tmp_path / "out.bin"
    os.symlink(secret, link)
    with pytest.raises(OSError):
        doc_worker._read_regular_file_bounded(str(link), 1024)


def test_review_worker_retries_on_doc_worker_error_and_hides_os_error_paths(client, monkeypatch):
    """M-A & L-C: DocWorkerError re-raises so core retries; OSError reports generic UNWRITABLE without leaking paths."""
    from edge_api import doc_worker, generated
    from edge_api import review_worker as rw

    reported: list[dict] = []

    class _FakeCore:
        async def core(self, _m, _p, json=None, **_kw):
            reported.append(dict(json or {}))
            return {"status": "failed", "artifact_id": None}

    async def _read(_uri):
        return b"x"

    monkeypatch.setattr(rw, "svc", _FakeCore())
    monkeypatch.setattr(rw, "read_artifact", _read)

    # M-A: DocWorkerError propagates for core lease retry instead of calling /applied with permanent failure
    async def _busy(*_a, **_kw):
        raise doc_worker.DocWorkerError("busy")

    monkeypatch.setattr(rw, "review_apply_edits_isolated", _busy)
    with pytest.raises(doc_worker.DocWorkerError):
        asyncio.run(rw.process_review_job({"review_id": "rvw_1", "attempt": 1, "render_mode": "docx", "uri": "x"}))
    assert reported == []

    # L-C: OSError hides temp path from user-facing error
    async def _os_err(*_a, **_kw):
        raise OSError("/tmp/conclave-docw-secret/out.bin permission denied")

    monkeypatch.setattr(rw, "review_apply_edits_isolated", _os_err)
    asyncio.run(rw.process_review_job({"review_id": "rvw_2", "attempt": 1, "render_mode": "docx", "uri": "x"}))
    assert len(reported) == 1
    assert "/tmp/conclave-docw" not in reported[0]["error"]
    assert "couldn't be written" in reported[0]["error"]

    # M-B: export_workbook_response still returns the finished workbook download on DocWorkerError
    async def _save_boom(**_kw):
        raise doc_worker.DocWorkerError("worker overloaded")

    monkeypatch.setattr(generated, "save_generated", _save_boom)
    resp = asyncio.run(
        generated.export_workbook_response(
            filename="model.xlsx",
            data=b"PK\x03\x04test",
            space_id="sp_1",
            epoch=1,
            save=True,
            can_save=True,
            save_reason="",
            save_path="/v1/x",
            save_body={},
        )
    )
    assert resp.status_code == 200
    assert resp.body == b"PK\x03\x04test"
    assert resp.headers["X-Conclave-Saved"] == "false"
    assert resp.headers.get("X-Conclave-Save-Reason")
