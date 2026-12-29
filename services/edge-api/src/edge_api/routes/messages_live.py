"""Messages, cross-room sharing, and live WebSocket / SSE relay with presence & typing."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import random
import time
import uuid
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, Query, WebSocket
from pydantic import BaseModel, Field

from ..auth import auth, current_user
from ..clients import Upstream
from ..deps import _space_for, svc
from ..proxy import ProxySpec, register_proxy_routes
from ..ws_relay import open_ws_relay, ws_origin_ok

router = APIRouter()
_ws_origin_ok = ws_origin_ok


class Post(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    thread_root_id: str | None = None


class ShareBody(BaseModel):
    target_space_id: str


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages",
            guard="space",
            user_key="viewer",
            query={"thread_root_id": (str | None, None)},
            omit_falsy=("thread_root_id",),
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages/page",
            guard="space",
            user_key="viewer",
            query={
                "before": (Annotated[str | None, Query(max_length=200)], None),
                "after": (Annotated[str | None, Query(max_length=200)], None),
                "around": (Annotated[str | None, Query(max_length=120)], None),
                "thread_root_id": (Annotated[str | None, Query(max_length=120)], None),
                "limit": (Annotated[int, Query(ge=1, le=200)], 60),
            },
        ),
        ProxySpec(
            "POST",
            "/api/messages/{message_id}/share",
            body=ShareBody,
            space_in_body="target_space_id",
            user_key="shared_by",
        ),
    ],
)


@router.post("/api/spaces/{space_id}/messages", status_code=201)
async def post(space_id: str, body: Post, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    return await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=payload)


# Everything that changes in a room is told by its live stream. The room is read again this often in case something wasn't.
SNAPSHOT_SECONDS = 120.0
RETRY_SECONDS = 5.0  # after a reading that failed
PRESENCE_SECONDS = 60.0
OLD_PRESENCE_SECONDS = 15.0  # for a core that doesn't say it goes by the above, as during an update
# Told for the list of rooms: they change nothing that a room's page gets from here.
_NOT_FOR_ROOM = frozenset({"run", "room"})


def _state_of(message: dict) -> tuple:
    """What can change about a message that is already there: its replies, whether its question is still open, and whom its
    approval waits for."""
    changes = {"question": "status", "approval": "waiting_for"}.get(message.get("kind") or "")
    return (message.get("reply_count", 0), message.get("last_reply_at"), (message.get("body") or {}).get(changes) if changes else None)


def _memories_sig(mems: list[dict]) -> tuple[tuple, ...]:
    """Signature detecting in-place edits, authority upgrades, or status changes (not just ID set)."""
    return tuple(
        (
            m.get("memory_id", ""),
            m.get("version"),
            m.get("body_sha256"),
            m.get("authority"),
            m.get("status"),
            m.get("agent_visible"),
        )
        for m in mems
    )


@router.websocket("/api/spaces/{space_id}/live")
async def live(ws: WebSocket, space_id: str) -> None:
    """Real-time room stream: sub-50ms token & tool-activity deltas plus immediate message/file/approval updates."""
    relay, _ = await open_ws_relay(ws, authorize=lambda s: _space_for(space_id, s.principal_id))
    if relay is None:
        return
    await ws.accept(subprotocol=relay.subprotocol)
    user = relay.user
    seen: dict[str, tuple] = {}
    approvals: set[str] = set()
    files_sig: tuple[str, ...] = ()
    memories_sig: tuple[tuple, ...] = ()
    last_presence: list[dict] = []
    last_typing: list[dict] = []
    interval = max(float(os.environ.get("CONCLAVE_LIVE_INTERVAL") or SNAPSHOT_SECONDS), 0.25)
    interval *= random.uniform(0.8, 1.2)  # pages opened together don't go on reading together
    next_read = 0.0
    beat = OLD_PRESENCE_SECONDS
    wake = asyncio.Event()
    initial_sent = asyncio.Event()
    client_id = uuid.uuid4().hex[:16]
    relay.register_live(on_evict=wake.set)

    async def _register_presence() -> list[dict]:
        nonlocal beat
        try:
            pr_res = await svc.core(
                "POST",
                f"/v1/spaces/{space_id}/presence",
                json={"principal_id": user, "online": True, "client_id": client_id, "every_seconds": PRESENCE_SECONDS},
            )
            beat = OLD_PRESENCE_SECONDS
            if isinstance(pr_res, dict) and pr_res.get("every_seconds") == PRESENCE_SECONDS:
                beat = PRESENCE_SECONDS
            if isinstance(pr_res, dict) and isinstance(pr_res.get("viewers"), list):
                return pr_res["viewers"]
        except (Upstream, httpx.HTTPError, OSError):
            pass
        return []

    async def sync_snapshot(*, force_files: bool = False, initial: bool = False) -> bool:
        nonlocal approvals, files_sig, memories_sig, last_presence, next_read
        next_read = time.monotonic() + min(interval, RETRY_SECONDS)
        if relay.token_expired():
            await relay.close_now(4401)
            return False
        try:
            calls: list[Any] = [
                svc.core("GET", f"/v1/spaces/{space_id}/messages", params={"viewer": user, "limit": 100}),
                svc.core("GET", "/v1/approvals", params={"principal_id": user}),
                svc.core("GET", f"/v1/spaces/{space_id}/artifacts", params={"viewer": user}),
                svc.core("GET", f"/v1/spaces/{space_id}/memories", params={"viewer": user}),
            ]
            if initial:
                pr_viewers, msgs, mine, arts, mems = await asyncio.gather(_register_presence(), *calls)
                if pr_viewers:
                    last_presence = pr_viewers
            else:
                msgs, mine, arts, mems = await asyncio.gather(*calls)
        except Upstream as exc:
            if exc.status in (403, 404):
                await relay.close_now(4403)
                return False
            if initial:
                initial_sent.set()
            return True
        except (httpx.HTTPError, OSError):
            if initial:
                initial_sent.set()
            return True

        next_read += interval - min(interval, RETRY_SECONDS)
        fresh = [m for m in msgs if seen.get(m["message_id"]) != _state_of(m)]
        for m in fresh:
            seen[m["message_id"]] = _state_of(m)
        mine = [a for a in mine if a.get("space_id") in (None, space_id)]
        pending = {a["approval_id"] for a in mine}
        cur_files = tuple(a["artifact_id"] for a in arts)
        cur_mems = _memories_sig(mems)
        if initial or fresh or pending != approvals or cur_files != files_sig or cur_mems != memories_sig or force_files:
            approvals, files_sig, memories_sig = pending, cur_files, cur_mems
            payload: dict = {"messages": fresh, "approvals": mine, "files": arts, "memories": mems}
            if initial and last_presence:
                payload["presence"] = last_presence
            ok = await relay.send_safe(payload)
            if initial:
                initial_sent.set()
            return ok
        if initial:
            initial_sent.set()
        return True

    async def on_sse_event(ev: dict[str, Any]) -> bool:
        nonlocal last_presence, last_typing
        etype = ev.get("type")
        if etype == "stream":
            if not await relay.send_safe({"stream": ev}):
                return False
            # "clear" also ends a run, and with it the question it may have been waiting on.
            if ev.get("status") in ("waiting", "done", "failed") or ev.get("kind") == "clear":
                wake.set()
        elif etype == "presence":
            viewers = ev.get("viewers") or []
            if viewers != last_presence:
                last_presence = viewers
                if not await relay.send_safe({"presence": viewers}):
                    return False
        elif etype == "typing":
            typers = ev.get("typers") or []
            if typers != last_typing:
                last_typing = typers
                if not await relay.send_safe({"typing": typers}):
                    return False
        elif etype == "space_event":
            kind = ev.get("kind")
            if kind in _NOT_FOR_ROOM:
                return True
            if kind == "renamed":
                return await relay.send_safe(
                    {"space_event": {"kind": "renamed", "epoch": ev.get("epoch")}}
                )
            if kind in ("grid", "file_text", "epoch", "question") and not await relay.send_safe(
                {"space_event": {"kind": kind, "epoch": ev.get("epoch")}}
            ):
                return False
            wake.set()
            if kind in ("comment", "review") and not await relay.send_safe({"event": kind}):
                return False
        return True

    async def sync_loop() -> None:
        try:
            if not await sync_snapshot(initial=True):
                return
            recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 30.0))
            while not relay.stop_flag.is_set():
                wait = max(0.05, next_read - time.monotonic())
                if relay.session.verified is not None:
                    wait = min(wait, recheck_every)
                if relay.token_exp is not None:
                    wait = max(0.05, min(wait, relay.token_exp + auth().entra_clock_skew - time.time()))
                try:
                    await asyncio.wait_for(wake.wait(), timeout=wait)
                except TimeoutError:
                    pass
                told = wake.is_set()
                wake.clear()
                if relay.stop_flag.is_set() or not await relay.recheck_auth():
                    return
                if relay.token_expired():
                    await relay.close_now(4401)
                    return
                if (told or time.monotonic() >= next_read) and not await sync_snapshot():
                    return
        except asyncio.CancelledError:
            return

    async def presence_heartbeat() -> None:
        try:
            while not relay.stop_flag.is_set():
                await asyncio.sleep(beat * random.uniform(0.8, 1.0))
                if relay.stop_flag.is_set():
                    return
                await _register_presence()
        except asyncio.CancelledError:
            return

    typing_active = False
    typing_thread: str | None = None
    last_typing_true = 0.0
    last_typing_false = 0.0

    async def on_client_msg(msg: dict[str, Any]) -> bool:
        nonlocal typing_active, typing_thread, last_typing_true, last_typing_false
        raw_txt = msg.get("text")
        if not raw_txt or len(raw_txt) > 256:
            return True
        try:
            frame = json.loads(raw_txt)
        except json.JSONDecodeError:
            return True
        if not isinstance(frame, dict):
            return True
        if frame.get("type") == "ping":
            await relay.send_safe({"pong": True})
        if frame.get("type") == "typing":
            is_typing = bool(frame.get("typing"))
            raw_thread = frame.get("thread_root_id")
            thread_id = raw_thread if isinstance(raw_thread, str) and 0 < len(raw_thread) <= 120 else None
            now = time.monotonic()
            switched_thread = is_typing and thread_id != typing_thread
            should_send = (
                (((not typing_active or switched_thread) and now - last_typing_true >= 0.5) or now - last_typing_true >= 1.5)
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
                    await svc.core("POST", f"/v1/spaces/{space_id}/typing", json=typing_payload)
                except (Upstream, httpx.HTTPError, OSError):
                    pass
        return True

    relay_task = asyncio.create_task(
        relay.run_sse(
            lambda: f"/v1/spaces/{space_id}/live-stream",
            on_sse_event,
            on_open=wake.set,
            before_event=initial_sent.wait,
        )
    )
    sync_task = asyncio.create_task(sync_loop())
    hb_task = asyncio.create_task(presence_heartbeat())
    try:
        await relay.run_recv_loop(on_client_msg)
    finally:
        await relay.cleanup(relay_task, sync_task, hb_task, on_stop=lambda: (wake.set(), initial_sent.set()))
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
