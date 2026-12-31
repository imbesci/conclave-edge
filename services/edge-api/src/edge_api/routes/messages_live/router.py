"""Messages, cross-room sharing, and live WebSocket / SSE relay with presence & typing."""

from __future__ import annotations

from fastapi import APIRouter

from edge_api.ws_relay import ws_origin_ok

router = APIRouter()


_ws_origin_ok = ws_origin_ok
