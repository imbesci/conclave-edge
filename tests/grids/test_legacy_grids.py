from __future__ import annotations

import io
import os
import tempfile

import psycopg
from openpyxl import load_workbook

from tests.grids.helpers import _upload_file
from tests.helpers import as_user, create_room


def _calc_summary(raw: bytes):
    import duke_sheets

    with tempfile.NamedTemporaryFile(suffix=".xlsx") as tmp:
        tmp.write(raw)
        tmp.flush()
        wb = duke_sheets.Workbook.open(tmp.name)
        wb.calculate()
        return wb.get_sheet("Summary")


def test_grid_excel_summary_excludes_error_cells_from_answered():
    from edge_api.office.grid_excel.workbook import build_grid_workbook

    payload = {
        "title": "Error Count Grid",
        "space_name": "Deal Room",
        "columns": [
            {"column_id": "col1", "title": "Revenue", "answer_type": "text", "unit": ""},
            {"column_id": "col2", "title": "Leverage", "answer_type": "number", "unit": "x"},
        ],
        "rows": [
            {
                "artifact_id": "art1",
                "name": "doc1.pdf",
                "page_count": 1,
                "cells": {
                    "col1": {"stated": True, "text": "$100M", "value": "$100M"},
                    "col2": {"stated": True, "text": "4.5x", "value": 4.5},
                },
            },
            {
                "artifact_id": "art2",
                "name": "doc2.pdf",
                "page_count": 1,
                "cells": {"col1": {"stated": False}, "col2": {"error": "couldn't parse"}},
            },
            {
                "artifact_id": "art3",
                "name": "doc3.pdf",
                "page_count": 1,
                "cells": {"col1": {"error": "timed out"}, "col2": {"stated": False}},
            },
        ],
    }
    summary = _calc_summary(build_grid_workbook(payload))
    for ref, want in (("C7", "1"), ("D7", "1"), ("C8", "1"), ("D8", "1"), ("C9", "2")):
        assert str(summary.get_calculated_value(ref)) == want


def test_legacy_stored_question_with_control_chars_loads_and_exports_valid_xlsx(client, stack):
    room = create_room(client, "ana", "Control Char Export Room")

    bad = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Bad Unit Grid",
            "questions": [{"title": "Size", "question": "Size?", "answer_type": "number", "unit": "$m\x07"}],
        },
        headers=as_user("ana"),
    )
    assert bad.status_code == 422 and "control characters" in str(bad.json()).lower()

    up = _upload_file(client, room, "legacy.txt", b"Facility size is $125m.", mime="text/plain")
    up.raise_for_status()
    made = client.post(
        f"/api/spaces/{room}/grids",
        json={
            "title": "Legacy Control Grid",
            "questions": [
                {"title": "Size", "question": "Facility size?", "answer_type": "number", "unit": "$m"}
            ],
            "artifact_ids": [up.json()["artifact_id"]],
        },
        headers=as_user("ana"),
    )
    made.raise_for_status()
    grid_id = made.json()["grid_id"]
    col_id = client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).json()["columns"][0]["column_id"]
    row_id = client.get(f"/api/grids/{grid_id}/rows", headers=as_user("ana")).json()["rows"][0]["row_id"]
    client.post(
        f"/api/grids/{grid_id}/cells/{row_id}/{col_id}",
        json={"action": "correct", "stated": True, "value": "125"},
        headers=as_user("ana"),
    ).raise_for_status()

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(
            "update grid_column set title = %s, question = %s, unit = %s where column_id = %s",
            ("Size\x01", "Facility\x0b size?", "$m\x07", col_id),
        )

    assert client.get(f"/api/grids/{grid_id}", headers=as_user("ana")).status_code == 200
    exp = client.post(f"/api/grids/{grid_id}/export", headers=as_user("ana"))
    assert exp.status_code == 200, exp.text
    wb_ox = load_workbook(io.BytesIO(exp.content), data_only=False)
    assert wb_ox["Answers"]["B2"].value == 125
    assert wb_ox["Answers"]["B2"].number_format == '"$"#,##0.0"m"'
    assert str(_calc_summary(exp.content).get_calculated_value("C7")) == "1"
