"""Notifications: list, read state, live badges, preferences, push, morning brief, chat linking, and admin channels."""

from __future__ import annotations

import asyncio
import json
import time
from html import escape
from typing import Any, Literal
from urllib.parse import parse_qs

import httpx
from fastapi import APIRouter, HTTPException, Request, WebSocket
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from edge_api.auth.current import auth
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.ws_relay import open_ws_relay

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
    brief_channels: list[Literal["push", "email", "teams"]] | None = Field(default=None, max_length=3)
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


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/notifications",
            user_key="principal_id",
            query={"unread": (bool, False), "category": (str, ""), "before": (str, ""), "limit": (int, 50)},
            query_clamp={"limit": (1, 100)},
            omit_falsy=("category", "before"),
            str_query=True,
        ),
        ProxySpec(
            "POST", "/api/notifications/mark", body=MarkBody, exclude_none=True, user_key="principal_id"
        ),
        ProxySpec("GET", "/api/unread", user_key="principal_id"),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/read-state",
            guard="space",
            body=RoomReadStateBody,
            exclude_none=True,
            user_key="principal_id",
        ),
        ProxySpec("GET", "/api/notification-settings", user_key="principal_id"),
        ProxySpec(
            "PUT",
            "/api/notification-settings",
            body=PreferencesBody,
            exclude_none=True,
            user_key="principal_id",
        ),
        ProxySpec("POST", "/api/push-subscriptions", status_code=201, body=PushBody, user_key="principal_id"),
        ProxySpec("POST", "/api/push-subscriptions/remove", body=PushBody, user_key="principal_id"),
        ProxySpec("GET", "/api/morning-brief", user_key="principal_id"),
        ProxySpec("POST", "/api/chat-accounts/link", body=ChatLinkBody, user_key="principal_id"),
        ProxySpec("POST", "/api/chat-accounts/confirm", body=ChatLinkBody, user_key="principal_id"),
        ProxySpec(
            "POST",
            "/api/chat-accounts/{provider}/unlink",
            path_types={"provider": Literal["teams"]},
            user_key="principal_id",
        ),
        ProxySpec("GET", "/api/notification-channels", guard="platform_reader", user_key="viewer"),
        ProxySpec(
            "PATCH",
            "/api/notification-channels/{channel}",
            path_types={"channel": Literal["push", "email", "teams"]},
            body=ChannelPatchBody,
            exclude_none=True,
            user_key="actor",
        ),
        ProxySpec(
            "PUT", "/api/approval-policies/{policy_id}/outside", body=PolicyOutsideBody, user_key="actor"
        ),
    ],
)


@router.websocket("/api/me/live")
async def me_live(ws: WebSocket) -> None:
    """Authenticated per-person stream for badges, notifications and room read state."""
    relay, initial_unread = await open_ws_relay(
        ws,
        authorize=lambda s: svc.core("GET", "/v1/unread", params={"principal_id": s.principal_id}),
        allow_upstream_5xx=True,
    )
    if relay is None:
        return
    await ws.accept(subprotocol=relay.subprotocol)
    user = relay.user
    relay.register_live()

    if initial_unread is not None and not await relay.send_safe(
        {"type": "changed", "what": ["all"], "unread": initial_unread}
    ):
        await relay.cleanup()
        return

    first_all_skipped = initial_unread is not None

    async def on_sse_event(ev: dict[str, Any]) -> bool:
        nonlocal first_all_skipped
        if ev.get("type") != "changed":
            return True
        what = ev.get("what") or ["all"]
        if first_all_skipped and what == ["all"]:
            first_all_skipped = False
            return True
        first_all_skipped = False
        try:
            unread = await svc.core("GET", "/v1/unread", params={"principal_id": user})
        except Upstream as exc:
            if exc.status in (403, 404):
                await relay.close_now(4403)
                return False
            unread = None
        except (httpx.HTTPError, OSError):
            unread = None
        msg: dict[str, Any] = {"type": "changed", "what": what}
        if unread is not None:
            msg["unread"] = unread
        if "features" in what:
            from edge_api.routes.features import effective_features_for, invalidate_feature_cache

            invalidate_feature_cache()
            try:
                msg["features"] = await effective_features_for(user)
            except (Upstream, httpx.HTTPError, OSError):
                pass
        return await relay.send_safe(msg)

    async def expiry_watcher() -> None:
        if relay.token_exp is None and relay.session.verified is None:
            return
        recheck_every = max(0.5, min(float(auth().entra_sync_cache_ttl or 15.0), 30.0))
        last_recheck = time.monotonic()
        try:
            while not relay.stop_flag.is_set():
                if relay.token_exp is not None:
                    remaining = (relay.token_exp + auth().entra_clock_skew) - time.time()
                    if remaining <= 0:
                        await relay.close_now(4401)
                        return
                else:
                    remaining = recheck_every
                now_m = time.monotonic()
                if relay.session.verified is not None and now_m - last_recheck >= recheck_every:
                    last_recheck = now_m
                    if not await relay.recheck_auth():
                        return
                await asyncio.sleep(min(remaining, 2.0, recheck_every))
        except asyncio.CancelledError:
            return

    relay_task = asyncio.create_task(relay.run_sse(lambda: "/v1/me/live-stream", on_sse_event))
    exp_task = asyncio.create_task(expiry_watcher())
    try:
        await relay.run_recv_loop()
    finally:
        await relay.cleanup(relay_task, exp_task)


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
