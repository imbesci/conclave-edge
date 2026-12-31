from __future__ import annotations

import time
from collections import OrderedDict
from typing import Any

_REVIEW_PARSE_CACHE_MAX = 256


_REVIEW_PARSE_CACHE_MAX_BYTES = 32 * 1024 * 1024


_REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024


_REVIEW_PARSE_CACHE_TTL_SECONDS = 15 * 60.0


_REVIEW_PARSE_CACHE: OrderedDict[tuple[Any, ...], tuple[float, int, Any]] = OrderedDict()


_REVIEW_PARSE_CACHE_BYTES = 0


def _estimate_review_cache_bytes(value: Any) -> int:
    """Fast bounded estimate of in-memory footprint for parsed review payloads."""
    total = 0
    stack: list[Any] = [value]
    while stack:
        cur = stack.pop()
        if isinstance(cur, str):
            total += 48 + len(cur) * 2
        elif isinstance(cur, bytes):
            total += 33 + len(cur)
        elif isinstance(cur, dict):
            total += 240 + 48 * len(cur)
            for k, v in cur.items():
                stack.append(k)
                stack.append(v)
        elif isinstance(cur, (list, tuple)):
            total += 64 + 8 * len(cur)
            stack.extend(cur)
        else:
            total += 32
        if total > _REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES:
            return total
    return total


def _review_cache_get(key: tuple[Any, ...]) -> Any | None:
    global _REVIEW_PARSE_CACHE_BYTES
    hit = _REVIEW_PARSE_CACHE.get(key)
    if hit is None:
        return None
    expires_at, size_bytes, value = hit
    if time.monotonic() >= expires_at:
        _REVIEW_PARSE_CACHE.pop(key, None)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - size_bytes)
        return None
    _REVIEW_PARSE_CACHE.move_to_end(key)
    return value


def _review_cache_put(key: tuple[Any, ...], value: Any) -> None:
    global _REVIEW_PARSE_CACHE_BYTES
    size_bytes = _estimate_review_cache_bytes(value)
    if size_bytes > _REVIEW_PARSE_CACHE_MAX_ENTRY_BYTES:
        return
    now = time.monotonic()
    for expired_key in [k for k, (exp, _, _) in _REVIEW_PARSE_CACHE.items() if now >= exp]:
        _, old_sz, _ = _REVIEW_PARSE_CACHE.pop(expired_key)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - old_sz)
    prev = _REVIEW_PARSE_CACHE.pop(key, None)
    if prev is not None:
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - prev[1])
    _REVIEW_PARSE_CACHE[key] = (now + _REVIEW_PARSE_CACHE_TTL_SECONDS, size_bytes, value)
    _REVIEW_PARSE_CACHE_BYTES += size_bytes
    _REVIEW_PARSE_CACHE.move_to_end(key)
    while (
        len(_REVIEW_PARSE_CACHE) > _REVIEW_PARSE_CACHE_MAX
        or _REVIEW_PARSE_CACHE_BYTES > _REVIEW_PARSE_CACHE_MAX_BYTES
    ) and _REVIEW_PARSE_CACHE:
        _, (_, evicted_sz, _) = _REVIEW_PARSE_CACHE.popitem(last=False)
        _REVIEW_PARSE_CACHE_BYTES = max(0, _REVIEW_PARSE_CACHE_BYTES - evicted_sz)


def clear_review_parse_cache() -> None:
    global _REVIEW_PARSE_CACHE_BYTES
    _REVIEW_PARSE_CACHE.clear()
    _REVIEW_PARSE_CACHE_BYTES = 0
