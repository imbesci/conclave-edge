"""Shared authenticated WebSocket-over-SSE relay lifecycle for live room, diagram, and user streams."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from fastapi import HTTPException, WebSocket, WebSocketDisconnect

from edge_api.auth.current import auth, ws_user_session
from edge_api.auth.identity import WsAuthSession
from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.middleware.same_site import same_host

_HTTP_TO_WS_CLOSE = {401: 4401, 403: 4403, 404: 4404}


def ws_origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return True
    return same_host(origin, ws.headers.get("host", ""))


def ws_close_code(status_code: int) -> int:
    return _HTTP_TO_WS_CLOSE.get(status_code, 1013)


async def reject_ws(ws: WebSocket, status_code: int) -> None:
    """Accept only the non-sensitive `conclave-v1` subprotocol (NEVER echoing bearer subprotocols)
    before closing so browsers receive exact 4401/4403/4404 close codes instead of opaque 1006."""
    raw_proto = ws.headers.get("sec-websocket-protocol") or ""
    parts = [p.strip() for p in raw_proto.split(",") if p.strip()]
    chosen = "conclave-v1" if "conclave-v1" in parts else None
    await ws.accept(subprotocol=chosen)
    await ws.close(code=ws_close_code(status_code))


class WsRelay:
    """Manages an authenticated WebSocket's send lock, eviction callback, token expiry, SSE relay, and recv loop."""

    def __init__(self, ws: WebSocket, session: WsAuthSession) -> None:
        self.ws = ws
        self.session = session
        self.user = session.principal_id
        self.subprotocol = session.subprotocol
        self.token_exp = session.token_exp
        self.send_lock = asyncio.Lock()
        self.stop_flag = asyncio.Event()
        self._close_tasks: set[asyncio.Task[Any]] = set()
        self._unreg_live: Callable[[], None] | None = None

    def register_live(self, *, on_evict: Callable[[], None] | None = None) -> None:
        def _evict() -> None:
            if on_evict is not None:
                on_evict()
            self.close_async(4403)

        self._unreg_live = auth().register_live_session(self.user, self.session.external_oid, _evict)

    def token_expired(self) -> bool:
        return self.token_exp is not None and time.time() >= self.token_exp + auth().entra_clock_skew

    async def close_now(self, code: int) -> None:
        self.stop_flag.set()
        try:
            await self.ws.close(code=code)
        except RuntimeError:
            pass

    def close_async(self, code: int) -> None:
        if self.stop_flag.is_set():
            return
        self.stop_flag.set()

        async def _do_close() -> None:
            try:
                await self.ws.close(code=code)
            except RuntimeError:
                pass

        task = asyncio.create_task(_do_close())
        self._close_tasks.add(task)
        task.add_done_callback(self._close_tasks.discard)

    async def recheck_auth(self) -> bool:
        try:
            await auth().recheck_ws(self.session, svc.core)
            return True
        except HTTPException as exc:
            await self.close_now(ws_close_code(exc.status_code))
            return False

    async def send_safe(self, payload: dict[str, Any]) -> bool:
        async with self.send_lock:
            try:
                await self.ws.send_json(payload)
                return True
            except (WebSocketDisconnect, RuntimeError):
                self.stop_flag.set()
                return False

    async def run_sse(
        self,
        path_fn: Callable[[], str],
        on_event: Callable[[dict[str, Any]], Awaitable[bool]],
        *,
        params_fn: Callable[[], dict[str, Any]] | None = None,
        on_open: Callable[[], None] | None = None,
        before_event: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        """Stream events from core SSE with automatic reconnect, expiry close (4401), and revocation close (4403)."""
        try:
            while not self.stop_flag.is_set():
                try:
                    params = params_fn() if params_fn is not None else {"viewer": self.user}
                    async for ev in svc.core_sse(path_fn(), params=params, on_open=on_open):
                        if self.stop_flag.is_set():
                            return
                        if self.token_expired():
                            await self.close_now(4401)
                            return
                        if before_event is not None:
                            await before_event()
                            if self.stop_flag.is_set():
                                return
                        if ev.get("type") == "revoked":
                            await self.close_now(4403)
                            return
                        if not await on_event(ev):
                            return
                except Upstream as exc:
                    if exc.status in (403, 404):
                        await self.close_now(4403)
                        return
                    await asyncio.sleep(0.5)
                except (httpx.HTTPError, OSError, RuntimeError):
                    if self.stop_flag.is_set():
                        return
                    await asyncio.sleep(0.5)
        except asyncio.CancelledError:
            return

    async def run_recv_loop(
        self,
        on_message: Callable[[dict[str, Any]], Awaitable[bool | None]] | None = None,
        *,
        check_expiry: bool = False,
        break_on_any_error: bool = False,
    ) -> None:
        """Receive frames until disconnect, stop_flag, or on_message returns False."""
        stop_waiter = asyncio.create_task(self.stop_flag.wait())
        recv_task: asyncio.Task[dict[str, Any]] | None = None
        try:
            while not self.stop_flag.is_set():
                recv_task = asyncio.create_task(self.ws.receive())
                done, _ = await asyncio.wait({recv_task, stop_waiter}, return_when=asyncio.FIRST_COMPLETED)
                if recv_task not in done:
                    recv_task.cancel()
                    await asyncio.gather(recv_task, return_exceptions=True)
                    recv_task = None
                    break
                if recv_task.cancelled():
                    recv_task = None
                    break
                exc = recv_task.exception()
                if exc is not None:
                    recv_task = None
                    if break_on_any_error or isinstance(
                        exc, (WebSocketDisconnect, asyncio.CancelledError, RuntimeError)
                    ):
                        break
                    raise exc
                msg = recv_task.result()
                recv_task = None
                if check_expiry and self.token_expired():
                    await self.close_now(4401)
                    break
                if msg.get("type") == "websocket.disconnect":
                    break
                if on_message is not None and await on_message(msg) is False:
                    break
        except (WebSocketDisconnect, asyncio.CancelledError, RuntimeError):
            pass
        finally:
            pending = [t for t in (stop_waiter, recv_task) if t is not None and not t.done()]
            for t in pending:
                t.cancel()
            if pending:
                try:
                    await asyncio.gather(*pending, return_exceptions=True)
                except asyncio.CancelledError:
                    pass

    async def cleanup(
        self, *tasks: asyncio.Task[Any] | None, on_stop: Callable[[], None] | None = None
    ) -> None:
        if self._unreg_live is not None:
            self._unreg_live()
            self._unreg_live = None
        self.stop_flag.set()
        if on_stop is not None:
            on_stop()
        all_tasks = [t for t in (*tasks, *self._close_tasks) if t is not None and not t.done()]
        for t in all_tasks:
            t.cancel()
        if all_tasks:
            try:
                await asyncio.gather(*all_tasks, return_exceptions=True)
            except asyncio.CancelledError:
                pass


async def open_ws_relay(
    ws: WebSocket,
    *,
    authorize: Callable[[WsAuthSession], Awaitable[Any]] | None = None,
    allow_upstream_5xx: bool = False,
) -> tuple[WsRelay | None, Any]:
    """Verify origin, authenticate via `ws_user_session`, and run optional authorization before accepting."""
    if not ws_origin_ok(ws):
        await ws.close(code=4403)
        return None, None
    auth_result: Any = None
    try:
        sess = await ws_user_session(ws)
        if authorize is not None:
            auth_result = await authorize(sess)
    except HTTPException as exc:
        await reject_ws(ws, exc.status_code)
        return None, None
    except Upstream as exc:
        if allow_upstream_5xx and exc.status not in (401, 403, 404):
            auth_result = None
        else:
            await reject_ws(ws, exc.status)
            return None, None
    return WsRelay(ws, sess), auth_result
