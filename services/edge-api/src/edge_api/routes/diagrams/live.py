from __future__ import annotations

import asyncio
from typing import Any

from fastapi import HTTPException, WebSocket

from edge_api.deps import _ART_ID_RE, svc
from edge_api.routes.diagrams.browser_messages import BrowserMessages
from edge_api.routes.diagrams.open_sockets import counted_as_open, has_too_many_open
from edge_api.routes.diagrams.operations import DiagramOperations
from edge_api.routes.diagrams.router import router
from edge_api.routes.diagrams.sign_in_checks import SignInChecks
from edge_api.ws_relay import WsRelay, open_ws_relay


async def _pass_on(event: dict[str, Any], relay: WsRelay, operations: DiagramOperations) -> bool:
    """Send an event from core to the browser, unless this browser caused it. False ends the connection."""
    kind = event.get("type")
    if kind == "live_paused" or (kind == "diagram_snapshot" and event.get("live") is False):
        await relay.send_safe(event)
        await relay.close_now(4409)
        return False
    if kind == "diagram_version":
        operations.follow_version(event.get("artifact_id"))
    elif event.get("sender_client_id") == operations.client_id:
        return True
    return await relay.send_safe(event)


async def _exchange(
    relay: WsRelay, operations: DiagramOperations, sign_in: SignInChecks, tasks: list[asyncio.Task[Any]]
) -> None:
    if not await relay.send_safe({"type": "hello", "client_id": operations.client_id}):
        return
    await operations.send({"op": "join"})
    messages = BrowserMessages(relay, operations, sign_in)
    events = relay.run_sse(lambda: operations.events_path, lambda event: _pass_on(event, relay, operations))
    tasks.append(asyncio.create_task(events))
    tasks.append(asyncio.create_task(sign_in.keep_checking(operations)))
    await relay.run_recv_loop(messages.handle, check_expiry=True, break_on_any_error=True)


@router.websocket("/api/diagrams/{diagram_id}/live")
async def diagram_live(ws: WebSocket, diagram_id: str) -> None:
    """Real-time collaborative diagram WebSocket: live Excalidraw element deltas, cursors, and agent updates."""

    async def _authorize(session) -> dict[str, Any]:
        if not _ART_ID_RE.fullmatch(diagram_id):
            raise HTTPException(404, "diagram not found")
        return await svc.core("GET", f"/v1/diagrams/{diagram_id}", params={"viewer": session.principal_id})

    relay, detail = await open_ws_relay(ws, authorize=_authorize)
    if relay is None:
        return
    if has_too_many_open(relay.user):
        await ws.accept(subprotocol=relay.subprotocol)
        await ws.close(code=4429)
        return
    operations = DiagramOperations(
        relay,
        diagram_id=str(detail.get("diagram_id") or diagram_id),
        series_id=str(detail.get("series_id") or diagram_id),
    )
    sign_in = SignInChecks(relay)
    relay.register_live()
    try:
        await ws.accept(subprotocol=relay.subprotocol)
    except BaseException:
        await relay.cleanup()
        raise
    tasks: list[asyncio.Task[Any]] = []
    try:
        with counted_as_open(relay.user):
            await _exchange(relay, operations, sign_in, tasks)
    finally:
        await relay.cleanup(*tasks)
        await operations.leave()
