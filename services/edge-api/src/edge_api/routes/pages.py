"""Pages people publish from a session: the list, sharing, and the sealed address their HTML is served from.

A page's HTML is code somebody else wrote, so it never runs as part of the app. The app shows it in a sandboxed frame
whose source is ``/page-content/{ticket}``: a two-minute ticket that core gives to a person who may open the page. The
answer's own headers seal it again: it runs as a site of its own, with no cookies, no storage and no way to the network.

It can keep things through ``conclave.store``. That only posts a message to the app's page around the frame (`PageView`),
which saves it as the person who is signed in. The page never holds a key or an address.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from ..deps import _ART_ID_RE, svc
from ..proxy import ProxySpec, register_proxy_routes
from .features import require_feature

router = APIRouter()
gated = APIRouter(dependencies=[Depends(require_feature("pages"))])

_PAGE_CHK = {"page_id": (re.compile(r"^pg_[a-z0-9]{8,64}$"), 404, "page not found")}
_SHARE_CHK = {"share_id": (re.compile(r"^pgs_[a-zA-Z0-9]{4,64}$"), 404, "request not found")}
_TICKET_RE = re.compile(r"^[A-Za-z0-9_-]{20,100}$")

# Browsers differ in what a policy stops, so each way out is shut where it can be:
# * fetch, images, fonts, frames, forms: the policy below.
# * the page opening another address in its own frame: `frame-src` of the app's page (`_spa_headers`).
# * WebRTC and early connections: `Connection-Allowlist` in Chrome, the script below in Safari.
PAGE_HEADERS = {
    "Content-Security-Policy": (
        "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
        "img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; "
        "form-action 'none'; base-uri 'none'; webrtc 'block'; frame-ancestors 'self'"
    ),
    "Connection-Allowlist": "()",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=()",
    "X-Content-Type-Options": "nosniff",
    "X-DNS-Prefetch-Control": "off",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}
# Chrome can run a sealed frame's scripts before it knows the frame's size, and then never says that it changed. A page that
# draws to the window's size would stay 0 by 0, so it hears of the size as soon as there is one.
LATE_SIZE = (
    "if(!innerWidth)addEventListener('load',()=>{const f=()=>{innerWidth?dispatchEvent(new Event('resize')):requestAnimationFrame(f)};"
    "requestAnimationFrame(f)},{once:true});"
)
_PRELUDE = (
    "<!doctype html><script>for(const k of Object.getOwnPropertyNames(window))"
    "if(/RTC/.test(k))delete window[k];document.currentScript.remove()</script>"
    f"<script>{LATE_SIZE}document.currentScript.remove()</script>"
    f"<script>{(Path(__file__).parent / 'page_store.js').read_text()}document.currentScript.remove()</script>"
)

# Libraries that come with the app (built by `page-libs/`). The code goes into the page itself, so the seal above needs no hole.
_LIBS = Path(__file__).parents[1] / "page_libs"
LIBRARIES: dict[str, dict[str, Any]] = json.loads((_LIBS / "index.json").read_text())
_LIB_TAG = re.compile(r"<script\b[^>]*?[\s\"']src\s*=\s*[\"']?conclave:([a-z0-9]+@[0-9.]+)[\"']?[^>]*>\s*</script\s*>", re.IGNORECASE)


@lru_cache
def _library(name: str) -> str:
    return f"<script>{(_LIBS / f'{name}.js').read_text()}</script>"


def with_libraries(html: str) -> str:
    """The page with the code of each library it names, once, where it first names it."""
    put: set[str] = set()

    def code(m: re.Match[str]) -> str:
        name = m[1].lower()
        if name not in LIBRARIES:
            return m[0]
        if name in put:
            return ""
        put.add(name)
        return _library(name)

    return _LIB_TAG.sub(code, html)


class PublishBody(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=600)
    artifact_id: str = Field(max_length=120, pattern=_ART_ID_RE.pattern)
    page_id: str | None = Field(default=None, max_length=120)
    audience: Literal["session", "owner"] | None = None
    note: str = Field(default="", max_length=300)


class OpenBody(BaseModel):
    version: int | None = Field(default=None, ge=1)
    share_id: str | None = Field(default=None, max_length=120)


class PagePatch(BaseModel):
    audience: Literal["session", "owner"] | None = None
    archived: bool | None = None


class ItemBody(BaseModel):
    key: str = Field(min_length=1, max_length=200)
    mine: bool = False
    value: Any = None


class ShareBody(BaseModel):
    version: int = Field(ge=1)
    targets: list[str] = Field(min_length=1, max_length=20)
    reason: str = Field(default="", max_length=500)


class ShareDecision(BaseModel):
    allow: bool
    reviewed_sha256: str = Field(default="", max_length=80)
    reason: str = Field(default="", max_length=500)


register_proxy_routes(
    gated,
    [
        ProxySpec("GET", "/api/pages", user_key="viewer", response_model=list[dict[str, Any]]),
        ProxySpec("GET", "/api/pages/share-targets", user_key="viewer"),
        ProxySpec(
            "POST", "/api/spaces/{space_id}/pages", guard="space", body=PublishBody, exclude_none=True, user_key="actor", status_code=201
        ),
        ProxySpec("GET", "/api/pages/{page_id}", id_checks=_PAGE_CHK, user_key="viewer", query={"share_id": (str | None, None)}),
        ProxySpec("PATCH", "/api/pages/{page_id}", id_checks=_PAGE_CHK, body=PagePatch, exclude_none=True, user_key="actor"),
        ProxySpec(
            "GET", "/api/pages/{page_id}/items", id_checks=_PAGE_CHK, user_key="viewer",
            query={"since": (int | None, None), "share_id": (str | None, None)},
        ),
        ProxySpec("POST", "/api/pages/{page_id}/items", id_checks=_PAGE_CHK, body=ItemBody, user_key="actor"),
        ProxySpec("POST", "/api/pages/{page_id}/open", id_checks=_PAGE_CHK, body=OpenBody, exclude_none=True, user_key="viewer"),
        ProxySpec("POST", "/api/pages/{page_id}/shares", id_checks=_PAGE_CHK, body=ShareBody, user_key="actor", status_code=201),
        ProxySpec("GET", "/api/page-shares", user_key="viewer", response_model=list[dict[str, Any]]),
        ProxySpec("POST", "/api/page-shares/{share_id}/decide", id_checks=_SHARE_CHK, body=ShareDecision, user_key="principal_id"),
        ProxySpec("POST", "/api/page-shares/{share_id}/end", id_checks=_SHARE_CHK, user_key="actor"),
    ],
)
router.include_router(gated)


@router.get("/page-content/{ticket}", include_in_schema=False)
async def page_content(ticket: str, request: Request) -> HTMLResponse:
    """A page's HTML for its frame. The ticket is the only key: a sealed frame can't send who is signed in."""
    # In a tab of its own the page could open another site and take what it holds along; only the app's frame stops that.
    if request.headers.get("sec-fetch-dest", "iframe") != "iframe" or not _TICKET_RE.fullmatch(ticket):
        raise HTTPException(404, "page not found")
    page = await svc.core("GET", f"/v1/page-content/{ticket}")
    return HTMLResponse(_PRELUDE + with_libraries(page["html"]), headers=PAGE_HEADERS)
