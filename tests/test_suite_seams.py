"""Integration tests for edge-api cross-track seams: shared Excel safety and store-first generated files."""

from __future__ import annotations

import asyncio
import io
from types import SimpleNamespace
from unittest.mock import AsyncMock

from openpyxl import load_workbook


def test_shared_excel_safety_protects_grids_and_scenarios():
    """Both review grid and scenario workbook exports use `excel_common` to block formula injection and XML controls."""
    from edge_api import excel_common, grid_excel, scenario_workbook
    evil_formula = "  =HYPERLINK(\"http://evil.invalid\",\"click\")\x07"
    assert excel_common.needs_formula_escape(evil_formula)
    assert excel_common.safe_excel_text(evil_formula).startswith("'")
    assert "\x07" not in excel_common.safe_excel_text(evil_formula)

    # Grid export neutralizes formula triggers and control characters.
    grid_bytes = grid_excel.build_grid_workbook(
        {
            "title": "=SUM(A1:A2)\x00",
            "space_name": "Credit",
            "columns": [{"column_id": "c1", "title": "Summary", "question": "+cmd", "answer_type": "text", "unit": ""}],
            "rows": [
                {
                    "name": "doc.pdf",
                    "cells": {"c1": {"stated": True, "text": evil_formula, "value": evil_formula, "sources": []}},
                }
            ],
        }
    )
    wb_g = load_workbook(io.BytesIO(grid_bytes), data_only=False)
    cell_g = wb_g["Answers"]["B2"]
    assert cell_g.data_type == "s"
    assert str(cell_g.value).startswith("'")
    assert "\x07" not in str(cell_g.value)

    # Scenario export uses quotePrefix + strips XML control chars, even with leading spaces before '='.
    plan = {
        "title": "Test\x07Model",
        "sheets": [
            {
                "name": "Model",
                "widths": [24],
                "freeze": None,
                "cells": [(1, 1, "s", evil_formula, None, "label", None)],
                "lists": [],
            }
        ],
    }
    scen_bytes = scenario_workbook.render(plan)
    wb_s = load_workbook(io.BytesIO(scen_bytes), data_only=False)
    cell_s = wb_s["Model"]["A1"]
    assert cell_s.data_type == "s"
    assert cell_s.quotePrefix is True
    assert "\x07" not in str(cell_s.value)


def test_save_generated_defers_large_files_to_background_reader(stack, monkeypatch, tmp_path):
    """Large generated Excel exports register with `text_pending=True` and wake the background file reader."""
    from edge_api import generated
    stored: dict[str, bytes] = {}
    posted: list[dict] = []
    woke: list[bool] = []

    async def fake_write(space_id: str, epoch: int, name: str, data: bytes) -> str:
        p = tmp_path / name
        p.write_bytes(data)
        uri = f"file://{p}"
        stored[uri] = data
        return uri

    async def fake_delete(uri: str) -> None:
        stored.pop(uri, None)

    async def fake_core(method: str, path: str, **kwargs):
        posted.append({"method": method, "path": path, "json": kwargs.get("json")})
        return {"artifact_id": "art_gen1"}

    monkeypatch.setenv("CONCLAVE_REVIEW_WORKER", "0")
    monkeypatch.setattr(generated, "INLINE_PARSE_BYTES", 10)
    monkeypatch.setattr(generated, "write_artifact", fake_write)
    monkeypatch.setattr(generated, "delete_artifact", fake_delete)
    monkeypatch.setattr(generated, "wake_reader", lambda: woke.append(True))
    monkeypatch.setattr(generated, "svc", SimpleNamespace(core=AsyncMock(side_effect=fake_core)))

    res = asyncio.run(
        generated.save_generated(
            space_id="sp_1",
            epoch=1,
            filename="big_export.xlsx",
            data=b"PK\x03\x04" + b"0" * 64,
            path="/v1/grids/grd_1/export/save",
            body={"actor": "ana"},
        )
    )
    assert res == {"artifact_id": "art_gen1"}
    assert woke == [True]
    assert len(posted) == 1
    file_obj = posted[0]["json"]["file"]
    assert file_obj["text_pending"] is True
    assert file_obj["chunks"] == []
    assert file_obj["size_bytes"] == 68
