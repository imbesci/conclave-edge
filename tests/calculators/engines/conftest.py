from __future__ import annotations

import json

import pytest

from tests.calculators.engines.helpers import CASES_FILE


@pytest.fixture(scope="module")
def cases() -> dict:
    if not CASES_FILE.exists():
        pytest.skip("needs a checkout of conclave-core beside this one")
    return json.loads(CASES_FILE.read_text())
