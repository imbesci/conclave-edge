from __future__ import annotations

from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager

MAX_WS_PER_USER = 8

_ACTIVE_SOCKETS_BY_USER: Counter[str] = Counter()


def has_too_many_open(user: str) -> bool:
    return _ACTIVE_SOCKETS_BY_USER[user] >= MAX_WS_PER_USER


@contextmanager
def counted_as_open(user: str) -> Iterator[None]:
    _ACTIVE_SOCKETS_BY_USER[user] += 1
    try:
        yield
    finally:
        _ACTIVE_SOCKETS_BY_USER[user] -= 1
        if _ACTIVE_SOCKETS_BY_USER[user] <= 0:
            del _ACTIVE_SOCKETS_BY_USER[user]
