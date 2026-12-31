from __future__ import annotations

import asyncio
import logging
from urllib.parse import quote

import httpx
from fastapi import HTTPException

from edge_api.clients.services import Upstream
from edge_api.deps import ThinkingLevel, _space_for, svc

log = logging.getLogger("conclave.edge.deps")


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
                log.warning(
                    "run %s has no card in its room and could not be stopped yet: %s", run["task_id"], exc
                )
        raise


async def _validate_thread(space_id: str, user: str, thread_root_id: str | None) -> None:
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


async def _load_all_attached(space_id: str, user: str, unique_aids) -> list[dict]:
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

    unique_aids = list(dict.fromkeys(artifact_ids or []))

    if thread_root_id and unique_aids:
        _, attached = await asyncio.gather(
            _validate_thread(space_id, user, thread_root_id), _load_all_attached(space_id, user, unique_aids)
        )
    elif thread_root_id:
        await _validate_thread(space_id, user, thread_root_id)
        attached = []
    else:
        attached = await _load_all_attached(space_id, user, unique_aids)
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
        from edge_api.routes.features import effective_features_for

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
