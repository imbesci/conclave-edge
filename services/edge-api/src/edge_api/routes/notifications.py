"""Notifications: list, read state, live badges, preferences, push, morning brief, chat linking, and admin channels."""

from __future__ import annotations

import asyncio
import json
import time
from html import escape
from typing import Literal
from urllib.parse import parse_qs

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from ..auth import auth, current_user, ws_user_session
from ..clients import Upstream
from ..deps import _require_platform_reader, _space_for, svc
from .messages_live import _ws_origin_ok

router = APIRouter()

_UNSUB_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


class MarkBody(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=200)
    all: bool = False
    action: Literal["read", "unread", "clear"] = "read"
    approval_id: str | None = Field(default=None, max_length=100)
    link: str | None = Field(default=None, max_length=500)


class RoomReadStateBody(BaseModel):
    message_id: str | None = Field(default=None, max_length=100)
    thread_root_id: str | None = Field(default=None, max_length=100)
    unread: bool = False
    muted: bool | None = None


class PreferencesBody(BaseModel):
    channels: dict[str, dict[str, bool]] | None = None
    time_zone: str | None = Field(default=None, max_length=60)
    only_if_unset: bool = False
    quiet_enabled: bool | None = None
    quiet_start: str | None = Field(default=None, max_length=10)
    quiet_end: str | None = Field(default=None, max_length=10)
    urgent_in_quiet: bool | None = None
    brief_enabled: bool | None = None
    brief_time: str | None = Field(default=None, max_length=10)
    brief_days: list[int] | None = Field(default=None, max_length=7)
    brief_channels: list[Literal["push", "email", "slack", "teams"]] | None = Field(default=None, max_length=4)
    brief_when_empty: Literal["short", "none"] | None = None


class PushBody(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    p256dh: str = Field(default="", max_length=200)
    auth: str = Field(default="", max_length=100)
    device: str = Field(default="", max_length=80)


class ChatLinkBody(BaseModel):
    token: str = Field(min_length=20, max_length=100)


class ChannelPatchBody(BaseModel):
    enabled: bool | None = None
    allow_body: bool | None = None
    allow_decisions: bool | None = None


class PolicyOutsideBody(BaseModel):
    allowed: bool


# ------------------------------------------------------------------ notifications & read state


@router.get("/api/notifications")
async def list_notifications(
    unread: bool = False,
    category: str = "",
    before: str = "",
    limit: int = 50,
    user: str = Depends(current_user),
) -> dict:
    params: dict[str, str] = {
        "principal_id": user,
        "unread": "true" if unread else "false",
        "limit": str(max(1, min(limit, 100))),
    }
    if category:
        params["category"] = category
    if before:
        params["before"] = before
    return await svc.core("GET", "/v1/notifications", params=params)


@router.post("/api/notifications/mark")
async def mark_notifications(body: MarkBody, user: str = Depends(current_user)) -> dict:
    payload = body.model_dump(exclude_none=True)
    payload["principal_id"] = user
    return await svc.core("POST", "/v1/notifications/mark", json=payload)


@router.get("/api/unread")
async def unread_summary(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/unread", params={"principal_id": user})


@router.post("/api/spaces/{space_id}/read-state")
async def set_room_read_state(
    space_id: str, body: RoomReadStateBody, user: str = Depends(current_user)
) -> dict:
    await _space_for(space_id, user)
    payload = body.model_dump(exclude_none=True)
    payload["principal_id"] = user
    return await svc.core("POST", f"/v1/spaces/{space_id}/read-state", json=payload)


# ------------------------------------------------------------------ live per-person stream


@router.websocket("/api/me/live")
async def me_live(ws: WebSocket) -> None:
    """Authenticated per-person stream for badges, notifications and room read state.

    Follows the same origin, subprotocol auth, Entra token expiry, revocation and reconnection
    contract as ``/api/spaces/{space_id}/live``.
    """
    if not _ws_origin_ok(ws):
        await ws.close(code=4403)
        return
    try:
        ws_sess = await ws_user_session(ws)
        user, ws_subproto, ws_token_exp = ws_sess.principal_id, ws_sess.subprotocol, ws_sess.token_exp
        initial_unread = await svc.core("GET", "/v1/unread", params={"principal_id": user})
    except HTTPException as exc:
        raw_proto = ws.headers.get("sec-websocket-protocol") or ""
        parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
        chosen = "conclave-v1" if "conclave-v1" in parts else None
        await ws.accept(subprotocol=chosen)
        code = {401: 4401, 403: 4403, 404: 4404}.get(exc.status_code, 1013)
        await ws.close(code=code)
        return
    except Upstream as exc:
        if exc.status in (401, 403, 404):
            raw_proto = ws.headers.get("sec-websocket-protocol") or ""
            parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
            chosen = "conclave-v1" if "conclave-v1" in parts else None
            await ws.accept(subprotocol=chosen)
            code = {401: 4401, 403: 4403, 404: 4404}[exc.status]
            await ws.close(code=code)
            return
        initial_unread = None

    await ws.accept(subprotocol=ws_subproto)
    send_lock = asyncio.Lock()
    stop_flag = asyncio.Event()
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

    async def send_safe(payload: dict) -> bool:
        async with send_lock:
            try:
                await ws.send_json(payload)
                return True
            except (WebSocketDisconnect, RuntimeError):
                stop_flag.set()
                return False

    def token_expired() -> bool:
        return ws_token_exp is not None and time.time() >= ws_token_exp + auth().entra_clock_skew

    if initial_unread is not None and not await send_safe(
        {"type": "changed", "what": ["all"], "unread": initial_unread}
    ):
        return

    async def sse_relay() -> None:
        first_all_skipped = initial_unread is not None
        try:
            while not stop_flag.is_set():
                try:
                    async for ev in svc.core_sse("/v1/me/live-stream", params={"viewer": user}):
                        if stop_flag.is_set():
                            return
                        if token_expired():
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
                        if etype == "changed":
                            what = ev.get("what") or ["all"]
                            if first_all_skipped and what == ["all"]:
                                first_all_skipped = False
                                continue
                            first_all_skipped = False
                            try:
                                unread = await svc.core("GET", "/v1/unread", params={"principal_id": user})
                            except Upstream as exc:
                                if exc.status in (403, 404):
                                    stop_flag.set()
                                    try:
                                        await ws.close(code=4403)
                                    except RuntimeError:
                                        pass
                                    return
                                unread = None
                            except (httpx.HTTPError, OSError):
                                unread = None
                            msg: dict = {"type": "changed", "what": what}
                            if unread is not None:
                                msg["unread"] = unread
                            if "features" in what:
                                from .features import effective_features_for, invalidate_feature_cache

                                invalidate_feature_cache()
                                try:
                                    msg["features"] = await effective_features_for(user)
                                except (Upstream, httpx.HTTPError, OSError):
                                    pass
                            if not await send_safe(msg):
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

    async def expiry_watcher() -> None:
        if ws_token_exp is None and ws_sess.verified is None:
            return
        recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 30.0))
        last_recheck = time.monotonic()
        try:
            while not stop_flag.is_set():
                if ws_token_exp is not None:
                    remaining = (ws_token_exp + auth().entra_clock_skew) - time.time()
                    if remaining <= 0:
                        stop_flag.set()
                        try:
                            await ws.close(code=4401)
                        except RuntimeError:
                            pass
                        return
                else:
                    remaining = recheck_every
                # H-1: Periodically re-check Entra group cache/entry gate on open /api/me/live sockets.
                now_m = time.monotonic()
                if ws_sess.verified is not None and now_m - last_recheck >= recheck_every:
                    last_recheck = now_m
                    try:
                        await auth().recheck_ws(ws_sess, svc.core)
                    except HTTPException as exc:
                        code = {401: 4401, 403: 4403, 404: 4404}.get(exc.status_code, 1013)
                        stop_flag.set()
                        try:
                            await ws.close(code=code)
                        except RuntimeError:
                            pass
                        return
                await asyncio.sleep(min(remaining, 2.0, recheck_every))
        except asyncio.CancelledError:
            return

    relay_task = asyncio.create_task(sse_relay())
    exp_task = asyncio.create_task(expiry_watcher())
    stop_waiter = asyncio.create_task(stop_flag.wait())
    recv_task: asyncio.Task | None = None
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
        tasks: list[asyncio.Task] = [relay_task, exp_task, stop_waiter, *close_tasks]
        if recv_task is not None and not recv_task.done():
            tasks.append(recv_task)
        for t in tasks:
            t.cancel()
        try:
            await asyncio.gather(*tasks, return_exceptions=True)
        except asyncio.CancelledError:
            pass


# ------------------------------------------------------------------ preferences, push & brief


@router.get("/api/notification-settings")
async def get_notification_settings(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/notification-settings", params={"principal_id": user})


@router.put("/api/notification-settings")
async def put_notification_settings(body: PreferencesBody, user: str = Depends(current_user)) -> dict:
    payload = body.model_dump(exclude_none=True)
    payload["principal_id"] = user
    return await svc.core("PUT", "/v1/notification-settings", json=payload)


@router.post("/api/push-subscriptions", status_code=201)
async def add_push_subscription(body: PushBody, user: str = Depends(current_user)) -> dict:
    payload = body.model_dump()
    payload["principal_id"] = user
    return await svc.core("POST", "/v1/push-subscriptions", json=payload)


@router.post("/api/push-subscriptions/remove")
async def remove_push_subscription(body: PushBody, user: str = Depends(current_user)) -> dict:
    payload = body.model_dump()
    payload["principal_id"] = user
    return await svc.core("POST", "/v1/push-subscriptions/remove", json=payload)


@router.get("/api/morning-brief")
async def morning_brief(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/morning-brief", params={"principal_id": user})


# ------------------------------------------------------------------ one-click email unsubscribe (no sign-in)


def _unsub_page(title: str, body_html: str, status_code: int = 200) -> HTMLResponse:
    html = (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>{escape(title)} — Conclave</title>"
        "<style>body{margin:0;padding:40px 20px;font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;"
        "background:#fafafa;color:#18181b}main{max-width:440px;margin:0 auto;background:#fff;"
        "border:1px solid #e4e4e7;border-radius:10px;padding:24px}h1{font-size:18px;margin:0 0 10px}"
        "p{margin:0 0 16px;color:#3f3f46}button{background:#2563eb;color:#fff;border:0;border-radius:7px;"
        "padding:10px 16px;font:inherit;font-weight:500;cursor:pointer}a{color:#1d4ed8}</style>"
        f"</head><body><main><h1>{escape(title)}</h1>{body_html}</main></body></html>"
    )
    return HTMLResponse(html, status_code=status_code, headers=_UNSUB_HEADERS)


@router.get("/api/notifications/unsubscribe", response_class=HTMLResponse)
async def unsubscribe_confirm(t: str = "") -> HTMLResponse:
    """Confirm page for people who click the link in an email (GET never mutates, so mail scanners can't trigger it)."""
    token = t.strip()
    if len(token) < 20 or len(token) > 100:
        return _unsub_page(
            "Invalid link",
            "<p>This unsubscribe link is missing or incomplete.</p><p><a href='/notifications/settings'>Open notification settings</a></p>",
            status_code=400,
        )
    return _unsub_page(
        "Unsubscribe from Conclave emails",
        "<p>Click below to stop these emails. You can turn them back on any time in your notification settings.</p>"
        "<form method='post' action='/api/notifications/unsubscribe'>"
        f"<input type='hidden' name='t' value='{escape(token, quote=True)}'>"
        "<button type='submit'>Confirm unsubscribe</button></form>",
    )


@router.post("/api/notifications/unsubscribe")
async def unsubscribe_post(request: Request, t: str = ""):
    """RFC 8058 one-click email unsubscribe (POST with query ``?t=``, form body, or JSON)."""
    token = t.strip()
    if not token:
        raw = await request.body()
        ct = (request.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
        if ct == "application/json":
            try:
                data = json.loads(raw)
                if isinstance(data, dict):
                    token = str(data.get("token") or data.get("t") or "").strip()
            except ValueError:
                token = ""
        else:
            parsed = parse_qs(raw.decode("utf-8", errors="ignore"))
            token = (parsed.get("t") or parsed.get("token") or [""])[0].strip()
    if len(token) < 20 or len(token) > 100:
        raise HTTPException(400, "invalid unsubscribe token")
    res = await svc.core("POST", "/v1/notifications/unsubscribe", json={"token": token})
    accept = (request.headers.get("accept") or "").lower()
    if "text/html" in accept and "application/json" not in accept:
        what = res.get("what")
        msg = (
            "You will no longer receive the morning brief by email."
            if what == "brief"
            else "You will no longer receive notification emails from Conclave."
        )
        return _unsub_page(
            "Unsubscribed",
            f"<p>{escape(msg)}</p><p><a href='/notifications/settings'>Manage notification settings</a></p>",
        )
    return JSONResponse(res, headers=_UNSUB_HEADERS)


# ------------------------------------------------------------------ chat account linking


@router.post("/api/chat-accounts/link")
async def open_chat_link(body: ChatLinkBody, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/chat-accounts/link", json={"principal_id": user, "token": body.token})


@router.post("/api/chat-accounts/confirm")
async def confirm_chat_link(body: ChatLinkBody, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/chat-accounts/confirm", json={"principal_id": user, "token": body.token})


@router.post("/api/chat-accounts/{provider}/unlink")
async def unlink_chat_account(
    provider: Literal["slack", "teams"], user: str = Depends(current_user)
) -> dict:
    return await svc.core("POST", f"/v1/chat-accounts/{provider}/unlink", json={"principal_id": user})


# ------------------------------------------------------------------ admin channel settings


@router.get("/api/notification-channels")
async def list_notification_channels(user: str = Depends(current_user)) -> dict:
    await _require_platform_reader(user)
    return await svc.core("GET", "/v1/notification-channels", params={"viewer": user})


@router.patch("/api/notification-channels/{channel}")
async def patch_notification_channel(
    channel: Literal["push", "email", "slack", "teams"],
    body: ChannelPatchBody,
    user: str = Depends(current_user),
) -> dict:
    payload = body.model_dump(exclude_none=True)
    payload["actor"] = user
    return await svc.core("PATCH", f"/v1/notification-channels/{channel}", json=payload)


@router.put("/api/approval-policies/{policy_id}/outside")
async def set_policy_outside(
    policy_id: str, body: PolicyOutsideBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "PUT",
        f"/v1/approval-policies/{policy_id}/outside",
        json={"actor": user, "allowed": body.allowed},
    )
