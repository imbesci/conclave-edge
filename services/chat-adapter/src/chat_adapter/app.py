"""FastAPI app for the Conclave Slack and Microsoft Teams chat adapter.

Kept separate from ``edge-api`` so public bot webhook endpoints and provider tokens stay isolated from the web app,
and its service identity (``conclave-chat-adapter``) can reach only ``/v1/chat/*`` on core.
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Header, HTTPException, Request

from .core_client import CoreChatClient
from .slack import MAX_BODY_BYTES, SlackAdapter
from .teams import TeamsAdapter

log = logging.getLogger("conclave.chat")


async def _read_bounded(request: Request, limit: int = MAX_BODY_BYTES) -> bytes:
    cl = request.headers.get("content-length")
    if cl:
        try:
            if int(cl) > limit:
                raise HTTPException(413, "request body exceeds limit")
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise HTTPException(413, "request body exceeds limit")
        chunks.append(chunk)
    return b"".join(chunks)


def create_app(
    *,
    session_url: str | None = None,
    core_transport: httpx.AsyncBaseTransport | None = None,
    slack_transport: httpx.AsyncBaseTransport | None = None,
    teams_transport: httpx.AsyncBaseTransport | None = None,
    start_loops: bool = True,
) -> FastAPI:
    logging.basicConfig(
        level=os.environ.get("LOG_LEVEL", "INFO"),
        format="%(asctime)s %(name)s %(levelname)s %(message)s",
    )
    core = CoreChatClient(session_url, transport=core_transport)
    slack = SlackAdapter(core, transport=slack_transport)
    teams = TeamsAdapter(core, transport=teams_transport)

    poll_interval = float(os.environ.get("CONCLAVE_CHAT_POLL_SECONDS", "2.0"))
    heartbeat_interval = float(os.environ.get("CONCLAVE_CHAT_HEARTBEAT_SECONDS", "60.0"))

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        stop = asyncio.Event()
        tasks: list[asyncio.Task] = []

        async def _heartbeat_loop(adapter) -> None:
            while not stop.is_set():
                if adapter.configured():
                    await adapter.check_connection()
                try:
                    await asyncio.wait_for(stop.wait(), timeout=heartbeat_interval)
                except TimeoutError:
                    pass

        async def _outbox_loop(adapter) -> None:
            while not stop.is_set():
                sent = 0
                if adapter.configured():
                    sent = await adapter.drain_outbox()
                if sent < 10:
                    try:
                        await asyncio.wait_for(stop.wait(), timeout=poll_interval)
                    except TimeoutError:
                        pass

        if start_loops:
            tasks = [
                asyncio.create_task(_heartbeat_loop(slack)),
                asyncio.create_task(_heartbeat_loop(teams)),
                asyncio.create_task(_outbox_loop(slack)),
                asyncio.create_task(_outbox_loop(teams)),
            ]
        try:
            yield
        finally:
            stop.set()
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await slack.wait_pending(timeout=5.0)

    app = FastAPI(title="conclave-chat-adapter", docs_url=None, redoc_url=None, lifespan=lifespan)
    app.state.core = core
    app.state.slack = slack
    app.state.teams = teams

    @app.get("/healthz")
    def healthz() -> dict:
        return {
            "ok": True,
            "slack": slack.configured(),
            "teams": teams.configured(),
        }

    @app.get("/readyz")
    def readyz() -> dict:
        return {"ok": True}

    @app.post("/slack/events")
    async def slack_events(
        request: Request,
        x_slack_request_timestamp: str | None = Header(default=None),
        x_slack_signature: str | None = Header(default=None),
    ) -> dict:
        raw = await _read_bounded(request)
        return await slack.handle_events_http(raw, x_slack_request_timestamp, x_slack_signature)

    @app.post("/slack/interactions")
    async def slack_interactions(
        request: Request,
        x_slack_request_timestamp: str | None = Header(default=None),
        x_slack_signature: str | None = Header(default=None),
    ) -> dict:
        raw = await _read_bounded(request)
        return await slack.handle_interactions_http(raw, x_slack_request_timestamp, x_slack_signature)

    @app.post("/teams/messages")
    async def teams_messages(
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> dict:
        raw = await _read_bounded(request)
        return await teams.handle_activity_http(raw, authorization)

    return app


app = create_app()


def main() -> None:
    import uvicorn

    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8085")), proxy_headers=True)
