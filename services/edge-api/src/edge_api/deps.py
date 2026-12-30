"""Shared edge service clients, authorization guards, ID patterns, and room run launcher."""

from __future__ import annotations

import asyncio
import contextvars
import logging
import re
from contextlib import contextmanager
from typing import Annotated, Literal
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field

from .clients import Services, Upstream

log = logging.getLogger("conclave.edge.deps")

svc = Services()

# Per-HTTP-request memoization cache for `_space_for(space_id, viewer)`; bound & cleared by `_RequestScopeMiddleware`.
_REQUEST_SPACE_CACHE: contextvars.ContextVar[dict[tuple[str, str], dict] | None] = contextvars.ContextVar(
    "conclave_edge_request_space_cache", default=None
)


@contextmanager
def request_space_cache():
    token = _REQUEST_SPACE_CACHE.set({})
    try:
        yield
    finally:
        _REQUEST_SPACE_CACHE.reset(token)

ArtifactId = Annotated[str, Field(pattern=r"^art_[a-z0-9]+$")]
ThinkingLevel = Literal["off", "minimal", "low", "medium", "high", "xhigh", "max"]
MAX_ATTACHED_ARTIFACTS = 50


class RunIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=16_500)
    role: str = "lead"
    thread_root_id: str | None = None
    artifact_ids: list[ArtifactId] = Field(default_factory=list, max_length=MAX_ATTACHED_ARTIFACTS)
    model_id: str | None = Field(default=None, max_length=200)
    thinking_level: ThinkingLevel | None = None
    check_answer: bool = False
    can_ask: bool = False


class DecisionIn(BaseModel):
    allow: bool
    reason: str | None = Field(default=None, max_length=1000)


_MEM_ID_RE = re.compile(r"^mem_[a-z0-9]+$")
_SKILL_ID_RE = re.compile(r"^skl_[a-z0-9_]+$")
_ART_ID_RE = re.compile(r"^art_[a-z0-9]+$")
_CMT_ID_RE = re.compile(r"^cmt_[a-z0-9]+$")
_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{2,80}$")


async def _space_for(space_id: str, me: str) -> dict:
    cache = _REQUEST_SPACE_CACHE.get()
    key = (space_id, me)
    if cache is not None:
        hit = cache.get(key)
        if hit is not None:
            return hit
    try:
        space = await svc.core("GET", f"/v1/spaces/{quote(space_id, safe='')}", params={"viewer": me})
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(404, "no such space") from exc
        if exc.status == 403:
            raise HTTPException(403, exc.detail) from exc
        raise
    if me not in space["members"]:
        raise HTTPException(404, "no such space")
    if cache is not None:
        cache[key] = space
    return space


async def _require_active_user(user: str) -> dict:
    try:
        p = await svc.core("GET", f"/v1/principals/{quote(user, safe='')}")
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(403, "unknown principal") from exc
        raise
    if not p.get("active", True):
        raise HTTPException(403, "account is inactive")
    return p


async def _task_for(task_id: str, user: str) -> dict:
    """Fetch a task only if the user is a member AND (for private rooms) joined at or before its epoch (M1)."""
    try:
        task = await svc.core("GET", f"/v1/tasks/{task_id}", params={"viewer": user})
    except Upstream as exc:
        if exc.status == 404:
            raise HTTPException(404, "no such task") from exc
        if exc.status == 403:
            raise HTTPException(403, exc.detail) from exc
        raise
    await _space_for(task["space_id"], user)
    return task


async def post_run_card(space_id: str, run: dict, message: dict) -> None:
    """Post the room's card for a run that has just started. If that fails, stop the run: nobody could follow or stop it
    without its card, and the person will ask again."""
    try:
        await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=message)
    except Exception:
        for wait in (0, 1, 3):
            await asyncio.sleep(wait)
            try:
                await svc.agents_call("POST", f"/v1/runs/{run['task_id']}/cancel")
                break
            except (Upstream, httpx.HTTPError, OSError) as exc:
                log.warning("run %s has no card in its room and could not be stopped yet: %s", run["task_id"], exc)
        raise


async def _launch_room_run(
    space_id: str,
    user: str,
    *,
    prompt: str,
    display_prompt: str,
    role: str = "lead",
    thread_root_id: str | None = None,
    artifact_ids: list[str] | None = None,
    source_taint_label_ids: list[int] | None = None,
    model_id: str | None = None,
    thinking_level: ThinkingLevel | None = None,
    check_answer: bool = False,
    can_ask: bool = False,
    extra_msg_body: dict | None = None,
    space: dict | None = None,
) -> dict:
    """Shared launcher for ad-hoc runs and slash-command skill runs (validates thread + attachments once)."""
    if space is None:
        await _space_for(space_id, user)

    async def _validate_thread() -> None:
        if not thread_root_id:
            return
        try:
            root_msg = await svc.core(
                "GET",
                f"/v1/spaces/{space_id}/messages/{quote(thread_root_id, safe='')}",
                params={"viewer": user},
            )
        except Upstream as exc:
            if exc.status in (403, 404):
                raise HTTPException(404, "unknown thread") from exc
            raise
        if root_msg.get("thread_root_id") is not None:
            raise HTTPException(404, "unknown thread")

    unique_aids = list(dict.fromkeys(artifact_ids or []))

    async def _load_all_attached() -> list[dict]:
        if not unique_aids:
            return []
        sem = asyncio.Semaphore(10)

        async def _load_attached(aid: str) -> dict:
            async with sem:
                try:
                    art = await svc.core("GET", f"/v1/artifacts/{aid}", params={"viewer": user})
                except Upstream as exc:
                    raise HTTPException(404, "unknown attached file") from exc
                if art["space_id"] != space_id:
                    raise HTTPException(404, "unknown attached file")
                return {
                    "artifact_id": art["artifact_id"],
                    "name": art["name"],
                    "kind": art["kind"],
                    "size_bytes": art.get("size_bytes"),
                    "page_count": art.get("page_count"),
                }

        return list(await asyncio.gather(*(_load_attached(aid) for aid in unique_aids)))

    if thread_root_id and unique_aids:
        _, attached = await asyncio.gather(_validate_thread(), _load_all_attached())
    elif thread_root_id:
        await _validate_thread()
        attached = []
    else:
        attached = await _load_all_attached()
    effective_prompt = prompt
    if attached:
        desc = ", ".join(
            f"{a['name']} (artifact_id={a['artifact_id']}, kind={a['kind']}"
            + (f", pages={a['page_count']}" if a.get("page_count") else "")
            + ")"
            for a in attached
        )
        effective_prompt = f"{prompt}\n\n[Attached room files: {desc}]"
    clean_model = (model_id or "").strip() or None
    if clean_model or thinking_level or role == "analyst" or check_answer or can_ask:
        from .routes.features import effective_features_for

        eff_feats = await effective_features_for(user, space_id=space_id)
        if not eff_feats.get("model_picker", True):
            clean_model = None
            thinking_level = None
        if role == "analyst" and not eff_feats.get("sandbox_python", True):
            role = "lead"
        if not eff_feats.get("verification", True):
            check_answer = False
        if not eff_feats.get("agent_questions", True):
            can_ask = False
    title_prompt = display_prompt.strip()[:2000]
    if attached and title_prompt:
        file_names = ", ".join(a["name"] for a in attached[:5])
        title_prompt = f"{title_prompt} (Files: {file_names})"[:2000]
    run_payload: dict = {"space_id": space_id, "requested_by": user, "prompt": effective_prompt, "role": role}
    if title_prompt:
        run_payload["title_prompt"] = title_prompt
    if thread_root_id:
        run_payload["thread_root_id"] = thread_root_id
    if attached:
        run_payload["source_artifact_ids"] = [a["artifact_id"] for a in attached]
    if source_taint_label_ids:
        run_payload["source_taint_label_ids"] = sorted({int(x) for x in source_taint_label_ids})
    if clean_model:
        run_payload["model_id"] = clean_model
    if thinking_level:
        run_payload["thinking_level"] = thinking_level
    if check_answer:
        run_payload["check_answer"] = True
    # Only when the page itself says that it shows questions. One left open since before they existed would show an empty
    # message, and the run would wait for an answer that nobody knows to give.
    if can_ask:
        run_payload["can_ask"] = True
    run = await svc.agents_call("POST", "/v1/runs", json=run_payload)
    msg_body: dict = {"prompt": display_prompt[:16_500], "role": role}
    if clean_model:
        msg_body["model_id"] = clean_model
    if thinking_level:
        msg_body["thinking_level"] = thinking_level
    if extra_msg_body:
        msg_body.update(extra_msg_body)
    msg_payload: dict = {
        "author": user,
        "kind": "task",
        "body": msg_body,
        "task_id": run["task_id"],
    }
    if attached:
        msg_payload["artifact_ids"] = [a["artifact_id"] for a in attached]
    if thread_root_id:
        msg_payload["thread_root_id"] = thread_root_id
    await post_run_card(space_id, run, msg_payload)
    return run


def holds(person: dict, *permissions: str, division_id: str | None = None) -> bool:
    """Whether this person holds any of ``permissions`` for the firm, or for ``division_id``."""
    return any(
        p["permission"] in permissions and ("*" in p["scopes"] or (division_id and division_id in p["scopes"]))
        for p in person.get("permissions", [])
    )


async def _require_permission(user: str, *permissions: str) -> dict:
    p = await _require_active_user(user)
    if not holds(p, *permissions):
        raise HTTPException(403, "your role doesn't allow this")
    return p


async def _require_any_admin(user: str) -> dict:
    """Anybody with something to look after, if only in one division."""
    p = await _require_active_user(user)
    if not p.get("permissions"):
        raise HTTPException(403, "your role doesn't allow this")
    return p


# Whoever looks after part of the platform for the firm, or oversees it, may read how it is set up. Never secrets.
PLATFORM_READERS = (
    "models.manage",
    "keys.manage",
    "connectors.manage",
    "notifications.manage",
    "safety.pause",
    "policies.platform",
    "policies.compliance",
    "barriers.manage",
    "sharing.relax",
    "audit.view",
    "oversight.read",
)


async def _require_platform_reader(user: str) -> dict:
    return await _require_permission(user, *PLATFORM_READERS)
