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
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..auth import auth, current_user, ws_user_session
from ..clients import Upstream
from ..deps import _ART_ID_RE, _require_active_user, _space_for, svc
from ..middleware import same_host

router = APIRouter()

MAX_WS_FRAME_BYTES = 1_100_000
MAX_WS_PER_USER = 8
MAX_POINTER_COORD = 1_000_000.0
# Token-bucket bounds for inbound `elements` frames per WebSocket (fixes H2).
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


def _ws_origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return True
    return same_host(origin, ws.headers.get("host", ""))


def _validate_pointer(raw: Any) -> dict[str, Any] | None:
    """Strictly validate cursor pointer coordinates as finite bounded floats before forwarding to core (C3)."""
    if not isinstance(raw, dict):
        return None
    rx = raw.get("x")
    ry = raw.get("y")
    if isinstance(rx, bool) or isinstance(ry, bool) or rx is None or ry is None:
        return None
    try:
        fx = float(rx)
        fy = float(ry)
    except (TypeError, ValueError, OverflowError):
        return None
    if not (math.isfinite(fx) and math.isfinite(fy)):
        return None
    if abs(fx) > MAX_POINTER_COORD or abs(fy) > MAX_POINTER_COORD:
        return None
    tool = "laser" if raw.get("tool") == "laser" else "pointer"
    return {"x": round(fx, 2), "y": round(fy, 2), "tool": tool}


class _TokenBucket:
    def __init__(self, rate: float, burst: float) -> None:
        self._rate = rate
        self._burst = burst
        self._tokens = burst
        self._last = time.monotonic()

    def allow(self, cost: float = 1.0) -> bool:
        now = time.monotonic()
        self._tokens = min(self._burst, self._tokens + (now - self._last) * self._rate)
        self._last = now
        if self._tokens < cost:
            return False
        self._tokens -= cost
        return True


@router.get("/api/diagrams/templates")
async def list_templates(user: str = Depends(current_user)) -> list[dict[str, Any]]:
    await _require_active_user(user)
    return await svc.core("GET", "/v1/diagrams/templates")


@router.get("/api/diagrams")
async def list_my_diagrams(
    q: str | None = None,
    limit: int = 100,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    """List diagrams across every active room the signed-in person belongs to."""
    bounded = max(1, min(limit, 200))
    spaces = await svc.core("GET", "/v1/spaces", params={"principal_id": user})
    member_spaces = [s for s in spaces if s.get("member") and not s.get("archived_at")]

    async def _fetch(space_id: str) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"viewer": user, "limit": 50}
        if q:
            params["q"] = q
        try:
            return await svc.core("GET", f"/v1/spaces/{space_id}/diagrams", params=params)
        except Upstream:
            return []

    batches = await asyncio.gather(*(_fetch(s["space_id"]) for s in member_spaces))
    merged = [item for batch in batches for item in batch]
    merged.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return merged[:bounded]


@router.get("/api/spaces/{space_id}/diagrams")
async def list_space_diagrams(
    space_id: str,
    q: str | None = None,
    limit: int = 50,
    user: str = Depends(current_user),
) -> list[dict[str, Any]]:
    await _space_for(space_id, user)
    params: dict[str, Any] = {"viewer": user, "limit": max(1, min(limit, 100))}
    if q:
        params["q"] = q
    return await svc.core("GET", f"/v1/spaces/{space_id}/diagrams", params=params)


@router.post("/api/spaces/{space_id}/diagrams", status_code=201)
async def create_diagram(
    space_id: str,
    body: CreateDiagramBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    await _space_for(space_id, user)
    payload: dict[str, Any] = {"created_by": user, "post_message": body.post_message}
    if body.template_id is not None:
        payload["template_id"] = body.template_id
    if body.title is not None:
        payload["title"] = body.title
    if body.description is not None:
        payload["description"] = body.description
    if body.document is not None:
        payload["document"] = body.document
    return await svc.core("POST", f"/v1/spaces/{space_id}/diagrams", json=payload)


@router.get("/api/diagrams/{diagram_id}")
async def get_diagram(diagram_id: str, user: str = Depends(current_user)) -> dict[str, Any]:
    if not _ART_ID_RE.match(diagram_id):
        raise HTTPException(404, "diagram not found")
    return await svc.core("GET", f"/v1/diagrams/{diagram_id}", params={"viewer": user})


@router.post("/api/diagrams/{diagram_id}/versions", status_code=201)
async def save_diagram_version(
    diagram_id: str,
    body: SaveDiagramVersionBody,
    user: str = Depends(current_user),
) -> dict[str, Any]:
    if not _ART_ID_RE.match(diagram_id):
        raise HTTPException(404, "diagram not found")
    payload = {
        "saved_by": user,
        **body.model_dump(exclude_none=True),
    }
    return await svc.core("POST", f"/v1/diagrams/{diagram_id}/versions", json=payload)


@router.websocket("/api/diagrams/{diagram_id}/live")
async def diagram_live(ws: WebSocket, diagram_id: str) -> None:
    """Real-time collaborative diagram WebSocket: live Excalidraw element deltas, cursors, and agent updates."""
    if not _ws_origin_ok(ws):
        await ws.close(code=4403)
        return
    try:
        ws_sess = await ws_user_session(ws)
        user, ws_subproto, ws_token_exp = ws_sess.principal_id, ws_sess.subprotocol, ws_sess.token_exp
        from .features import effective_features_for

        if not (await effective_features_for(user)).get("diagrams", True):
            raise HTTPException(403, "Feature 'diagrams' is disabled")
        if not _ART_ID_RE.match(diagram_id):
            raise HTTPException(404, "diagram not found")
        initial_detail = await svc.core("GET", f"/v1/diagrams/{diagram_id}", params={"viewer": user})
    except (HTTPException, Upstream) as exc:
        raw_proto = ws.headers.get("sec-websocket-protocol") or ""
        parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
        chosen = "conclave-v1" if "conclave-v1" in parts else None
        await ws.accept(subprotocol=chosen)
        status_code = exc.status_code if isinstance(exc, HTTPException) else exc.status
        code = {401: 4401, 403: 4403, 404: 4404}.get(status_code, 1013)
        await ws.close(code=code)
        return

    # Enforce per-user active WebSocket cap (fixes H2).
    if _ACTIVE_SOCKETS_BY_USER[user] >= MAX_WS_PER_USER:
        await ws.accept(subprotocol=ws_subproto)
        await ws.close(code=4429)
        return

    series_id = str(initial_detail.get("series_id") or diagram_id)
    active_diagram_id = str(initial_detail.get("diagram_id") or diagram_id)
    client_id = uuid.uuid4().hex[:16]
    send_lock = asyncio.Lock()
    stop_flag = asyncio.Event()
    ops_bucket = _TokenBucket(ELEMENTS_OPS_PER_SEC, ELEMENTS_OPS_BURST)
    bytes_bucket = _TokenBucket(ELEMENTS_BYTES_PER_SEC, ELEMENTS_BYTES_BURST)
    counted = False
    close_tasks: set[asyncio.Task] = set()

    def _close_async(code: int) -> None:
        if stop_flag.is_set():
            return
        stop_flag.set()

        async def _do_close() -> None:
            try:
                await ws.close(code=code)
            except RuntimeError:
                pass

        t = asyncio.create_task(_do_close())
        close_tasks.add(t)
        t.add_done_callback(close_tasks.discard)

    unreg_live = auth().register_live_session(user, ws_sess.external_oid, lambda: _close_async(4403))

    async def _recheck_auth() -> bool:
        try:
            await auth().recheck_ws(ws_sess, svc.core)
            return True
        except HTTPException as exc:
            code = {401: 4401, 403: 4403, 404: 4404}.get(exc.status_code, 1013)
            stop_flag.set()
            try:
                await ws.close(code=code)
            except RuntimeError:
                pass
            return False

    def _token_expired() -> bool:
        return ws_token_exp is not None and time.time() >= ws_token_exp + auth().entra_clock_skew

    async def send_safe(payload: dict[str, Any]) -> bool:
        async with send_lock:
            try:
                await ws.send_json(payload)
                return True
            except (WebSocketDisconnect, RuntimeError):
                stop_flag.set()
                return False

    async def _post_op(
        op_payload: dict[str, Any], *, batch_id: str | None = None
    ) -> dict[str, Any] | None:
        try:
            return await svc.core(
                "POST",
                f"/v1/diagrams/{active_diagram_id}/live-op",
                json={"principal_id": user, "client_id": client_id, **op_payload},
            )
        except Upstream as exc:
            if exc.status in (403, 404):
                stop_flag.set()
                try:
                    await ws.close(code=4403)
                except RuntimeError:
                    pass
                return None
            detail = exc.detail
            msg = (
                detail.get("message")
                if isinstance(detail, dict) and isinstance(detail.get("message"), str)
                else str(detail)
            )
            if batch_id:
                # N7: Always nack failed element batches with retryability so inFlightRef never hangs or toast-storms!
                # A 409 "latest diagram version" race while a teammate/agent save propagates is transient and retryable.
                is_version_race = exc.status == 409 and "latest diagram version" in msg.lower()
                retryable = exc.status >= 500 or exc.status in (408, 429) or is_version_race
                await send_safe({"type": "nack", "batch_id": batch_id, "retryable": retryable, "detail": msg})
            elif exc.status in (400, 409, 413, 422):
                await send_safe({"type": "error", "detail": msg})
            return None
        except (httpx.HTTPError, OSError):
            if batch_id:
                await send_safe(
                    {
                        "type": "nack",
                        "batch_id": batch_id,
                        "retryable": True,
                        "detail": "Temporary connection issue while syncing edits; retrying automatically.",
                    }
                )
            return None

    async def sse_relay() -> None:
        nonlocal active_diagram_id
        try:
            while not stop_flag.is_set():
                try:
                    async for ev in svc.core_sse(
                        f"/v1/diagrams/{active_diagram_id}/live-stream",
                        params={"viewer": user},
                    ):
                        if stop_flag.is_set():
                            return
                        if _token_expired():
                            stop_flag.set()
                            try:
                                await ws.close(code=4401)
                            except RuntimeError:
                                pass
                            return
                        etype = ev.get("type")
                        if etype == "revoked":
                            stop_flag.set()
                            try:
                                await ws.close(code=4403)
                            except RuntimeError:
                                pass
                            return
                        if etype == "live_paused":
                            await send_safe(ev)
                            stop_flag.set()
                            try:
                                await ws.close(code=4409)
                            except RuntimeError:
                                pass
                            return
                        if etype == "diagram_snapshot" and ev.get("live") is False:
                            await send_safe(ev)
                            stop_flag.set()
                            try:
                                await ws.close(code=4409)
                            except RuntimeError:
                                pass
                            return
                        if etype == "diagram_version":
                            new_art = ev.get("artifact_id")
                            if isinstance(new_art, str) and _ART_ID_RE.match(new_art):
                                active_diagram_id = new_art
                            if not await send_safe(ev):
                                return
                            continue
                        if ev.get("sender_client_id") == client_id:
                            continue
                        if not await send_safe(ev):
                            return
                except Upstream as exc:
                    if exc.status in (403, 404):
                        stop_flag.set()
                        try:
                            await ws.close(code=4403)
                        except RuntimeError:
                            pass
                        return
                    await asyncio.sleep(0.5)
                except (httpx.HTTPError, OSError, RuntimeError):
                    if stop_flag.is_set():
                        return
                    await asyncio.sleep(0.5)
        except asyncio.CancelledError:
            return

    async def heartbeat() -> None:
        recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 15.0))
        try:
            while not stop_flag.is_set():
                await asyncio.sleep(recheck_every)
                if stop_flag.is_set():
                    return
                if not await _recheck_auth():
                    return
                await _post_op({"op": "cursor"})
        except asyncio.CancelledError:
            return

    relay_task: asyncio.Task | None = None
    hb_task: asyncio.Task | None = None
    stop_waiter: asyncio.Task | None = None
    recv_task: asyncio.Task | None = None
    try:
        # Accept and increment active socket counter inside try/finally so a failed accept never leaks (Low).
        await ws.accept(subprotocol=ws_subproto)
        _ACTIVE_SOCKETS_BY_USER[user] += 1
        counted = True

        # Tell browser its client_id immediately so it can filter its own echoed cursor/version frames.
        if not await send_safe({"type": "hello", "client_id": client_id}):
            return

        await _post_op({"op": "join"})

        relay_task = asyncio.create_task(sse_relay())
        hb_task = asyncio.create_task(heartbeat())
        stop_waiter = asyncio.create_task(stop_flag.wait())
        last_cursor_ts = 0.0

        while not stop_flag.is_set():
            recv_task = asyncio.create_task(ws.receive())
            done, _ = await asyncio.wait({recv_task, stop_waiter}, return_when=asyncio.FIRST_COMPLETED)
            if recv_task not in done:
                break
            if recv_task.cancelled():
                break
            exc = recv_task.exception()
            if exc is not None:
                # Never spin on unexpected receive exceptions (fixes L9).
                break
            if _token_expired():
                stop_flag.set()
                try:
                    await ws.close(code=4401)
                except RuntimeError:
                    pass
                break
            msg = recv_task.result()
            if msg.get("type") == "websocket.disconnect":
                break
            raw_text = msg.get("text")
            if not raw_text:
                continue
            raw_size = len(raw_text.encode("utf-8"))
            if raw_size > MAX_WS_FRAME_BYTES:
                m_bid = re.search(r'"batch_id"\s*:\s*"([^"]{1,64})"', raw_text[:4096])
                if m_bid:
                    await send_safe(
                        {
                            "type": "nack",
                            "batch_id": m_bid.group(1),
                            "retryable": False,
                            "detail": "live update exceeds maximum frame size",
                        }
                    )
                else:
                    await send_safe({"type": "error", "detail": "live update exceeds maximum frame size"})
                continue
            try:
                data = json.loads(raw_text)
            except json.JSONDecodeError:
                continue
            if not isinstance(data, dict):
                continue
            mtype = data.get("type")
            if mtype == "cursor":
                op_body: dict[str, Any] = {"op": "cursor"}
                if "pointer" in data:
                    clean_ptr = _validate_pointer(data["pointer"])
                    if clean_ptr is None:
                        continue
                    op_body["pointer"] = clean_ptr
                if data.get("button") in ("up", "down"):
                    op_body["button"] = data["button"]
                if isinstance(data.get("selectedElementIds"), dict):
                    op_body["selectedElementIds"] = {
                        str(k)[:80]: True
                        for k, v in list(data["selectedElementIds"].items())[:100]
                        if v
                    }
                now = time.monotonic()
                if now - last_cursor_ts < CURSOR_MIN_INTERVAL_SECONDS:
                    continue
                last_cursor_ts = now
                await _post_op(op_body)
            elif mtype == "elements" and isinstance(data.get("elements"), list):
                # H-1: Re-check group cache before accepting live diagram writes (hits L1 RAM in <0.3ms).
                if not await _recheck_auth():
                    break
                batch_id = str(data.get("batch_id") or "")[:64] or None
                if not (ops_bucket.allow(1.0) and bytes_bucket.allow(float(raw_size))):
                    if batch_id:
                        await send_safe(
                            {
                                "type": "nack",
                                "batch_id": batch_id,
                                "retryable": True,
                                "detail": "Too many live edits — slowing down sync.",
                            }
                        )
                    else:
                        await send_safe({"type": "error", "detail": "Too many live edits — slowing down sync."})
                    continue
                res = await _post_op({"op": "elements", "elements": data["elements"]}, batch_id=batch_id)
                if res is not None and batch_id:
                    ack_msg: dict[str, Any] = {
                        "type": "ack",
                        "batch_id": batch_id,
                        "seq": int(res.get("seq") or 0),
                    }
                    if res.get("sync_elements"):
                        ack_msg["sync_elements"] = res["sync_elements"]
                    await send_safe(ack_msg)
            elif mtype == "sync_version" and isinstance(data.get("diagram_id"), str):
                cand = data["diagram_id"]
                if _ART_ID_RE.match(cand) and cand != active_diagram_id:
                    try:
                        ver_detail = await svc.core("GET", f"/v1/diagrams/{cand}", params={"viewer": user})
                        if str(ver_detail.get("series_id") or "") == series_id:
                            active_diagram_id = cand
                    except (Upstream, httpx.HTTPError, OSError):
                        pass
    except (WebSocketDisconnect, asyncio.CancelledError, RuntimeError):
        pass
    finally:
        unreg_live()
        stop_flag.set()
        if counted:
            _ACTIVE_SOCKETS_BY_USER[user] = max(0, _ACTIVE_SOCKETS_BY_USER[user] - 1)
            if _ACTIVE_SOCKETS_BY_USER[user] == 0:
                _ACTIVE_SOCKETS_BY_USER.pop(user, None)
        tasks = [t for t in (relay_task, hb_task, stop_waiter, recv_task, *close_tasks) if t is not None and not t.done()]
        for t in tasks:
            t.cancel()
        if tasks:
            try:
                await asyncio.gather(*tasks, return_exceptions=True)
            except asyncio.CancelledError:
                pass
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
