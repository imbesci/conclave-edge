from __future__ import annotations

from fastapi.responses import JSONResponse

from edge_api.deps import request_space_cache


class _RequestScopeMiddleware:
    """Bind a fresh per-HTTP-request space memoization cache (never shared across requests or WebSockets)."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        with request_space_cache():
            await self.app(scope, receive, send)


class _PlainPathMiddleware:
    """Answer 404 to paths whose parts could change meaning when they are put into the address of an internal service."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if any(c in path for c in "?#\\%") or any(part in (".", "..") for part in path.split("/")):
                if scope["type"] == "websocket":
                    await send({"type": "websocket.close", "code": 4404})
                    return
                await JSONResponse({"detail": "Not Found"}, status_code=404)(scope, receive, send)
                return
        await self.app(scope, receive, send)
