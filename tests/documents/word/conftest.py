from __future__ import annotations

import pytest

from tests.documents.word.helpers import _docx, _memo


@pytest.fixture(scope="module")
def memo() -> bytes:
    return _docx(_memo)
