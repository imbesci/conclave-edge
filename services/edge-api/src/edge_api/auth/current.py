from __future__ import annotations

from typing import Any

from fastapi import HTTPException, Request, WebSocket

from edge_api.auth.identity import WsAuthSession
from edge_api.auth.service import Auth

_auth: Auth | None = None


_core_call_fn: Any = None


def bind_core_call(fn) -> None:
    global _core_call_fn
    _core_call_fn = fn


def reset_auth() -> None:
    global _auth
    if _auth is not None:
        _auth.close()
    _auth = None


def auth() -> Auth:
    global _auth
    if _auth is None:
        _auth = Auth()
    return _auth


def _get_core_call():
    if _core_call_fn is not None:
        return _core_call_fn
    from edge_api.clients.services import Services

    return Services().core


async def current_user(request: Request) -> str:
    """Authenticate an HTTP request once and memoize BOTH success and failure on ``request.state`` (M-5)."""
    state = getattr(request, "state", None)
    if state is not None and getattr(state, "_conclave_auth_done", False):
        err = getattr(state, "_conclave_auth_error", None)
        if err is not None:
            raise err
        return str(state._conclave_auth_user)
    try:
        pid, _, _ = await auth().authenticate(
            request.headers, request.query_params, _get_core_call(), is_websocket=False
        )
    except HTTPException as exc:
        if state is not None:
            state._conclave_auth_done = True
            state._conclave_auth_error = exc
        raise
    if state is not None:
        state._conclave_auth_done = True
        state._conclave_auth_error = None
        state._conclave_auth_user = pid
    return pid


async def ws_user_session(ws: WebSocket) -> WsAuthSession:
    return await auth().authenticate_session(ws.headers, ws.query_params, _get_core_call(), is_websocket=True)


async def ws_user(ws: WebSocket) -> tuple[str, str | None, int | None]:
    sess = await ws_user_session(ws)
    return sess.principal_id, sess.subprotocol, sess.token_exp
