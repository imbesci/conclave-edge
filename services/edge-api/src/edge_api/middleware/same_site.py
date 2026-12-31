from __future__ import annotations

import re
from urllib.parse import urlparse

from fastapi.responses import JSONResponse

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


_CROSS_SITE_RE = re.compile(r"^/api/(?:bridges/[^/]+/webhook|events/ingest/[^/]+|notifications/unsubscribe)$")


def same_host(origin: str, host: str) -> bool:
    netloc = urlparse(origin).netloc
    return bool(netloc) and netloc.lower() == host.lower()


class _SameSiteMiddleware:
    """Refuse changes that a page on another website makes a signed-in browser send.

    Behind the load balancer a person is known by a cookie that browsers also send with such requests. Browsers say where
    a request comes from in ``Sec-Fetch-Site`` (on https and localhost), and in ``Origin`` otherwise.
    """

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if (
            scope["type"] == "http"
            and scope.get("method") not in _SAFE_METHODS
            and not _CROSS_SITE_RE.match(scope.get("path", ""))
        ):
            headers = {k.lower(): v.decode("latin-1").strip() for k, v in scope.get("headers", [])}
            site, origin = headers.get(b"sec-fetch-site"), headers.get(b"origin")
            if site:
                refused = site.lower() not in ("same-origin", "none")
            else:
                refused = origin is not None and not same_host(origin, headers.get(b"host", ""))
            if refused:
                resp = JSONResponse({"detail": "This request came from another website."}, status_code=403)
                await resp(scope, receive, send)
                return
        await self.app(scope, receive, send)
