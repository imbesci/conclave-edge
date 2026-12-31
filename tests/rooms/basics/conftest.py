from __future__ import annotations

import pytest

from tests.helpers import create_room


@pytest.fixture(scope="module")
def room(client):
    return create_room(client, "ana", "Northwind review", ["ben"])
