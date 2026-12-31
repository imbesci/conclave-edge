from __future__ import annotations

import time

import httpx
from fastapi import HTTPException

from edge_api.auth.http_client import _auth_http_client

_alb_keys: dict[tuple[str, str], str] = {}


_alb_misses: dict[tuple[str, str], float] = {}


async def _alb_key(region: str, kid: str) -> str:
    """The load balancer's public key. A key that can't be had is not asked for again for a moment."""
    at = (region, kid)
    if at in _alb_keys:
        return _alb_keys[at]
    if time.monotonic() < _alb_misses.get(at, 0.0):
        raise HTTPException(401, "unknown sign-in key id")
    try:
        async with _auth_http_client(5.0) as c:
            resp = await c.get(f"https://public-keys.auth.elb.{region}.amazonaws.com/{kid}", timeout=5.0)
            resp.raise_for_status()
    except httpx.HTTPError as exc:
        if len(_alb_misses) >= 256:
            _alb_misses.clear()
        _alb_misses[at] = time.monotonic() + (60 if isinstance(exc, httpx.HTTPStatusError) else 5)
        raise
    if len(_alb_keys) >= 32:
        _alb_keys.clear()
    _alb_keys[at] = resp.text
    return resp.text
