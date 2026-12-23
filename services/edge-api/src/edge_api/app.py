"""The edge API: everything a signed-in person's browser does, checked against who they are.

The edge holds no data and makes no access decisions of its own beyond membership: core decides scope, filters
messages per viewer, runs the flow check on delivery and sharing, and keeps approvals; the agents API runs tasks.
A space you aren't in answers 404, the same as one that doesn't exist.
"""

from __future__ import annotations

import asyncio
import mimetypes
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import quote, urlparse

import httpx
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from .auth import auth, current_user, ws_user
from .clients import Services, Upstream, delete_artifact, read_artifact, write_artifact
from .uploads import MAX_UPLOAD_BYTES, parse_upload

_UPLOAD_PATH_RE = re.compile(r"^/api/spaces/[^/]+/files$")
_MAX_UPLOAD_HTTP_BYTES = MAX_UPLOAD_BYTES + 262_144


class _UploadSizeLimitMiddleware:
    """Reject oversized file uploads before Starlette/python-multipart spools them to /tmp (M6)."""

    def __init__(self, asgi_app) -> None:
        self.app = asgi_app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope.get("method") != "POST" or not _UPLOAD_PATH_RE.match(scope.get("path", "")):
            await self.app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        cl = headers.get(b"content-length")
        if cl is not None:
            try:
                if int(cl) > _MAX_UPLOAD_HTTP_BYTES:
                    resp = JSONResponse(
                        {"detail": f"file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit"},
                        status_code=413,
                    )
                    await resp(scope, receive, send)
                    return
            except ValueError:
                pass

        received = 0
        exceeded = False

        async def _limited_receive():
            nonlocal received, exceeded
            msg = await receive()
            if msg.get("type") == "http.request":
                received += len(msg.get("body", b""))
                if received > _MAX_UPLOAD_HTTP_BYTES:
                    exceeded = True
                    raise _UploadTooLargeError()
            return msg

        try:
            await self.app(scope, _limited_receive, send)
        except _UploadTooLargeError:
            if exceeded:
                resp = JSONResponse(
                    {"detail": f"file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit"},
                    status_code=413,
                )
                await resp(scope, receive, send)


class _UploadTooLargeError(Exception):
    pass


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    # Validate auth configuration eagerly at startup rather than failing lazily on ready pods (H4).
    auth()
    yield


app = FastAPI(title="conclave-edge", docs_url=None, redoc_url=None, lifespan=_lifespan)
app.add_middleware(_UploadSizeLimitMiddleware)
svc = Services()

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._ -]+")


def _safe_filename(name: str) -> str:
    cleaned = _SAFE_FILENAME_RE.sub("_", Path(name).name).strip(" .")
    return cleaned[:120] or "download"


@app.exception_handler(Upstream)
async def upstream_error(_request, exc: Upstream):
    status = exc.status if exc.status in (400, 401, 403, 404, 409, 429) else 502
    return JSONResponse({"detail": exc.detail}, status_code=status)


@app.get("/healthz")
def healthz() -> dict:
    return {"ok": True}


async def _space_for(space_id: str, me: str) -> dict:
    try:
        space = await svc.core("GET", f"/v1/spaces/{space_id}")
    except Upstream as exc:
        raise HTTPException(404, "no such space") from exc
    if me not in space["members"]:
        raise HTTPException(404, "no such space")
    return space


# ---------------------------------------------------------------- people, inbox and spaces


@app.get("/api/me")
async def me(user: str = Depends(current_user)) -> dict:
    p = await svc.core("GET", f"/v1/principals/{user}")
    return {
        "principal_id": p["principal_id"],
        "display_name": p["display_name"],
        "is_compliance": bool(p.get("is_compliance", False)),
        "roles": p.get("roles", []),
    }


@app.get("/api/people")
async def people(q: str = "", user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/principals", params={"q": q, "limit": 20})


@app.get("/api/inbox")
async def inbox(user: str = Depends(current_user)) -> dict:
    return await svc.core("GET", "/v1/inbox", params={"principal_id": user})


@app.get("/api/spaces")
async def spaces(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/spaces", params={"principal_id": user})


class CheckInvite(BaseModel):
    candidate: str
    existing_members: list[str] = Field(default_factory=list)
    space_id: str | None = None


@app.post("/api/spaces/check-invite")
async def check_invite(body: CheckInvite, user: str = Depends(current_user)) -> dict:
    """Checks ONLY Cedar barrier rules for a specific invite (never accepts arbitrary colleague lists — M3)."""
    if body.space_id:
        await _space_for(body.space_id, user)
    return await svc.core(
        "POST",
        "/v1/spaces/check-invite",
        json={"inviter": user, "candidate": body.candidate, "space_id": body.space_id},
    )


class NewRoom(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    members: list[str] = Field(default_factory=list)


@app.post("/api/spaces", status_code=201)
async def new_room(body: NewRoom, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        "/v1/spaces",
        json={
            "kind": "private",
            "name": body.name,
            "created_by": user,
            "members": [m for m in body.members if m != user],
        },
    )


@app.get("/api/spaces/{space_id}")
async def space(space_id: str, user: str = Depends(current_user)) -> dict:
    s = await _space_for(space_id, user)
    ids = ",".join(s["members"])
    rows = await svc.core("GET", "/v1/principals", params={"ids": ids}) if ids else []
    names = {p["principal_id"]: p["display_name"] for p in rows}
    return {**s, "people": [{"principal_id": m, "display_name": names.get(m, m)} for m in s["members"]]}


@app.post("/api/spaces/{space_id}/join")
async def join(space_id: str, user: str = Depends(current_user)) -> dict:
    """Division spaces only: you join yourself if you meet the space's policy."""
    listed = {s["space_id"]: s for s in await svc.core("GET", "/v1/spaces", params={"principal_id": user})}
    if space_id not in listed or listed[space_id]["kind"] != "division":
        raise HTTPException(404, "no such space")
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/members", json={"principal_id": user, "added_by": user}
    )


class Invite(BaseModel):
    principal_id: str


@app.post("/api/spaces/{space_id}/members")
async def invite(space_id: str, body: Invite, user: str = Depends(current_user)) -> dict:
    s = await _space_for(space_id, user)
    if s["kind"] != "private":
        raise HTTPException(400, "only private rooms take invitations")
    return await svc.core(
        "POST", f"/v1/spaces/{space_id}/members", json={"principal_id": body.principal_id, "added_by": user}
    )


@app.delete("/api/spaces/{space_id}/members/me")
async def leave(space_id: str, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    return await svc.core("DELETE", f"/v1/spaces/{space_id}/members/{user}")


# ---------------------------------------------------------------- messages, threads, sharing and live updates


@app.get("/api/spaces/{space_id}/messages")
async def messages(
    space_id: str, thread_root_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    await _space_for(space_id, user)
    params: dict[str, str] = {"viewer": user}
    if thread_root_id:
        params["thread_root_id"] = thread_root_id
    return await svc.core("GET", f"/v1/spaces/{space_id}/messages", params=params)


class Post(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    thread_root_id: str | None = None


@app.post("/api/spaces/{space_id}/messages", status_code=201)
async def post(space_id: str, body: Post, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    return await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=payload)


class ShareBody(BaseModel):
    target_space_id: str


@app.post("/api/messages/{message_id}/share")
async def share_message(message_id: str, body: ShareBody, user: str = Depends(current_user)) -> dict:
    """Share an item into another space after core's flow check against the destination's epoch."""
    await _space_for(body.target_space_id, user)
    return await svc.core(
        "POST",
        f"/v1/messages/{message_id}/share",
        json={"target_space_id": body.target_space_id, "shared_by": user},
    )


def _ws_origin_ok(ws: WebSocket) -> bool:
    origin = ws.headers.get("origin")
    if not origin:
        return True
    host = ws.headers.get("host", "")
    parsed = urlparse(origin)
    return bool(parsed.netloc) and parsed.netloc.lower() == host.lower()


@app.websocket("/api/spaces/{space_id}/live")
async def live(ws: WebSocket, space_id: str) -> None:
    """Real-time room stream: sub-50ms token & tool-activity deltas plus immediate message/file/approval updates."""
    if not _ws_origin_ok(ws):
        await ws.close(code=4403)
        return
    try:
        user = ws_user(ws)
        await _space_for(space_id, user)
    except HTTPException:
        await ws.close(code=4404)
        return
    await ws.accept()
    seen: dict[str, int] = {}
    approvals: set[str] = set()
    files_sig: tuple[str, ...] = ()
    interval = float(os.environ.get("CONCLAVE_LIVE_INTERVAL", "1.0"))
    send_lock = asyncio.Lock()
    wake = asyncio.Event()
    stop_flag = asyncio.Event()

    async def send_safe(payload: dict) -> bool:
        async with send_lock:
            try:
                await ws.send_json(payload)
                return True
            except (WebSocketDisconnect, RuntimeError):
                stop_flag.set()
                return False

    async def sync_snapshot(*, force_files: bool = False) -> bool:
        nonlocal approvals, files_sig
        try:
            msgs = await svc.core(
                "GET", f"/v1/spaces/{space_id}/messages", params={"viewer": user, "limit": 100}
            )
            mine = await svc.core("GET", "/v1/approvals", params={"principal_id": user})
            arts = await svc.core("GET", f"/v1/spaces/{space_id}/artifacts", params={"viewer": user})
        except Upstream:
            stop_flag.set()
            try:
                await ws.close(code=4403)
            except RuntimeError:
                pass
            return False
        fresh = [m for m in msgs if seen.get(m["message_id"]) != m.get("reply_count", 0)]
        for m in fresh:
            seen[m["message_id"]] = m.get("reply_count", 0)
        pending = {a["approval_id"] for a in mine}
        cur_files = tuple(a["artifact_id"] for a in arts)
        if fresh or pending != approvals or cur_files != files_sig or force_files:
            approvals = pending
            files_sig = cur_files
            return await send_safe({"messages": fresh, "approvals": mine, "files": arts})
        return True

    async def sse_relay() -> None:
        try:
            while not stop_flag.is_set():
                try:
                    async for ev in svc.core_sse(f"/v1/spaces/{space_id}/live-stream", params={"viewer": user}):
                        if stop_flag.is_set():
                            return
                        etype = ev.get("type")
                        if etype == "revoked":
                            stop_flag.set()
                            try:
                                await ws.close(code=4403)
                            except RuntimeError:
                                pass
                            return
                        if etype == "stream":
                            if not await send_safe({"stream": ev}):
                                return
                        elif etype == "space_event":
                            wake.set()
                except Upstream as exc:
                    if exc.status in (403, 404):
                        stop_flag.set()
                        try:
                            await ws.close(code=4403)
                        except RuntimeError:
                            pass
                        return
                    await asyncio.sleep(0.5)
                except (httpx.HTTPError, OSError, RuntimeError):
                    if stop_flag.is_set():
                        return
                    await asyncio.sleep(0.5)
        except asyncio.CancelledError:
            return

    async def sync_loop() -> None:
        try:
            if not await sync_snapshot():
                return
            while not stop_flag.is_set():
                try:
                    await asyncio.wait_for(wake.wait(), timeout=max(interval, 0.25))
                    wake.clear()
                except TimeoutError:
                    pass
                if stop_flag.is_set():
                    return
                if not await sync_snapshot():
                    return
        except asyncio.CancelledError:
            return

    relay_task = asyncio.create_task(sse_relay())
    sync_task = asyncio.create_task(sync_loop())
    stop_waiter = asyncio.create_task(stop_flag.wait())
    recv_task: asyncio.Task | None = None
    try:
        while not stop_flag.is_set():
            recv_task = asyncio.create_task(ws.receive())
            done, _ = await asyncio.wait({recv_task, stop_waiter}, return_when=asyncio.FIRST_COMPLETED)
            if recv_task in done:
                if recv_task.cancelled():
                    break
                exc = recv_task.exception()
                if exc is not None:
                    if isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError, RuntimeError)):
                        break
                    raise exc
                msg = recv_task.result()
                recv_task = None
                if msg.get("type") == "websocket.disconnect":
                    break
            else:
                recv_task.cancel()
                await asyncio.gather(recv_task, return_exceptions=True)
                recv_task = None
                break
    except (WebSocketDisconnect, asyncio.CancelledError):
        pass
    finally:
        stop_flag.set()
        wake.set()
        tasks: list[asyncio.Task] = [relay_task, sync_task, stop_waiter]
        if recv_task is not None and not recv_task.done():
            tasks.append(recv_task)
        for t in tasks:
            t.cancel()
        try:
            await asyncio.gather(*tasks, return_exceptions=True)
        except asyncio.CancelledError:
            pass


# ---------------------------------------------------------------- runs


ArtifactId = Annotated[str, Field(pattern=r"^art_[a-z0-9]+$")]


class RunIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=8000)
    role: str = "lead"
    thread_root_id: str | None = None
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=10)


@app.post("/api/spaces/{space_id}/runs", status_code=201)
async def start_run(space_id: str, body: RunIn, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    if body.thread_root_id:
        # Validate thread_root_id belongs to this space BEFORE starting a workflow (N6).
        msgs = await svc.core("GET", f"/v1/spaces/{space_id}/messages", params={"viewer": user, "limit": 200})
        if not any(m["message_id"] == body.thread_root_id for m in msgs):
            raise HTTPException(404, "unknown thread")
    attached: list[dict] = []
    for aid in body.artifact_ids:
        try:
            art = await svc.core("GET", f"/v1/artifacts/{aid}", params={"viewer": user})
        except Upstream as exc:
            raise HTTPException(404, "unknown attached file") from exc
        if art["space_id"] != space_id:
            raise HTTPException(404, "unknown attached file")
        attached.append(
            {
                "artifact_id": art["artifact_id"],
                "name": art["name"],
                "kind": art["kind"],
                "size_bytes": art.get("size_bytes"),
                "page_count": art.get("page_count"),
            }
        )
    effective_prompt = body.prompt
    if attached:
        desc = ", ".join(
            f"{a['name']} (artifact_id={a['artifact_id']}, kind={a['kind']}"
            + (f", pages={a['page_count']}" if a.get("page_count") else "")
            + ")"
            for a in attached
        )
        effective_prompt = f"{body.prompt}\n\n[Attached room files: {desc}]"
    run_payload: dict = {"space_id": space_id, "requested_by": user, "prompt": effective_prompt, "role": body.role}
    if body.thread_root_id:
        run_payload["thread_root_id"] = body.thread_root_id
    run = await svc.agents_call("POST", "/v1/runs", json=run_payload)
    msg_body: dict = {"prompt": body.prompt, "role": body.role}
    if attached:
        msg_body["attachments"] = attached
    msg_payload: dict = {
        "author": user,
        "kind": "task",
        "body": msg_body,
        "task_id": run["task_id"],
    }
    if body.thread_root_id:
        msg_payload["thread_root_id"] = body.thread_root_id
    await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=msg_payload)
    return run


@app.get("/api/spaces/{space_id}/tasks")
async def space_tasks(space_id: str, user: str = Depends(current_user)) -> list[dict]:
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/tasks", params={"viewer": user})


async def _task_for(task_id: str, user: str) -> dict:
    """Fetch a task only if the user is a member AND (for private rooms) joined at or before its epoch (M1)."""
    try:
        task = await svc.core("GET", f"/v1/tasks/{task_id}", params={"viewer": user})
    except Upstream as exc:
        raise HTTPException(404, "no such task") from exc
    await _space_for(task["space_id"], user)
    return task


@app.get("/api/runs/{task_id}")
async def run_state(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    try:
        state = await svc.agents_call("GET", f"/v1/runs/{task_id}")
    except Upstream:
        state = None
    return {
        "task_id": task_id,
        "status": task["status"],
        "requested_by": task["requested_by"],
        "role": task["agent_role"],
        "workflow": state,
    }


@app.get("/api/runs/{task_id}/details")
async def run_details(task_id: str, user: str = Depends(current_user)) -> dict:
    await _task_for(task_id, user)
    details = await svc.core("GET", f"/v1/tasks/{task_id}/details", params={"viewer": user})
    try:
        wf = await svc.agents_call("GET", f"/v1/runs/{task_id}")
    except Upstream:
        wf = None
    return {**details, "workflow": wf}


class SteerIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@app.post("/api/runs/{task_id}/steer", status_code=202)
async def steer_run(task_id: str, body: SteerIn, user: str = Depends(current_user)) -> dict:
    """Any member of the room can steer a running task in that room."""
    await _task_for(task_id, user)
    return await svc.agents_call(
        "POST", f"/v1/runs/{task_id}/steer", json={"author": user, "text": body.text}
    )


@app.post("/api/runs/{task_id}/cancel", status_code=202)
async def cancel_run(task_id: str, user: str = Depends(current_user)) -> dict:
    task = await _task_for(task_id, user)
    if task["requested_by"] != user:
        if task["requested_by"].startswith("svc:"):
            p = await svc.core("GET", f"/v1/principals/{user}")
            if not p.get("active", True):
                raise HTTPException(403, "account is inactive")
            space = await svc.core("GET", f"/v1/spaces/{task['space_id']}")
            roles = p.get("roles", [])
            is_plat = any(r["role"] == "platform_admin" for r in roles)
            div_id = space.get("division_id")
            is_div = bool(
                div_id
                and any(
                    r["role"] == "division_admin" and r["scope_id"] in ("*", div_id) for r in roles
                )
            )
            if not (is_plat or is_div):
                raise HTTPException(
                    403, "division_admin or platform_admin role required to cancel a scheduled run"
                )
        else:
            raise HTTPException(403, "only the person who asked can stop this")
    return await svc.agents_call("POST", f"/v1/runs/{task_id}/cancel")


# ---------------------------------------------------------------- approvals


@app.get("/api/approvals")
async def my_approvals(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/approvals", params={"principal_id": user})


@app.get("/api/approvals/{approval_id}")
async def get_approval(approval_id: str, user: str = Depends(current_user)) -> dict:
    """Full approval payload (including full email draft body) — readable ONLY by the approver or Compliance (C1)."""
    return await svc.core("GET", f"/v1/approvals/{approval_id}", params={"viewer": user})


class DecisionIn(BaseModel):
    allow: bool


@app.post("/api/approvals/{approval_id}")
async def decide(approval_id: str, body: DecisionIn, user: str = Depends(current_user)) -> dict:
    """Core records the decision (enforcing stage role & separation of duties); wake agent only once final stage settles."""
    decided = await svc.core(
        "POST", f"/v1/approvals/{approval_id}/decide", json={"principal_id": user, "allow": body.allow}
    )
    if decided.get("status") != "pending":
        try:
            await svc.agents_call("POST", f"/v1/approvals/{approval_id}/decided")
        except Upstream:
            pass  # nothing waiting yet; the agent reads the decision when it next asks
    return decided


# ---------------------------------------------------------------- artifacts


@app.get("/api/spaces/{space_id}/artifacts")
async def artifacts(space_id: str, user: str = Depends(current_user)) -> list[dict]:
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/artifacts", params={"viewer": user})


@app.post("/api/spaces/{space_id}/files", status_code=201)
async def upload_file(
    space_id: str,
    file: Annotated[UploadFile, File(...)],
    post_message: Annotated[bool, Form()] = True,
    caption: Annotated[str | None, Form()] = None,
    user: str = Depends(current_user),
) -> dict:
    """Upload a PDF, Excel (.xlsx), CSV, Markdown, text, or JSON file directly into a room."""
    sp = await _space_for(space_id, user)
    buf = bytearray()
    while True:
        chunk = await file.read(262_144)
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, f"file exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit")
    data = bytes(buf)
    try:
        parsed = await asyncio.to_thread(parse_upload, file.filename or "upload", data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    uri = await write_artifact(space_id, int(sp["current_epoch"]), parsed.name, data)
    try:
        return await svc.core(
            "POST",
            f"/v1/spaces/{space_id}/uploads",
            json={
                "uploaded_by": user,
                "uri": uri,
                "name": parsed.name,
                "kind": parsed.kind,
                "size_bytes": len(data),
                "page_count": parsed.page_count,
                "meta": parsed.meta,
                "chunks": parsed.chunks,
                "post_message": post_message,
                "caption": caption,
            },
        )
    except BaseException:
        # Clean up stored object if core rejects registration (e.g. 403) so no orphan remains (L7).
        await delete_artifact(uri)
        raise


@app.get("/api/spaces/{space_id}/files/{artifact_id}/preview")
async def preview_uploaded_file(
    space_id: str, artifact_id: str, user: str = Depends(current_user)
) -> dict:
    await _space_for(space_id, user)
    return await svc.core("GET", f"/v1/spaces/{space_id}/uploads/{artifact_id}", params={"viewer": user})


@app.get("/api/artifacts/{artifact_id}")
async def download(artifact_id: str, user: str = Depends(current_user)) -> Response:
    try:
        # Passing viewer enforces membership, private-room joined_epoch, AND viewer_permitted in core (Low).
        art = await svc.core("GET", f"/v1/artifacts/{artifact_id}", params={"viewer": user})
        await _space_for(art["space_id"], user)
        allowed = (
            await svc.policy_call(
                "POST", "/v1/flow-check", json={"label_ids": art["label_ids"], "readers": [user]}
            )
        )["allowed"]
    except (Upstream, HTTPException) as exc:
        raise HTTPException(404, "no such file") from exc
    if not allowed:
        raise HTTPException(404, "no such file")
    data = await read_artifact(art["uri"])
    fname = _safe_filename(art["name"])
    media = mimetypes.guess_type(fname)[0] or "application/octet-stream"
    return Response(
        data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{fname}"'}
    )


# ---------------------------------------------------------------- compliance: wall-crossings, releases, lineage, audit


async def _require_compliance_user(user: str) -> None:
    p = await svc.core("GET", f"/v1/principals/{user}")
    if not p.get("active", True):
        raise HTTPException(403, "account is inactive")
    if not p.get("is_compliance"):
        raise HTTPException(403, "compliance officer authority required")


class WallCrossingBody(BaseModel):
    principal_id: str
    space_id: str
    purpose: str = Field(min_length=3, max_length=1000)
    duration_hours: int = Field(default=72, ge=1, le=720)


class WallCrossingDecideBody(BaseModel):
    allow: bool
    duration_hours: int | None = Field(default=None, ge=1, le=720)


@app.post("/api/wall-crossings", status_code=201)
async def request_wall_crossing(body: WallCrossingBody, user: str = Depends(current_user)) -> dict:
    await _space_for(body.space_id, user)
    return await svc.core(
        "POST",
        "/v1/wall-crossings",
        json={
            "principal_id": body.principal_id,
            "space_id": body.space_id,
            "requested_by": user,
            "purpose": body.purpose,
            "duration_hours": body.duration_hours,
        },
    )


@app.get("/api/wall-crossings")
async def list_wall_crossings(status: str | None = None, user: str = Depends(current_user)) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if status:
        params["status"] = status
    return await svc.core("GET", "/v1/wall-crossings", params=params)


@app.post("/api/wall-crossings/{crossing_id}/decide")
async def decide_wall_crossing(
    crossing_id: str, body: WallCrossingDecideBody, user: str = Depends(current_user)
) -> dict:
    return await svc.core(
        "POST",
        f"/v1/wall-crossings/{crossing_id}/decide",
        json={
            "approver": user,
            "allow": body.allow,
            "duration_hours": body.duration_hours,
            "auto_join": True,
        },
    )


@app.post("/api/wall-crossings/{crossing_id}/revoke")
async def revoke_wall_crossing(crossing_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/wall-crossings/{crossing_id}/revoke", json={"revoked_by": user})


class ReleaseBody(BaseModel):
    source_message_id: str
    target_space_id: str
    redacted_text: str = Field(min_length=1, max_length=16000)
    justification: str = Field(min_length=3, max_length=2000)


@app.post("/api/releases", status_code=201)
async def request_release(body: ReleaseBody, user: str = Depends(current_user)) -> dict:
    await _space_for(body.target_space_id, user)
    return await svc.core(
        "POST",
        "/v1/releases",
        json={
            "source_message_id": body.source_message_id,
            "target_space_id": body.target_space_id,
            "requested_by": user,
            "redacted_text": body.redacted_text,
            "justification": body.justification,
        },
    )


@app.get("/api/releases")
async def list_releases(status: str | None = None, user: str = Depends(current_user)) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if status:
        params["status"] = status
    return await svc.core("GET", "/v1/releases", params=params)


@app.post("/api/releases/{release_id}/decide")
async def decide_release(release_id: str, body: DecisionIn, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST", f"/v1/releases/{release_id}/decide", json={"approver": user, "allow": body.allow}
    )


@app.get("/api/lineage")
async def lineage(
    message_id: str | None = None,
    artifact_id: str | None = None,
    task_id: str | None = None,
    approval_id: str | None = None,
    user: str = Depends(current_user),
) -> dict:
    params: dict[str, str] = {"viewer": user}
    if message_id:
        params["message_id"] = message_id
    if artifact_id:
        params["artifact_id"] = artifact_id
    if task_id:
        params["task_id"] = task_id
    if approval_id:
        params["approval_id"] = approval_id
    return await svc.core("GET", "/v1/lineage", params=params)


_ALLOWED_CITATION_SERVERS = frozenset({"store1", "docs", "room_files", "crm", "sandbox"})


@app.get("/api/citations")
async def get_citation(
    server: str,
    object_ref: str,
    message_id: str | None = None,
    task_id: str | None = None,
    user: str = Depends(current_user),
) -> dict:
    """Click-to-Verify Citation Drawer: returns exact passage, SQL row, CRM note, or sandbox cell + inputs,
    re-checked live in core against `viewer_permitted`."""
    # C1: Strict server allow-list + traversal rejection + query-parameter forwarding (zero path interpolation!).
    srv = (server or "").strip()
    ref = (object_ref or "").strip()
    if srv not in _ALLOWED_CITATION_SERVERS:
        raise HTTPException(400, "unsupported citation server")
    if (
        not ref
        or len(ref) > 256
        or ref in (".", "..")
        or ".." in ref.split("/")
        or any(ord(ch) < 32 or ord(ch) == 127 for ch in ref)
    ):
        raise HTTPException(400, "invalid citation object_ref")
    params: dict[str, str] = {"server": srv, "object_ref": ref, "viewer": user}
    if message_id:
        params["message_id"] = message_id
    if task_id:
        params["task_id"] = task_id
    return await svc.core("GET", "/v1/citations", params=params)


@app.get("/api/audit/exports")
async def audit_exports(user: str = Depends(current_user)) -> list[dict]:
    await _require_compliance_user(user)
    return await svc.core("GET", "/v1/audit/exports")


@app.post("/api/audit/export")
async def audit_export_now(user: str = Depends(current_user)) -> dict:
    await _require_compliance_user(user)
    return await svc.core("POST", "/v1/audit/export")


@app.get("/api/audit/verify")
async def audit_verify(user: str = Depends(current_user)) -> dict:
    await _require_compliance_user(user)
    return await svc.core("GET", "/v1/audit/verify")


# ---------------------------------------------------------------- admin configuration (platform, division, approval policies, playbooks)


async def _require_any_admin(user: str) -> dict:
    p = await svc.core("GET", f"/v1/principals/{user}")
    if not p.get("active", True):
        raise HTTPException(403, "account is inactive")
    roles = p.get("roles", [])
    if not roles and not p.get("is_compliance"):
        raise HTTPException(403, "admin role required")
    return p


async def _require_platform_or_compliance_user(user: str) -> dict:
    p = await svc.core("GET", f"/v1/principals/{user}")
    if not p.get("active", True):
        raise HTTPException(403, "account is inactive")
    role_names = {r["role"] for r in p.get("roles", [])}
    if not (p.get("is_compliance") or "platform_admin" in role_names or "compliance_admin" in role_names):
        raise HTTPException(403, "platform_admin or compliance_admin role required")
    return p


@app.get("/api/config/platform")
async def get_platform_config(user: str = Depends(current_user)) -> dict:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/config/platform")


@app.get("/api/config/platform/history")
async def get_platform_config_history(user: str = Depends(current_user)) -> list[dict]:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/config/platform/history")


@app.post("/api/config/platform")
async def update_platform_config(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/config/platform", json={**body, "actor": user})


@app.get("/api/connectors")
async def list_connectors(user: str = Depends(current_user)) -> list[dict]:
    await _require_platform_or_compliance_user(user)
    return await svc.core("GET", "/v1/connectors")


@app.post("/api/connectors")
async def upsert_connector(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/connectors", json={**body, "actor": user})


@app.get("/api/divisions")
async def list_divisions(user: str = Depends(current_user)) -> list[dict]:
    await _require_any_admin(user)
    return await svc.core("GET", "/v1/divisions", params={"viewer": user})


@app.patch("/api/divisions/{division_id}")
async def patch_division(division_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/divisions/{division_id}", json={**body, "actor": user})


@app.post("/api/divisions/{division_id}/spaces", status_code=201)
async def create_division_space(division_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/divisions/{division_id}/spaces", json={**body, "actor": user})


@app.post("/api/spaces/{space_id}/admission/preview")
async def preview_admission(space_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", f"/v1/spaces/{space_id}/admission/preview", json={**body, "actor": user})


@app.patch("/api/spaces/{space_id}/admission")
async def update_admission(space_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/spaces/{space_id}/admission", json={**body, "actor": user})


@app.get("/api/approval-policies")
async def list_approval_policies(user: str = Depends(current_user)) -> list[dict]:
    await _require_any_admin(user)
    return await svc.core("GET", "/v1/approval-policies", params={"viewer": user})


@app.post("/api/approval-policies", status_code=201)
async def upsert_approval_policy(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/approval-policies", json={**body, "actor": user})


@app.patch("/api/approval-policies/{policy_id}")
async def toggle_approval_policy(policy_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/approval-policies/{policy_id}", json={**body, "actor": user})


@app.post("/api/policies/simulate-approval")
async def simulate_approval(body: dict, user: str = Depends(current_user)) -> dict:
    await _require_any_admin(user)
    return await svc.core("POST", "/v1/policies/simulate-approval", json={**body, "actor": user})


@app.get("/api/playbooks")
async def list_playbooks(
    division_id: str | None = None, space_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if division_id:
        params["division_id"] = division_id
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/playbooks", params=params)


def _schedule_id_for(pb: dict) -> str:
    div = pb.get("division_id")
    return f"conclave-playbook:div:{div}:{pb['slug']}" if div else f"conclave-playbook:global:{pb['slug']}"


async def _sync_schedule_best_effort(pb: dict) -> dict | None:
    try:
        return await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    except Upstream:
        return None


@app.post("/api/playbooks", status_code=201)
async def create_playbook(body: dict, user: str = Depends(current_user)) -> dict:
    created = await svc.core("POST", "/v1/playbooks", json={**body, "actor": user})
    # Always sync (including when schedule_cron was cleared on a new version, deleting any prior schedule — H5).
    await _sync_schedule_best_effort(created)
    return created


@app.patch("/api/playbooks/{playbook_id}/schedule")
async def toggle_playbook_schedule(playbook_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    updated = await svc.core("PATCH", f"/v1/playbooks/{playbook_id}/schedule", json={**body, "actor": user})
    await _sync_schedule_best_effort(updated)
    return updated


@app.get("/api/schedules")
async def list_schedules(user: str = Depends(current_user)) -> list[dict]:
    """Return live Temporal Schedule states filtered strictly to playbooks the caller can view."""
    await _require_any_admin(user)
    pbs = await svc.core("GET", "/v1/playbooks", params={"viewer": user})
    visible_ids = sorted({_schedule_id_for(pb) for pb in pbs})
    if not visible_ids:
        return []
    try:
        all_scheds = await svc.agents_call("GET", "/v1/schedules", params={"ids": ",".join(visible_ids)})
    except Upstream:
        return []
    visible_set = set(visible_ids)
    return [s for s in all_scheds if s.get("schedule_id") in visible_set]


@app.post("/api/playbooks/{playbook_id}/trigger-schedule", status_code=202)
async def trigger_playbook_schedule_now(playbook_id: str, user: str = Depends(current_user)) -> dict:
    """Immediately fire a playbook's Temporal Schedule (division_admin for that division or platform_admin)."""
    p = await _require_any_admin(user)
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    roles = p.get("roles", [])
    is_plat = any(r["role"] == "platform_admin" for r in roles)
    is_div = pb.get("division_id") and any(
        r["role"] == "division_admin" and r["scope_id"] in ("*", pb["division_id"]) for r in roles
    )
    if not (is_plat or is_div):
        raise HTTPException(403, "division_admin or platform_admin role required to trigger schedules")
    if not pb.get("schedule_cron"):
        raise HTTPException(400, "playbook has no schedule configured")
    if not pb.get("space_id"):
        raise HTTPException(400, "playbook has no target space_id")
    if not pb.get("schedule_enabled"):
        raise HTTPException(409, "playbook schedule is paused")
    # Ensure playbook_id is the latest version for (division_id, slug) so stale versions never overwrite live schedules (H4).
    latest_list = await svc.core("GET", "/v1/playbooks", params={"viewer": user})
    latest = next(
        (
            x
            for x in latest_list
            if x.get("division_id") == pb.get("division_id") and x.get("slug") == pb.get("slug")
        ),
        None,
    )
    if latest and latest["playbook_id"] != pb["playbook_id"]:
        raise HTTPException(409, "cannot trigger schedule for a superseded playbook version")
    # Ensure the schedule exists in Temporal before triggering.
    await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    sched_id = _schedule_id_for(pb)
    return await svc.agents_call("POST", f"/v1/schedules/{quote(sched_id, safe='')}/trigger")


@app.get("/api/playbooks/{playbook_id}/runs")
async def list_playbook_runs(
    playbook_id: str, limit: int = 20, user: str = Depends(current_user)
) -> list[dict]:
    return await svc.core(
        "GET", f"/v1/playbooks/{playbook_id}/runs", params={"viewer": user, "limit": str(limit)}
    )


class PlaybookRunBody(BaseModel):
    space_id: str | None = None
    input: str = Field(default="", max_length=4000)


@app.post("/api/playbooks/{playbook_id}/run", status_code=201)
async def run_playbook(playbook_id: str, body: PlaybookRunBody, user: str = Depends(current_user)) -> dict:
    """Instantiate a declarative playbook as a tracked playbook_run + live task (with automatic diffing)."""
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    if pb.get("space_id") and body.space_id and body.space_id != pb["space_id"]:
        raise HTTPException(403, "cannot override pinned playbook space_id")
    target_space = body.space_id or pb.get("space_id")
    if not target_space:
        raise HTTPException(400, "space_id is required")
    await _space_for(target_space, user)
    return await svc.agents_call(
        "POST",
        f"/v1/playbooks/{playbook_id}/run",
        json={"space_id": target_space, "requested_by": user, "input": body.input},
    )


# ---------------------------------------------------------------- Teams / Slack channel bridges & Adaptive Cards


@app.get("/api/admin/division-spaces")
async def list_admin_division_spaces(user: str = Depends(current_user)) -> list[dict]:
    return await svc.core("GET", "/v1/admin/division-spaces", params={"viewer": user})


@app.get("/api/channel-bindings")
async def list_channel_bindings(
    space_id: str | None = None, user: str = Depends(current_user)
) -> list[dict]:
    params: dict[str, str] = {"viewer": user}
    if space_id:
        params["space_id"] = space_id
    return await svc.core("GET", "/v1/channel-bindings", params=params)


@app.post("/api/channel-bindings", status_code=201)
async def create_channel_binding(body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("POST", "/v1/channel-bindings", json={**body, "actor": user})


@app.patch("/api/channel-bindings/{binding_id}")
async def patch_channel_binding(binding_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core("PATCH", f"/v1/channel-bindings/{binding_id}", json={**body, "actor": user})


@app.delete("/api/channel-bindings/{binding_id}")
async def delete_channel_binding(binding_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core("DELETE", f"/v1/channel-bindings/{binding_id}", params={"actor": user})


@app.post("/api/channel-bindings/{binding_id}/confirm-link")
async def confirm_channel_link(binding_id: str, body: dict, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        f"/v1/channel-bindings/{binding_id}/confirm-link",
        json={"actor": user, "external_user_id": str(body.get("external_user_id") or "")},
    )


@app.post("/api/channel-bindings/{binding_id}/rotate-secret")
async def rotate_channel_secret(binding_id: str, user: str = Depends(current_user)) -> dict:
    return await svc.core(
        "POST",
        f"/v1/channel-bindings/{binding_id}/rotate-secret",
        json={"actor": user},
    )


@app.get("/api/channel-bindings/{binding_id}/deliveries")
async def list_channel_deliveries(
    binding_id: str, limit: int = 25, user: str = Depends(current_user)
) -> list[dict]:
    return await svc.core(
        "GET", f"/v1/channel-bindings/{binding_id}/deliveries", params={"viewer": user, "limit": str(limit)}
    )


@app.post("/api/bridges/{provider}/webhook")
async def bridge_webhook(
    provider: str,
    request: Request,
    x_conclave_bridge_signature: str | None = Header(default=None),
    x_conclave_bridge_timestamp: str | None = Header(default=None),
) -> dict:
    """Inbound HMAC-verified Teams / Slack interactive Adaptive Card & channel webhook.

    Authenticates via HMAC-SHA256 signature + replay window (never trusts caller headers or display names),
    enforces conclave-core membership, epoch, barrier, and multi-stage SoD rules, and wakes Temporal on approvals.
    """
    if provider not in ("teams", "slack"):
        raise HTTPException(404, "unknown bridge provider")
    if not x_conclave_bridge_signature or not x_conclave_bridge_timestamp:
        raise HTTPException(401, "missing bridge webhook signature or timestamp")
    raw_bytes = await request.body()
    try:
        raw_text = raw_bytes.decode("utf-8")
        payload = await request.json()
    except Exception as exc:
        raise HTTPException(400, "invalid JSON payload") from exc
    if not isinstance(payload, dict) or not payload.get("binding_id") or not payload.get("external_user_id"):
        raise HTTPException(400, "binding_id and external_user_id are required")

    res = await svc.core(
        "POST",
        f"/v1/bridges/{provider}/callback",
        json={
            "binding_id": payload["binding_id"],
            "timestamp": x_conclave_bridge_timestamp,
            "signature": x_conclave_bridge_signature,
            "raw_body": raw_text,
        },
    )
    decided_id = (res.get("approval") or {}).get("approval_id")
    if res.get("action") == "approval_decide" and res.get("wake_agents") and decided_id:
        try:
            await svc.agents_call("POST", f"/v1/approvals/{decided_id}/decided")
        except Upstream:
            pass
    elif res.get("action") == "ask":
        run = await svc.agents_call(
            "POST",
            "/v1/runs",
            json={
                "space_id": res["space_id"],
                "requested_by": res["principal_id"],
                "prompt": res["prompt"],
                "role": "lead",
            },
        )
        await svc.core(
            "POST",
            f"/v1/spaces/{res['space_id']}/messages",
            json={
                "author": res["principal_id"],
                "kind": "task",
                "body": {"prompt": res["prompt"], "role": "lead", "via_bridge": provider},
                "task_id": run["task_id"],
            },
        )
        res["run"] = run
    return res


# ---------------------------------------------------------------- the web app

WEB = Path(os.environ.get("CONCLAVE_WEB_DIR", Path(__file__).resolve().parents[4] / "web" / "dist" / "browser"))
if (WEB / "index.html").is_file():

    @app.get("/{path:path}", include_in_schema=False)
    async def web(path: str) -> FileResponse:
        """The Angular app: real files as they are, anything else gets index.html (client-side routes)."""
        target = (WEB / path).resolve()
        if path and target.is_file() and target.is_relative_to(WEB.resolve()):
            return FileResponse(target)
        return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})


def main() -> None:
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")), proxy_headers=True)
