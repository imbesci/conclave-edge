"""The calculator gives the same answer in the browser, on the server and in the Excel file.

The reference answers are conclave-core's `tests/scenario_cases.json`. Random calculators cover what nobody thought to write.
"""

from __future__ import annotations

import datetime as dt
import io
import json
import math
import shutil
import subprocess
from pathlib import Path

import duke_sheets
import pytest
import session_svc
from edge_api.office.scenario_workbook import render
from openpyxl import load_workbook
from openpyxl.utils.datetime import to_excel
from session_svc.calculators.formula.grammar import Failure
from session_svc.calculators.model.document import Model
from session_svc.calculators.workbook.layout.workbook import workbook

HERE = Path(__file__).parents[2]


CASES_FILE = Path(session_svc.__file__).parents[4] / "tests" / "scenario_cases.json"


def in_browser(jobs: list[tuple[Model, list[dict]]]) -> list[list[dict]]:
    """Run each model for each set of values with the web app's own engine."""
    node = shutil.which("node")
    if not node:
        pytest.skip("needs Node")
    sent = [{"document": m.doc, "order": m.order, "runs": runs} for m, runs in jobs]
    done = subprocess.run(
        [node, "--experimental-strip-types", "--no-warnings", str(HERE / "scenario_engine_runner.mjs")],
        input=json.dumps(sent),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if "bad option" in done.stderr:
        pytest.skip("needs Node 22 or later")
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout)


def close(a, b, rel: float = 1e-9) -> bool:
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(close(x, y, rel) for x, y in zip(a, b, strict=True))
    if isinstance(a, (bool, str)) or isinstance(b, (bool, str)) or a is None or b is None:
        return a is b or a == b and type(a) is type(b)
    return math.isclose(a, b, rel_tol=rel, abs_tol=1e-9)


def plain(v):
    return [plain(x) for x in v] if isinstance(v, list) else None if isinstance(v, Failure) else v


def recalculated(model: Model, values: dict) -> tuple[dict, dict]:
    """The workbook for ``values``: every formula cell's stored value, and what a spreadsheet makes of it."""
    data = render(workbook(model, values))
    shown, live = load_workbook(io.BytesIO(data), data_only=True), load_workbook(io.BytesIO(data))
    book = duke_sheets.Workbook.from_bytes(data)
    book.calculate()
    stored, found = {}, {}
    for index, name in enumerate(live.sheetnames):
        sheet = book.get_sheet(index)
        for row in live[name].iter_rows():
            for cell in row:
                if cell.data_type == "f":
                    at = f"{name}!{cell.coordinate}"
                    value = shown[name][cell.coordinate].value
                    stored[at] = to_excel(value) if isinstance(value, dt.datetime) else value
                    got = sheet.get_calculated_value(cell.coordinate)
                    found[at] = (cell.value, got)
    return stored, found


def same_in_excel(stored, got) -> bool:
    if stored == "#N/A":
        return got.is_error
    if isinstance(stored, bool):
        return got.as_boolean() is stored
    if isinstance(stored, str) or stored is None:
        return (got.as_text() or "") == (stored or "")
    return got.is_number and math.isclose(stored, got.as_number(), rel_tol=1e-7, abs_tol=1e-7)


def check_workbook(model: Model, values: dict) -> int:
    stored, found = recalculated(model, values)
    wrong = [
        (at, found[at][0], str(found[at][1]), stored[at])
        for at in stored
        if not same_in_excel(stored[at], found[at][1])
    ]
    assert not wrong, (model.doc["title"], values, wrong[:5])
    return len(stored)
