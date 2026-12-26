"""Collaborative Excalidraw diagrams: templates, room CRUD, version saves, and real-time multiplayer WebSocket."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import time
import uuid
from collections import defaultdict
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, WebSocket
from pydantic import BaseModel, Field

from ..auth import auth, current_user
from ..clients import Upstream
from ..deps import _ART_ID_RE, svc
from ..proxy import ProxySpec, register_proxy_routes
from ..ws_relay import open_ws_relay

router = APIRouter()

MAX_WS_FRAME_BYTES = 1_100_000
MAX_WS_PER_USER = 8
MAX_POINTER_COORD = 1_000_000.0
ELEMENTS_OPS_PER_SEC = 8.0
ELEMENTS_OPS_BURST = 15.0
ELEMENTS_BYTES_PER_SEC = 1_500_000.0
ELEMENTS_BYTES_BURST = 2_500_000.0
CURSOR_MIN_INTERVAL_SECONDS = 0.10

_ACTIVE_SOCKETS_BY_USER: dict[str, int] = defaultdict(int)


class CreateDiagramBody(BaseModel):
    template_id: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    document: dict[str, Any] | None = None
    post_message: bool = True


class SaveDiagramVersionBody(BaseModel):
    document: dict[str, Any] | None = None
    elements: list[dict[str, Any]] | None = None
    app_state: dict[str, Any] | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    note: str = Field(default="", max_length=500)
    post_message: bool = False
    base_version: int | None = Field(default=None, ge=1)
    overwrite_newer: bool = False
    restore_version: bool = False
    sender_client_id: str | None = Field(default=None, max_length=64)


def _validate_pointer(raw: Any) -> dict[str, Any] | None:
    """Strictly validate cursor pointer coordinates as finite bounded floats before forwarding to core (C3)."""
    if not isinstance(raw, dict):
        return None
    rx, ry = raw.get("x"), raw.get("y")
    if isinstance(rx, bool) or isinstance(ry, bool) or rx is None or ry is None:
        return None
    try:
        fx, fy = float(rx), float(ry)
    except (TypeError, ValueError, OverflowError):
        return None
    if not (math.isfinite(fx) and math.isfinite(fy)) or abs(fx) > MAX_POINTER_COORD or abs(fy) > MAX_POINTER_COORD:
        return None
    return {"x": round(fx, 2), "y": round(fy, 2), "tool": "laser" if raw.get("tool") == "laser" else "pointer"}


class _TokenBucket:
    def __init__(self, rate: float, burst: float) -> None:
        self._rate, self._burst, self._tokens, self._last = rate, burst, burst, time.monotonic()

    def allow(self, cost: float = 1.0) -> bool:
        now = time.monotonic()
        self._tokens = min(self._burst, self._tokens + (now - self._last) * self._rate)
        self._last = now
        if self._tokens < cost:
            return False
        self._tokens -= cost
        return True


async def list_my_space_resources(
    resource: str, user: str, *, q: str | None = None, limit: int = 100
) -> list[dict[str, Any]]:
    """List room-scoped resources across every active space the signed-in person belongs to."""
    bounded = max(1, min(limit, 200))
    spaces = await svc.core("GET", "/v1/spaces", params={"principal_id": user})
    member_spaces = [s for s in spaces if s.get("member") and not s.get("archived_at")]

    async def _fetch(space_id: str) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"viewer": user, "limit": 50}
        if q:
            params["q"] = q
        try:
            return await svc.core("GET", f"/v1/spaces/{space_id}/{resource}", params=params)
        except Upstream:
            return []

    batches = await asyncio.gather(*(_fetch(s["space_id"]) for s in member_spaces))
    merged = [item for batch in batches for item in batch]
    merged.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return merged[:bounded]


register_proxy_routes(
    router,
    [
        ProxySpec("GET", "/api/diagrams/templates", guard="active", response_model=list[dict[str, Any]]),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/diagrams",
            guard="space",
            user_key="viewer",
            query={"q": (str | None, None), "limit": (int, 50)},
            query_clamp={"limit": (1, 100)},
            omit_falsy=("q",),
            response_model=list[dict[str, Any]],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/diagrams",
            status_code=201,
            guard="space",
            user_key="created_by",
            body=CreateDiagramBody,
            exclude_none=True,
        ),
        ProxySpec(
            "GET",
            "/api/diagrams/{diagram_id}",
            id_checks={"diagram_id": (_ART_ID_RE, 404, "diagram not found")},
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/diagrams/{diagram_id}/versions",
            status_code=201,
            id_checks={"diagram_id": (_ART_ID_RE, 404, "diagram not found")},
            user_key="saved_by",
            body=SaveDiagramVersionBody,
            exclude_none=True,
        ),
    ],
)


@router.get("/api/diagrams")
async def list_my_diagrams(
    q: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    """List diagrams across every active room the signed-in person belongs to."""
    return await list_my_space_resources("diagrams", user, q=q, limit=limit)


@router.websocket("/api/diagrams/{diagram_id}/live")
async def diagram_live(ws: WebSocket, diagram_id: str) -> None:
    """Real-time collaborative diagram WebSocket: live Excalidraw element deltas, cursors, and agent updates."""

    async def _authorize(sess) -> dict[str, Any]:
        from .features import effective_features_for

        if not (await effective_features_for(sess.principal_id)).get("diagrams", True):
            raise HTTPException(403, "Feature 'diagrams' is disabled")
        if not _ART_ID_RE.fullmatch(diagram_id):
            raise HTTPException(404, "diagram not found")
        return await svc.core("GET", f"/v1/diagrams/{diagram_id}", params={"viewer": sess.principal_id})

    relay, initial_detail = await open_ws_relay(ws, authorize=_authorize)
    if relay is None:
        return

    user = relay.user
    if _ACTIVE_SOCKETS_BY_USER[user] >= MAX_WS_PER_USER:
        await ws.accept(subprotocol=relay.subprotocol)
        await ws.close(code=4429)
        return

    series_id = str(initial_detail.get("series_id") or diagram_id)
    active_diagram_id = str(initial_detail.get("diagram_id") or diagram_id)
    client_id = uuid.uuid4().hex[:16]
    ops_bucket = _TokenBucket(ELEMENTS_OPS_PER_SEC, ELEMENTS_OPS_BURST)
    bytes_bucket = _TokenBucket(ELEMENTS_BYTES_PER_SEC, ELEMENTS_BYTES_BURST)
    counted = False
    relay.register_live()

    async def _post_op(op_payload: dict[str, Any], *, batch_id: str | None = None) -> dict[str, Any] | None:
        try:
            return await svc.core(
                "POST",
                f"/v1/diagrams/{active_diagram_id}/live-op",
                json={"principal_id": user, "client_id": client_id, **op_payload},
            )
        except Upstream as exc:
            if exc.status in (403, 404):
                await relay.close_now(4403)
                return None
            detail = exc.detail
            msg = (
                detail.get("message")
                if isinstance(detail, dict) and isinstance(detail.get("message"), str)
                else str(detail)
            )
            if batch_id:
                is_version_race = exc.status == 409 and "latest diagram version" in msg.lower()
                retryable = exc.status >= 500 or exc.status in (408, 429) or is_version_race
                await relay.send_safe({"type": "nack", "batch_id": batch_id, "retryable": retryable, "detail": msg})
            elif exc.status in (400, 409, 413, 422):
                await relay.send_safe({"type": "error", "detail": msg})
            return None
        except (httpx.HTTPError, OSError):
            if batch_id:
                await relay.send_safe(
                    {
                        "type": "nack",
                        "batch_id": batch_id,
                        "retryable": True,
                        "detail": "Temporary connection issue while syncing edits; retrying automatically.",
                    }
                )
            return None

    async def on_sse_event(ev: dict[str, Any]) -> bool:
        nonlocal active_diagram_id
        etype = ev.get("type")
        if etype == "live_paused" or (etype == "diagram_snapshot" and ev.get("live") is False):
            await relay.send_safe(ev)
            await relay.close_now(4409)
            return False
        if etype == "diagram_version":
            new_art = ev.get("artifact_id")
            if isinstance(new_art, str) and _ART_ID_RE.fullmatch(new_art):
                active_diagram_id = new_art
            return await relay.send_safe(ev)
        if ev.get("sender_client_id") == client_id:
            return True
        return await relay.send_safe(ev)

    async def heartbeat() -> None:
        recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 15.0))
        try:
            while not relay.stop_flag.is_set():
                await asyncio.sleep(recheck_every)
                if relay.stop_flag.is_set() or not await relay.recheck_auth():
                    return
                await _post_op({"op": "cursor"})
        except asyncio.CancelledError:
            return

    last_cursor_ts = 0.0

    async def on_client_msg(msg: dict[str, Any]) -> bool:
        nonlocal active_diagram_id, last_cursor_ts
        raw_text = msg.get("text")
        if not raw_text:
            return True
        raw_size = len(raw_text.encode("utf-8"))
        if raw_size > MAX_WS_FRAME_BYTES:
            m_bid = re.search(r'"batch_id"\s*:\s*"([^"]{1,64})"', raw_text[:4096])
            if m_bid:
                await relay.send_safe(
                    {
                        "type": "nack",
                        "batch_id": m_bid.group(1),
                        "retryable": False,
                        "detail": "live update exceeds maximum frame size",
                    }
                )
            else:
                await relay.send_safe({"type": "error", "detail": "live update exceeds maximum frame size"})
            return True
        try:
            data = json.loads(raw_text)
        except json.JSONDecodeError:
            return True
        if not isinstance(data, dict):
            return True
        mtype = data.get("type")
        if mtype == "cursor":
            op_body: dict[str, Any] = {"op": "cursor"}
            if "pointer" in data:
                clean_ptr = _validate_pointer(data["pointer"])
                if clean_ptr is None:
                    return True
                op_body["pointer"] = clean_ptr
            if data.get("button") in ("up", "down"):
                op_body["button"] = data["button"]
            if isinstance(data.get("selectedElementIds"), dict):
                op_body["selectedElementIds"] = {
                    str(k)[:80]: True for k, v in list(data["selectedElementIds"].items())[:100] if v
                }
            now = time.monotonic()
            if now - last_cursor_ts < CURSOR_MIN_INTERVAL_SECONDS:
                return True
            last_cursor_ts = now
            await _post_op(op_body)
        elif mtype == "elements" and isinstance(data.get("elements"), list):
            if not await relay.recheck_auth():
                return False
            batch_id = str(data.get("batch_id") or "")[:64] or None
            if not (ops_bucket.allow(1.0) and bytes_bucket.allow(float(raw_size))):
                if batch_id:
                    await relay.send_safe(
                        {
                            "type": "nack",
                            "batch_id": batch_id,
                            "retryable": True,
                            "detail": "Too many live edits — slowing down sync.",
                        }
                    )
                else:
                    await relay.send_safe({"type": "error", "detail": "Too many live edits — slowing down sync."})
                return True
            res = await _post_op({"op": "elements", "elements": data["elements"]}, batch_id=batch_id)
            if res is not None and batch_id:
                ack_msg: dict[str, Any] = {
                    "type": "ack",
                    "batch_id": batch_id,
                    "seq": int(res.get("seq") or 0),
                }
                if res.get("sync_elements"):
                    ack_msg["sync_elements"] = res["sync_elements"]
                await relay.send_safe(ack_msg)
        elif mtype == "sync_version" and isinstance(data.get("diagram_id"), str):
            cand = data["diagram_id"]
            if _ART_ID_RE.fullmatch(cand) and cand != active_diagram_id:
                try:
                    ver_detail = await svc.core("GET", f"/v1/diagrams/{cand}", params={"viewer": user})
                    if str(ver_detail.get("series_id") or "") == series_id:
                        active_diagram_id = cand
                except (Upstream, httpx.HTTPError, OSError):
                    pass
        return True

    relay_task: asyncio.Task[Any] | None = None
    hb_task: asyncio.Task[Any] | None = None
    try:
        await ws.accept(subprotocol=relay.subprotocol)
        _ACTIVE_SOCKETS_BY_USER[user] += 1
        counted = True
        if not await relay.send_safe({"type": "hello", "client_id": client_id}):
            return
        await _post_op({"op": "join"})
        relay_task = asyncio.create_task(
            relay.run_sse(lambda: f"/v1/diagrams/{active_diagram_id}/live-stream", on_sse_event)
        )
        hb_task = asyncio.create_task(heartbeat())
        await relay.run_recv_loop(on_client_msg, check_expiry=True, break_on_any_error=True)
    finally:
        if counted:
            _ACTIVE_SOCKETS_BY_USER[user] = max(0, _ACTIVE_SOCKETS_BY_USER[user] - 1)
            if _ACTIVE_SOCKETS_BY_USER[user] == 0:
                _ACTIVE_SOCKETS_BY_USER.pop(user, None)
        await relay.cleanup(relay_task, hb_task)
        if counted:
            try:
                await asyncio.wait_for(
                    svc.core(
                        "POST",
                        f"/v1/diagrams/{active_diagram_id}/live-op",
                        json={"principal_id": user, "client_id": client_id, "op": "leave"},
                    ),
                    timeout=1.5,
                )
            except (Upstream, httpx.HTTPError, OSError, TimeoutError, asyncio.CancelledError) as exc:
                logging.getLogger("conclave.edge.ws").debug("diagram leave skipped: %s", exc)
