"""Browsing and fetching files from the places people bring them in from: Microsoft 365 and network folders.

Core keeps the settings and each person's sign-in; this does the talking. In Microsoft 365 everybody acts as themselves,
so they see what Microsoft would show them. A network folder is read as this service, so it has to be inside a folder the
operator named in ``CONCLAVE_FILE_SHARE_ROOTS`` and an admin says which groups may use it.

``at`` says where somebody is while browsing, and is also the id of a file: for Microsoft ``""`` (the start),
``onedrive``, ``sites``, ``site:<id>`` or ``drive:<drive>:<item>``; for a folder the path below it.
"""

from __future__ import annotations

import asyncio
import http.cookiejar
import json
import os
import re
import time
import weakref
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse

import httpx
from fastapi import HTTPException

from edge_api.deps import svc
from edge_api.file_sources.entries import PAGE, SignInAgain, entry
from edge_api.file_sources.shared_folders import _folders_first
from edge_api.uploads.limits import MAX_UPLOAD_BYTES

LOGIN = os.environ.get("CONCLAVE_MICROSOFT_LOGIN_URL", "https://login.microsoftonline.com").rstrip("/")


GRAPH = os.environ.get("CONCLAVE_MICROSOFT_GRAPH_URL", "https://graph.microsoft.com/v1.0").rstrip("/")


SCOPES = "offline_access User.Read Files.Read.All Sites.Read.All"


_DRIVE_RE = re.compile(r"^drive:([A-Za-z0-9!_.\-]{1,200}):(root|[A-Za-z0-9!_.\-]{1,200})$")


_SITE_RE = re.compile(r"^site:([A-Za-z0-9.\-]{1,253}(?:,[0-9a-fA-F-]{36}){2})$")


_ITEM_FIELDS = "id,name,size,file,folder,remoteItem,lastModifiedDateTime,parentReference"


_MS_CLIENTS: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
    weakref.WeakKeyDictionary()
)


def _client() -> httpx.AsyncClient:
    """Return a pooled per-event-loop HTTP client for Microsoft Graph & Entra OAuth2 requests (cookies disabled)."""
    loop = asyncio.get_running_loop()
    client = _MS_CLIENTS.get(loop)
    if client is None or client.is_closed:
        no_cookies = http.cookiejar.CookieJar(policy=http.cookiejar.DefaultCookiePolicy(allowed_domains=[]))
        client = httpx.AsyncClient(
            timeout=httpx.Timeout(30, connect=10),
            follow_redirects=False,
            cookies=no_cookies,
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20, keepalive_expiry=30),
        )
        _MS_CLIENTS[loop] = client
    return client


async def close_file_sources_clients() -> None:
    loop = asyncio.get_running_loop()
    client = _MS_CLIENTS.pop(loop, None)
    if client is not None and not client.is_closed:
        await client.aclose()


def _token_url(source: dict) -> str:
    return f"{LOGIN}/{quote(source['settings']['tenant_id'], safe='')}/oauth2/v2.0/token"


async def _ask_for_token(source: dict, **form: str) -> dict | None:
    """A fresh token, or none if Microsoft won't give one (a sign-in that ended, a code used twice)."""
    data = {
        "client_id": source["settings"]["client_id"],
        "client_secret": source["client_secret"] or "",
        "scope": SCOPES,
        **form,
    }
    try:
        r = await _client().post(_token_url(source), data=data)
    except httpx.HTTPError as exc:
        raise HTTPException(502, "Microsoft can't be reached right now. Try again in a moment.") from exc
    try:
        got = r.json()
    except ValueError:
        got = {}
    if r.status_code == 200 and got.get("access_token"):
        return {
            "access_token": got["access_token"],
            "refresh_token": got.get("refresh_token") or form.get("refresh_token", ""),
            "expires_at": int(time.time()) + int(got.get("expires_in") or 3600),
        }
    if got.get("error") in ("invalid_client", "unauthorized_client"):
        raise HTTPException(
            502, "Microsoft refused this app's secret. An admin needs to update it under Connectors."
        )
    if r.status_code >= 500 or r.status_code == 429:
        raise HTTPException(502, "Microsoft is having trouble right now. Try again in a moment.")
    return None


class Microsoft:
    def __init__(self, source: dict, user: str) -> None:
        self.source, self.user = source, user
        self.token: dict = json.loads(source["token"]) if source.get("token") else {}

    async def keep(self, token: dict, account: str = "") -> None:
        self.token = token
        await svc.core(
            "PUT",
            f"/v1/file-sources/{quote(self.source['source_id'], safe='')}/sign-in",
            json={"viewer": self.user, "token": json.dumps(token), "account": account[:240]},
        )

    async def _bearer(self, *, renew: bool = False) -> dict[str, str]:
        if not self.token:
            raise SignInAgain()
        if renew or self.token["expires_at"] < time.time() + 60:
            fresh = await _ask_for_token(
                self.source, grant_type="refresh_token", refresh_token=self.token.get("refresh_token", "")
            )
            if fresh is None:
                raise SignInAgain()
            await self.keep(fresh)
        return {"Authorization": f"Bearer {self.token['access_token']}"}

    async def _send(self, method: str, path: str, **kw: Any) -> httpx.Response:
        try:
            c = _client()
            r = await c.request(method, f"{GRAPH}{path}", headers=await self._bearer(), **kw)
            if r.status_code == 401:
                r = await c.request(method, f"{GRAPH}{path}", headers=await self._bearer(renew=True), **kw)
        except httpx.HTTPError as exc:
            raise HTTPException(502, "Microsoft can't be reached right now. Try again in a moment.") from exc
        if r.status_code == 401:
            raise SignInAgain()
        if r.status_code in (403, 404):
            raise HTTPException(404, "Microsoft says you can't open this, or it's no longer there.")
        if r.status_code == 429:
            raise HTTPException(429, "Microsoft asked us to slow down. Try again in a minute.")
        if r.status_code >= 400:
            raise HTTPException(502, "Microsoft couldn't answer this. Try again in a moment.")
        return r

    async def get(self, path: str) -> dict:
        return (await self._send("GET", path)).json()

    @staticmethod
    def _entry(it: dict, where: str = "") -> dict | None:
        real = it.get("remoteItem") or it
        drive = (real.get("parentReference") or {}).get("driveId")
        if not drive or not real.get("id"):
            return None
        folder = "folder" in real
        if not folder and "file" not in real:
            return None
        return entry(
            f"drive:{drive}:{real['id']}",
            str(it.get("name") or real.get("name") or "Untitled"),
            folder=folder,
            size=None if folder else real.get("size"),
            changed=it.get("lastModifiedDateTime"),
            where=where,
        )

    async def _page(self, path: str, more: str) -> dict:
        got = await self.get(path + (f"&$skiptoken={quote(more, safe='')}" if more else ""))
        onward = parse_qs(urlparse(got.get("@odata.nextLink") or "").query).get("$skiptoken")
        return {"items": got.get("value") or [], "more": onward[0] if onward else None}

    async def browse(self, at: str, q: str, more: str) -> dict:
        q = " ".join(q.split())[:200]
        if at == "" and not q:
            await self._bearer()
            return {
                "items": [
                    entry("onedrive", "My OneDrive", folder=True),
                    entry("sites", "SharePoint sites", folder=True),
                ],
                "more": None,
            }
        if at == "":
            return await self._search_everywhere(q, more)
        if at == "sites":
            got = await self._page(f"/sites?search={quote(q or '*', safe='')}&$top={PAGE}", more)
            sites = [
                entry(
                    f"site:{s['id']}",
                    s.get("displayName") or s.get("name") or "Site",
                    folder=True,
                    changed=s.get("lastModifiedDateTime"),
                )
                for s in got["items"]
                if _SITE_RE.match(f"site:{s.get('id')}")
            ]
            return {"items": sorted(sites, key=lambda s: s["name"].lower()), "more": got["more"]}
        if site := _SITE_RE.match(at):
            got = await self._page(
                f"/sites/{quote(site[1], safe=',')}/drives?$select=id,name,lastModifiedDateTime", more
            )
            return {
                "items": [
                    entry(
                        f"drive:{d['id']}:root",
                        d.get("name") or "Documents",
                        folder=True,
                        changed=d.get("lastModifiedDateTime"),
                    )
                    for d in got["items"]
                    if not q or q.lower() in str(d.get("name")).lower()
                ],
                "more": got["more"],
            }
        if at == "onedrive":
            base = "/me/drive/root"
        elif drive := _DRIVE_RE.match(at):
            base = f"/drives/{quote(drive[1], safe='!')}/" + (
                "root" if drive[2] == "root" else f"items/{quote(drive[2], safe='!')}"
            )
        else:
            raise HTTPException(404, "no such folder")
        what = f"search(q='{quote(q.replace(chr(39), chr(39) * 2), safe='')}')" if q else "children"
        got = await self._page(f"{base}/{what}?$select={_ITEM_FIELDS}&$top={PAGE}", more)
        items = [e for it in got["items"] if (e := self._entry(it))]
        return {"items": items if q else _folders_first(items), "more": got["more"]}

    async def _search_everywhere(self, q: str, more: str) -> dict:
        start = int(more) if more.isdigit() else 0
        ask = {"entityTypes": ["driveItem"], "query": {"queryString": q}, "from": start, "size": 50}
        got = (await self._send("POST", "/search/query", json={"requests": [ask]})).json()
        boxes = [c for v in got.get("value") or [] for c in v.get("hitsContainers") or []]
        items = []
        for hit in (h for c in boxes for h in c.get("hits") or []):
            it = hit.get("resource") or {}
            if "folder" not in it:
                it.setdefault("file", {})
            path = [unquote(p) for p in urlparse(it.get("webUrl") or "").path.split("/") if p]
            if e := self._entry(it, " / ".join(path[-3:-1])):
                items.append(e)
        return {
            "items": items,
            "more": str(start + 50) if any(c.get("moreResultsAvailable") for c in boxes) else None,
        }

    async def download(self, at: str) -> tuple[str, AsyncIterator[bytes]]:
        name, blocks, _meta = await self.download_with_meta(at)
        return name, blocks

    async def download_with_meta(self, at: str) -> tuple[str, AsyncIterator[bytes], dict[str, Any]]:
        found = _DRIVE_RE.match(at)
        if not found or found[2] == "root":
            raise HTTPException(404, "no such file")
        path = f"/drives/{quote(found[1], safe='!')}/items/{quote(found[2], safe='!')}"
        item = await self.get(f"{path}?$select=id,name,size,file")
        if "file" not in item:
            raise HTTPException(400, "Choose a file, not a folder.")
        if int(item.get("size") or 0) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, f"This file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
        sensitivity_labels: list[str] = []
        _graph_mip_exts = frozenset(
            {
                ".docx",
                ".xlsx",
                ".pptx",
                ".pdf",
                ".doc",
                ".xls",
                ".ppt",
                ".xlsm",
                ".xlsb",
                ".odt",
                ".ods",
                ".odp",
                ".vsdx",
                ".msg",
            }
        )
        ext = Path(str(item.get("name") or "")).suffix.lower()
        if ext in _graph_mip_exts:
            r_sl = await self._send("POST", f"{path}/extractSensitivityLabels")
            if r_sl.status_code == 200:
                try:
                    sl_body = r_sl.json()
                except ValueError as exc:
                    raise HTTPException(
                        502, "Could not verify Microsoft sensitivity labels for this file."
                    ) from exc
                raw_labels: Any = None
                if isinstance(sl_body, dict):
                    if "labels" in sl_body:
                        raw_labels = sl_body.get("labels")
                    elif "value" in sl_body:
                        val = sl_body.get("value")
                        if isinstance(val, dict) and isinstance(val.get("labels"), list):
                            raw_labels = val.get("labels")
                        else:
                            raw_labels = val
                if not isinstance(raw_labels, list):
                    raise HTTPException(502, "Could not verify Microsoft sensitivity labels for this file.")
                for label in raw_labels:
                    if isinstance(label, dict):
                        sl_id = str(
                            label.get("sensitivityLabelId") or label.get("labelId") or label.get("id") or ""
                        ).strip()
                        sl_name = str(label.get("displayName") or label.get("name") or "").strip()
                        if sl_id and sl_name:
                            sensitivity_labels.append(f"{sl_id}|{sl_name}")
                        elif sl_id or sl_name:
                            sensitivity_labels.append(sl_id or sl_name)
                    elif isinstance(label, str) and label.strip():
                        sensitivity_labels.append(label.strip())
            elif r_sl.status_code == 204:
                pass
            elif r_sl.status_code in (401, 403):
                raise HTTPException(
                    403,
                    "Microsoft could not verify sensitivity labels for this file; access was denied to protect restricted data.",
                )
            else:
                raise HTTPException(
                    502,
                    "Could not verify Microsoft sensitivity labels for this file. Try again in a moment.",
                )
        meta = {"sensitivity_labels": sensitivity_labels}
        r = await self._send("GET", f"{path}/content")
        where = r.headers.get("location", "")
        if r.status_code in (302, 307) and where.startswith(("https://", GRAPH)):
            return str(item["name"]), self._blocks(where), meta
        if r.status_code == 200:

            async def whole() -> AsyncIterator[bytes]:
                yield r.content

            return str(item["name"]), whole(), meta
        raise HTTPException(502, "Microsoft didn't send this file. Try again in a moment.")

    @staticmethod
    async def _blocks(url: str) -> AsyncIterator[bytes]:
        try:
            async with _client().stream("GET", url) as r:
                if r.status_code != 200:
                    raise HTTPException(502, "Microsoft didn't send this file. Try again in a moment.")
                async for block in r.aiter_bytes(262_144):
                    yield block
        except httpx.HTTPError as exc:
            raise HTTPException(502, "The download from Microsoft stopped part way. Try again.") from exc
