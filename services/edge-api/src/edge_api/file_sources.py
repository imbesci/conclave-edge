"""Browsing and fetching files from the places people bring them in from: Microsoft 365 and network folders.

Core keeps the settings and each person's sign-in; this does the talking. In Microsoft 365 everybody acts as themselves,
so they see what Microsoft would show them. A network folder is read as this service, so it has to be inside a folder the
operator named in ``CONCLAVE_FILE_SHARE_ROOTS`` and an admin says which groups may use it.

``at`` says where somebody is while browsing, and is also the id of a file: for Microsoft ``""`` (the start),
``onedrive``, ``sites``, ``site:<id>`` or ``drive:<drive>:<item>``; for a folder the path below it.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import http.cookiejar
import json
import os
import re
import secrets
import stat
import time
import weakref
from collections.abc import AsyncIterator
from pathlib import Path
from typing import IO, Any
from urllib.parse import parse_qs, quote, unquote, urlencode, urlparse

import httpx
from fastapi import HTTPException

from edge_api.deps import svc
from edge_api.uploads import ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES

LOGIN = os.environ.get("CONCLAVE_MICROSOFT_LOGIN_URL", "https://login.microsoftonline.com").rstrip("/")
GRAPH = os.environ.get("CONCLAVE_MICROSOFT_GRAPH_URL", "https://graph.microsoft.com/v1.0").rstrip("/")
SCOPES = "offline_access User.Read Files.Read.All Sites.Read.All"
PAGE = 200
FOLDER_LIMIT = 2000
SEARCH_HITS, SEARCH_SECONDS = 200, 6

_DRIVE_RE = re.compile(r"^drive:([A-Za-z0-9!_.\-]{1,200}):(root|[A-Za-z0-9!_.\-]{1,200})$")
_SITE_RE = re.compile(r"^site:([A-Za-z0-9.\-]{1,253}(?:,[0-9a-fA-F-]{36}){2})$")
_ITEM_FIELDS = "id,name,size,file,folder,remoteItem,lastModifiedDateTime,parentReference"


class SignInAgain(HTTPException):
    def __init__(self) -> None:
        super().__init__(409, "Your Microsoft sign-in has ended. Sign in again to go on.")


def entry(
    at: str, name: str, *, folder: bool, size: int | None = None, changed: str | None = None, where: str = ""
) -> dict:
    ext = Path(name).suffix.lower()
    problem = ""
    if not folder:
        if ext not in ALLOWED_EXTENSIONS:
            problem = "This kind of file can't be read"
        elif size is not None and size > MAX_UPLOAD_BYTES:
            problem = f"Larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB"
    return {
        "at": at,
        "name": name,
        "folder": folder,
        "size": size,
        "changed": changed,
        "where": where,
        "problem": problem,
    }


async def access(source_id: str, user: str) -> dict:
    return await svc.core(
        "GET", f"/v1/file-sources/{quote(source_id, safe='')}/access", params={"viewer": user}
    )


async def browse(source_id: str, user: str, at: str, q: str, more: str) -> dict:
    """``{"items": [...], "more": <where the next page starts, or None>}``"""
    source = await access(source_id, user)
    if source["kind"] == "folder":
        return await asyncio.to_thread(_browse_folder, source["settings"]["path"], at, q)
    return await Microsoft(source, user).browse(at, q, more)


async def fetch(source_id: str, user: str, at: str, into: IO[bytes]) -> str:
    """Write the file at ``at`` into ``into`` and give its name."""
    name, _meta = await fetch_with_meta(source_id, user, at, into)
    return name


async def fetch_with_meta(source_id: str, user: str, at: str, into: IO[bytes]) -> tuple[str, dict[str, Any]]:
    """Write the file at ``at`` into ``into`` and return ``(name, source_meta)`` including ACL/MIP labels."""
    source = await access(source_id, user)
    allowed_groups = [str(g).strip() for g in (source.get("allowed_groups") or []) if str(g).strip()]
    if source["kind"] == "folder":
        name = await asyncio.to_thread(_copy_from_folder, source["settings"]["path"], at, into)
        return name, {"source_any_of_groups": allowed_groups, "sensitivity_labels": []}
    name, blocks, ms_meta = await Microsoft(source, user).download_with_meta(at)
    size = 0
    async for block in blocks:
        size += len(block)
        if size > MAX_UPLOAD_BYTES:
            raise HTTPException(413, f"This file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
        await asyncio.to_thread(into.write, block)
    return name, {
        "source_any_of_groups": allowed_groups,
        "sensitivity_labels": list(ms_meta.get("sensitivity_labels") or []),
    }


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


async def start_sign_in(source_id: str, user: str, redirect_uri: str) -> str:
    """The Microsoft page to send this person to. What comes back only works for them, once, for a few minutes."""
    source = await access(source_id, user)
    if source["kind"] != "microsoft":
        raise HTTPException(400, "this source needs no sign-in")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    await svc.core(
        "POST",
        f"/v1/file-sources/{quote(source_id, safe='')}/pending",
        json={"viewer": user, "state": state, "verifier": verifier},
    )
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    ask = {
        "client_id": source["settings"]["client_id"],
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "response_mode": "query",
        "scope": SCOPES,
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return f"{LOGIN}/{quote(source['settings']['tenant_id'], safe='')}/oauth2/v2.0/authorize?{urlencode(ask)}"


async def finish_sign_in(user: str, state: str, code: str, redirect_uri: str) -> dict:
    started = await svc.core("POST", "/v1/file-sources/claim-pending", json={"viewer": user, "state": state})
    source = await access(started["source_id"], user)
    token = await _ask_for_token(
        source,
        grant_type="authorization_code",
        code=code,
        redirect_uri=redirect_uri,
        code_verifier=started["verifier"],
    )
    if token is None:
        raise HTTPException(400, "Microsoft didn't accept this sign-in. Start again.")
    ms = Microsoft({**source, "token": json.dumps(token)}, user)
    who = await ms.get("/me?$select=displayName,mail,userPrincipalName")
    await ms.keep(token, str(who.get("mail") or who.get("userPrincipalName") or who.get("displayName") or ""))
    return {"source_id": started["source_id"], "name": source["name"]}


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
                for entry in raw_labels:
                    if isinstance(entry, dict):
                        sl_id = str(
                            entry.get("sensitivityLabelId") or entry.get("labelId") or entry.get("id") or ""
                        ).strip()
                        sl_name = str(entry.get("displayName") or entry.get("name") or "").strip()
                        if sl_id and sl_name:
                            sensitivity_labels.append(f"{sl_id}|{sl_name}")
                        elif sl_id or sl_name:
                            sensitivity_labels.append(sl_id or sl_name)
                    elif isinstance(entry, str) and entry.strip():
                        sensitivity_labels.append(entry.strip())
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


def _folders_first(items: list[dict]) -> list[dict]:
    return sorted(
        items,
        key=lambda e: (
            not e["folder"],
            [int(p) if p.isdigit() else p for p in re.split(r"(\d+)", e["name"].lower())],
        ),
    )


def share_roots() -> list[Path]:
    return [
        Path(p).resolve()
        for p in os.environ.get("CONCLAVE_FILE_SHARE_ROOTS", "").split(":")
        if p.startswith("/")
    ]


def folder_problem(path: str) -> str:
    """Why this folder can't be used from here, or '' when it can."""
    roots = share_roots()
    if not roots:
        return "Network folders are off. Whoever runs Conclave sets CONCLAVE_FILE_SHARE_ROOTS to the mounted folders to allow"
    real = Path(path).resolve()
    if not any(real.is_relative_to(r) for r in roots):
        return f"Outside the folders that may be used ({', '.join(map(str, roots))})"
    try:
        os.scandir(real).close()
    except OSError:
        return "This folder isn't there, or can't be opened"
    return ""


def _inside(base: str, at: str) -> tuple[Path, Path]:
    """The source's own folder and what ``at`` is in it, with links followed: never anything outside it."""
    root = Path(base).resolve()
    if folder_problem(base):
        raise HTTPException(
            409, "This folder can't be opened right now. Tell whoever looks after Connectors."
        )
    parts = [p for p in at.split("/") if p]
    if "\0" in at or any(p.startswith(".") for p in parts):
        raise HTTPException(404, "no such file or folder")
    try:
        target = root.joinpath(*parts).resolve()
    except (OSError, RuntimeError) as exc:
        raise HTTPException(404, "no such file or folder") from exc
    if not target.is_relative_to(root) or any(p.startswith(".") for p in target.relative_to(root).parts):
        raise HTTPException(404, "no such file or folder")
    return root, target


def _folder_entry(root: Path, item: os.DirEntry, where: str = "") -> dict | None:
    if item.name.startswith((".", "~$")) or item.name in ("Thumbs.db", "desktop.ini"):
        return None
    try:
        if item.is_symlink() and not Path(item.path).resolve().is_relative_to(root):
            return None
        info = item.stat()
    except (OSError, RuntimeError):
        return None
    folder = stat.S_ISDIR(info.st_mode)
    if not folder and not stat.S_ISREG(info.st_mode):
        return None
    changed = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(info.st_mtime))
    at = os.path.relpath(item.path, root)
    return entry(
        at, item.name, folder=folder, size=None if folder else info.st_size, changed=changed, where=where
    )


def _browse_folder(base: str, at: str, q: str) -> dict:
    root, here = _inside(base, at)
    items: list[dict] = []
    words = q.lower().split()
    until, waiting = time.monotonic() + SEARCH_SECONDS, [here]
    while waiting and len(items) < (SEARCH_HITS if words else FOLDER_LIMIT) and time.monotonic() < until:
        folder = waiting.pop(0)
        try:
            with os.scandir(folder) as found:
                for item in found:
                    where = str(folder.relative_to(root)) if words and folder != root else ""
                    if (e := _folder_entry(root, item, where)) is None:
                        continue
                    if words and e["folder"] and not item.is_symlink():
                        waiting.append(Path(item.path))
                    if all(w in item.name.lower() for w in words):
                        items.append(e)
        except OSError as exc:
            if not words:
                raise HTTPException(404, "This folder can't be opened.") from exc
    return {"items": _folders_first(items)[: SEARCH_HITS if words else FOLDER_LIMIT], "more": None}


def _open_inside(root: Path, target: Path) -> int:
    """Open a file one folder at a time without following links, so one put there since it was checked is refused."""
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    here = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        *folders, name = target.relative_to(root).parts
        for folder in folders:
            deeper = os.open(folder, flags | os.O_DIRECTORY, dir_fd=here)
            os.close(here)
            here = deeper
        return os.open(name, flags, dir_fd=here)
    finally:
        os.close(here)


def _copy_from_folder(base: str, at: str, into: IO[bytes]) -> str:
    root, target = _inside(base, at)
    if target.is_dir():
        raise HTTPException(400, "Choose a file, not a folder.")
    try:
        with open(_open_inside(root, target), "rb") as src:
            info = os.fstat(src.fileno())
            if not stat.S_ISREG(info.st_mode):
                raise HTTPException(400, "Choose a file, not a folder.")
            if info.st_size > MAX_UPLOAD_BYTES:
                raise HTTPException(413, f"This file is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
            while block := src.read(1024 * 1024):
                into.write(block)
    except OSError as exc:
        raise HTTPException(404, "This file can't be opened.") from exc
    return target.name
