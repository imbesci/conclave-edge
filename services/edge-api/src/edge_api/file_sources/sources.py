from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import secrets
from typing import IO, Any
from urllib.parse import quote, urlencode

from fastapi import HTTPException

from edge_api.deps import svc
from edge_api.file_sources.microsoft import LOGIN, SCOPES, Microsoft, _ask_for_token
from edge_api.file_sources.shared_folders import _browse_folder, _copy_from_folder
from edge_api.uploads.limits import MAX_UPLOAD_BYTES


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
