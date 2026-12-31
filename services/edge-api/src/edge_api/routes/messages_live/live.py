from __future__ import annotations

import asyncio

from fastapi import WebSocket

from edge_api.deps import _space_for
from edge_api.routes.messages_live.events import RoomEvents
from edge_api.routes.messages_live.presence import RoomPresence
from edge_api.routes.messages_live.refreshing import RoomRefresher, full_read_interval
from edge_api.routes.messages_live.router import router
from edge_api.routes.messages_live.snapshots import RoomSnapshots
from edge_api.routes.messages_live.typing_reports import TypingReports
from edge_api.ws_relay import open_ws_relay


@router.websocket("/api/spaces/{space_id}/live")
async def live(ws: WebSocket, space_id: str) -> None:
    """Real-time room stream: sub-50ms token & tool-activity deltas plus immediate message/file/approval updates."""
    relay, _ = await open_ws_relay(ws, authorize=lambda s: _space_for(space_id, s.principal_id))
    if relay is None:
        return
    await ws.accept(subprotocol=relay.subprotocol)
    presence = RoomPresence(relay, space_id)
    snapshots = RoomSnapshots(relay, space_id, presence, full_read_interval())
    refresher = RoomRefresher(relay, snapshots)
    events = RoomEvents(relay, presence, refresher)
    typing = TypingReports(relay, space_id)
    relay.register_live(on_evict=refresher.wake)

    events_task = asyncio.create_task(
        relay.run_sse(
            lambda: f"/v1/spaces/{space_id}/live-stream",
            events.handle,
            on_open=refresher.mark_changed,
            before_event=refresher.first_snapshot_done.wait,
        )
    )
    refresh_task = asyncio.create_task(refresher.run())
    presence_task = asyncio.create_task(presence.keep_registering())
    try:
        await relay.run_recv_loop(typing.handle)
    finally:
        await relay.cleanup(events_task, refresh_task, presence_task, on_stop=refresher.stop)
        await presence.leave()
