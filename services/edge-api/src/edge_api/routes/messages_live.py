"""Messages, cross-room sharing, and live WebSocket / SSE relay with presence & typing."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
import uuid
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..auth import auth, current_user, ws_user_session
from ..clients import Upstream
from ..deps import _space_for, svc
from ..middleware import same_host

router = APIRouter()


@router.get("/api/spaces/{space_id}/messages")
async def messages(
    space_id: str, thread_root_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    await _space_for(space_id, user)
    params: dict[str, str] = {"viewer": user}
    if thread_root_id:
        params["thread_root_id"] = thread_root_id
    return await svc.core("GET", f"/v1/spaces/{space_id}/messages", params=params)


@router.get("/api/spaces/{space_id}/messages/page")
async def page_messages(
    space_id: str,
    before: Annotated[str | None, Query(max_length=200)] = None,
    after: Annotated[str | None, Query(max_length=200)] = None,
    around: Annotated[str | None, Query(max_length=120)] = None,
    thread_root_id: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 60,
    user: str = Depends(current_user),
) -> dict:
    """Cursor-paged room or thread history (before, after, or around a target message)."""
    await _space_for(space_id, user)
    params: dict[str, Any] = {"viewer": user, "limit": limit}
    if before is not None:
        params["before"] = before
    if after is not None:
        params["after"] = after
    if around is not None:
        params["around"] = around
    if thread_root_id is not None:
        params["thread_root_id"] = thread_root_id
    return await svc.core("GET", f"/v1/spaces/{space_id}/messages/page", params=params)


class Post(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    thread_root_id: str | None = None


@router.post("/api/spaces/{space_id}/messages", status_code=201)
async def post(space_id: str, body: Post, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    return await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=payload)


class ShareBody(BaseModel):
    target_space_id: str


@router.post("/api/messages/{message_id}/share")
async def share_message(message_id: str, body: ShareBody, user: str = Depends(current_user)) -> dict:
    """Share an item into another space after core's flow check against the destination's epoch."""
    await _space_for(body.target_space_id, user)
    return await svc.core(
        "POST",
        f"/v1/messages/{message_id}/share",
        json={"target_space_id": body.target_space_id, "shared_by": user},
    )


def _ws_origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return True
    return same_host(origin, ws.headers.get("host", ""))


@router.websocket("/api/spaces/{space_id}/live")
async def live(ws: WebSocket, space_id: str) -> None:
    """Real-time room stream: sub-50ms token & tool-activity deltas plus immediate message/file/approval updates."""
    if not _ws_origin_ok(ws):
        await ws.close(code=4403)
        return
    try:
        ws_sess = await ws_user_session(ws)
        user, ws_subproto, ws_token_exp = ws_sess.principal_id, ws_sess.subprotocol, ws_sess.token_exp
        await _space_for(space_id, user)
    except HTTPException as exc:
        # M4: Accept with non-sensitive subprotocol (`conclave-v1` only, NEVER echoing `conclave-bearer.<jwt>`)
        # before closing so browsers receive exact 4401/4403/4404 close codes instead of opaque 1006!
        raw_proto = ws.headers.get("sec-websocket-protocol") or ""
        parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
        chosen = "conclave-v1" if "conclave-v1" in parts else None
        await ws.accept(subprotocol=chosen)
        code = {401: 4401, 403: 4403, 404: 4404}.get(exc.status_code, 1013)
        await ws.close(code=code)
        return
    await ws.accept(subprotocol=ws_subproto)
    seen: dict[str, tuple[int, str | None]] = {}
    approvals: set[str] = set()
    files_sig: tuple[str, ...] = ()
    memories_sig: tuple[str, ...] = ()
    last_presence: list[dict] = []
    last_typing: list[dict] = []
    # Core says when something changed; this is only how long a missed word from it can go unnoticed.
    interval = max(float(os.environ.get("CONCLAVE_LIVE_INTERVAL", "15")), 0.25)
    send_lock = asyncio.Lock()
    wake = asyncio.Event()
    initial_sent = asyncio.Event()
    stop_flag = asyncio.Event()
    client_id = uuid.uuid4().hex[:16]
    close_tasks: set[asyncio.Task] = set()

    def _close_async(code: int) -> None:
        if stop_flag.is_set():
            return
        stop_flag.set()
        wake.set()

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

    async def send_safe(payload: dict) -> bool:
        async with send_lock:
            try:
                await ws.send_json(payload)
                return True
            except (WebSocketDisconnect, RuntimeError):
                stop_flag.set()
                return False

    async def _register_presence() -> list[dict]:
        try:
            pr_res = await svc.core(
                "POST",
                f"/v1/spaces/{space_id}/presence",
                json={"principal_id": user, "online": True, "client_id": client_id},
            )
            if isinstance(pr_res, dict) and isinstance(pr_res.get("viewers"), list):
                return pr_res["viewers"]
        except (Upstream, httpx.HTTPError, OSError):
            pass
        return []

    async def sync_snapshot(*, force_files: bool = False, initial: bool = False) -> bool:
        nonlocal approvals, files_sig, memories_sig, last_presence
        # H-1: Re-check JWT expiry AND Entra group cache/entry gate on every sync tick (not just at connect).
        if not initial and not await _recheck_auth():
            return False
        if ws_token_exp is not None and time.time() >= ws_token_exp + auth().entra_clock_skew:
            stop_flag.set()
            try:
                await ws.close(code=4401)
            except RuntimeError:
                pass
            return False
        try:
            if initial:
                pr_viewers, msgs, mine, arts, mems = await asyncio.gather(
                    _register_presence(),
                    svc.core("GET", f"/v1/spaces/{space_id}/messages", params={"viewer": user, "limit": 100}),
                    svc.core("GET", "/v1/approvals", params={"principal_id": user}),
                    svc.core("GET", f"/v1/spaces/{space_id}/artifacts", params={"viewer": user}),
                    svc.core("GET", f"/v1/spaces/{space_id}/memories", params={"viewer": user}),
                )
                if pr_viewers:
                    last_presence = pr_viewers
            else:
                msgs, mine, arts, mems = await asyncio.gather(
                    svc.core("GET", f"/v1/spaces/{space_id}/messages", params={"viewer": user, "limit": 100}),
                    svc.core("GET", "/v1/approvals", params={"principal_id": user}),
                    svc.core("GET", f"/v1/spaces/{space_id}/artifacts", params={"viewer": user}),
                    svc.core("GET", f"/v1/spaces/{space_id}/memories", params={"viewer": user}),
                )
        except Upstream as exc:
            if exc.status in (403, 404):
                stop_flag.set()
                try:
                    await ws.close(code=4403)
                except RuntimeError:
                    pass
                return False
            # M8: Transient 5xx from core must NOT permanently kill the socket or close with 4403!
            if initial:
                initial_sent.set()
            return True
        except (httpx.HTTPError, OSError):
            # M8: Transient network/timeout error must NOT kill the sync loop!
            if initial:
                initial_sent.set()
            return True
        fresh = [
            m
            for m in msgs
            if seen.get(m["message_id"]) != (m.get("reply_count", 0), m.get("last_reply_at"))
        ]
        for m in fresh:
            seen[m["message_id"]] = (m.get("reply_count", 0), m.get("last_reply_at"))
        # The person's approvals come for every room; this page shows one.
        mine = [a for a in mine if a.get("space_id") in (None, space_id)]
        pending = {a["approval_id"] for a in mine}
        cur_files = tuple(a["artifact_id"] for a in arts)
        cur_mems = tuple(m["memory_id"] for m in mems)
        if initial or fresh or pending != approvals or cur_files != files_sig or cur_mems != memories_sig or force_files:
            approvals = pending
            files_sig = cur_files
            memories_sig = cur_mems
            payload: dict = {"messages": fresh, "approvals": mine, "files": arts, "memories": mems}
            if initial and last_presence:
                payload["presence"] = last_presence
            ok = await send_safe(payload)
            if initial:
                initial_sent.set()
            return ok
        if initial:
            initial_sent.set()
        return True

    async def sse_relay() -> None:
        nonlocal last_presence, last_typing
        try:
            while not stop_flag.is_set():
                try:
                    async for ev in svc.core_sse(
                        f"/v1/spaces/{space_id}/live-stream", params={"viewer": user}, on_open=wake.set
                    ):
                        if stop_flag.is_set():
                            return
                        if ws_token_exp is not None and time.time() >= ws_token_exp + auth().entra_clock_skew:
                            stop_flag.set()
                            try:
                                await ws.close(code=4401)
                            except RuntimeError:
                                pass
                            return
                        await initial_sent.wait()
                        if stop_flag.is_set():
                            return
                        etype = ev.get("type")
                        if etype == "revoked":
                            stop_flag.set()
                            try:
                                await ws.close(code=4403)
                            except RuntimeError:
                                pass
                            return
                        if etype == "stream":
                            if not await send_safe({"stream": ev}):
                                return
                            if ev.get("status") in ("waiting", "done", "failed"):
                                wake.set()  # a step that waits has just put an approval in the room
                        elif etype == "presence":
                            viewers = ev.get("viewers") or []
                            if viewers != last_presence:
                                last_presence = viewers
                                if not await send_safe({"presence": viewers}):
                                    return
                        elif etype == "typing":
                            typers = ev.get("typers") or []
                            if typers != last_typing:
                                last_typing = typers
                                if not await send_safe({"typing": typers}):
                                    return
                        elif etype == "space_event":
                            kind = ev.get("kind")
                            if kind in ("grid", "file_text", "epoch") and not await send_safe(
                                {"space_event": {"kind": kind, "epoch": ev.get("epoch")}}
                            ):
                                return
                            wake.set()
                            if kind in ("comment", "review") and not await send_safe({"event": kind}):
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

    async def sync_loop() -> None:
        try:
            if not await sync_snapshot(initial=True):
                return
            while not stop_flag.is_set():
                wait = interval
                if ws_sess.verified is not None:
                    wait = min(wait, max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 30.0)))
                if ws_token_exp is not None:  # the next look also closes the page when the sign-in has run out
                    wait = max(0.05, min(wait, ws_token_exp + auth().entra_clock_skew - time.time()))
                try:
                    await asyncio.wait_for(wake.wait(), timeout=wait)
                except TimeoutError:
                    pass
                wake.clear()
                if stop_flag.is_set():
                    return
                if not await sync_snapshot():
                    return
        except asyncio.CancelledError:
            return

    async def presence_heartbeat() -> None:
        try:
            while not stop_flag.is_set():
                await asyncio.sleep(15.0)
                if stop_flag.is_set():
                    return
                try:
                    await svc.core(
                        "POST",
                        f"/v1/spaces/{space_id}/presence",
                        json={"principal_id": user, "online": True, "client_id": client_id},
                    )
                except (Upstream, httpx.HTTPError, OSError):
                    pass
        except asyncio.CancelledError:
            return

    relay_task = asyncio.create_task(sse_relay())
    sync_task = asyncio.create_task(sync_loop())
    hb_task = asyncio.create_task(presence_heartbeat())
    stop_waiter = asyncio.create_task(stop_flag.wait())
    recv_task: asyncio.Task | None = None
    typing_active = False
    typing_thread: str | None = None
    last_typing_true = 0.0
    last_typing_false = 0.0
    try:
        while not stop_flag.is_set():
            recv_task = asyncio.create_task(ws.receive())
            done, _ = await asyncio.wait({recv_task, stop_waiter}, return_when=asyncio.FIRST_COMPLETED)
            if recv_task in done:
                if recv_task.cancelled():
                    break
                exc = recv_task.exception()
                if exc is not None:
                    if isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError, RuntimeError)):
                        break
                    raise exc
                msg = recv_task.result()
                recv_task = None
                if msg.get("type") == "websocket.disconnect":
                    break
                raw_txt = msg.get("text")
                if raw_txt and len(raw_txt) <= 256:
                    try:
                        frame = json.loads(raw_txt)
                    except json.JSONDecodeError:
                        frame = None
                    if isinstance(frame, dict) and frame.get("type") == "ping":
                        await send_safe({"pong": True})  # a page that was away asks whether this connection still works
                    if isinstance(frame, dict) and frame.get("type") == "typing":
                        is_typing = bool(frame.get("typing"))
                        raw_thread = frame.get("thread_root_id")
                        thread_id = raw_thread if isinstance(raw_thread, str) and 0 < len(raw_thread) <= 120 else None
                        now = time.monotonic()
                        switched_thread = is_typing and thread_id != typing_thread
                        # Pass2-LOW (M11): Rate-limit BOTH state transitions (min 0.5s between True starts or False stops)
                        # and True heartbeats (1.5s) so alternating True/False frames cannot flood core!
                        should_send = (
                            (
                                ((not typing_active or switched_thread) and now - last_typing_true >= 0.5)
                                or now - last_typing_true >= 1.5
                            )
                            if is_typing
                            else (typing_active and now - last_typing_false >= 0.5)
                        )
                        if should_send:
                            typing_active = is_typing
                            typing_thread = thread_id if is_typing else None
                            if is_typing:
                                last_typing_true = now
                            else:
                                last_typing_false = now
                            typing_payload: dict = {"principal_id": user, "typing": is_typing}
                            if thread_id:
                                typing_payload["thread_root_id"] = thread_id
                            try:
                                await svc.core(
                                    "POST",
                                    f"/v1/spaces/{space_id}/typing",
                                    json=typing_payload,
                                )
                            except (Upstream, httpx.HTTPError, OSError):
                                pass
            else:
                recv_task.cancel()
                await asyncio.gather(recv_task, return_exceptions=True)
                recv_task = None
                break
    except (WebSocketDisconnect, asyncio.CancelledError):
        pass
    finally:
        unreg_live()
        stop_flag.set()
        wake.set()
        initial_sent.set()
        tasks: list[asyncio.Task] = [relay_task, sync_task, hb_task, stop_waiter, *close_tasks]
        if recv_task is not None and not recv_task.done():
            tasks.append(recv_task)
        for t in tasks:
            t.cancel()
        try:
            await asyncio.gather(*tasks, return_exceptions=True)
        except asyncio.CancelledError:
            pass
        try:
            await asyncio.wait_for(
                svc.core(
                    "POST",
                    f"/v1/spaces/{space_id}/presence",
                    json={"principal_id": user, "online": False, "client_id": client_id},
                ),
                timeout=1.5,
            )
        except Exception as exc:  # noqa: BLE001 - best-effort leave on disconnect
            logging.getLogger("conclave.edge.ws").debug("presence leave skipped: %s", exc)
