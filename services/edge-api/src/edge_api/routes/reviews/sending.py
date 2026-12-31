from __future__ import annotations

from datetime import UTC, datetime

import httpx
from fastapi import Depends

from edge_api.auth.current import current_user
from edge_api.clients.services import Upstream
from edge_api.deps import _space_for, svc
from edge_api.room_runs import _launch_room_run
from edge_api.routes.reviews.router import router
from edge_api.routes.reviews.schemas import AddressIn, SendIn


def _address_payload(user: str, body: AddressIn | SendIn) -> dict:
    payload: dict = {"author": user, "text": body.text, "to": body.to}
    if body.role is not None:
        payload["role"] = body.role
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    if body.artifact_ids:
        payload["artifact_ids"] = list(body.artifact_ids)
    return payload


@router.post("/api/spaces/{space_id}/address")
async def address_message(space_id: str, body: AddressIn, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    return await svc.core("POST", f"/v1/spaces/{space_id}/address", json=_address_payload(user, body))


@router.post("/api/spaces/{space_id}/send", status_code=201)
async def send_message(space_id: str, body: SendIn, user: str = Depends(current_user)) -> dict:
    """Send a message to people or ask the agent — core decides, so a message to people never starts a run."""
    sp = await _space_for(space_id, user)
    decision = await svc.core("POST", f"/v1/spaces/{space_id}/address", json=_address_payload(user, body))

    if decision["to"] == "agent":
        run = await _launch_room_run(
            space_id,
            user,
            prompt=body.text,
            display_prompt=body.text,
            role=decision.get("role") or "lead",
            thread_root_id=body.thread_root_id,
            artifact_ids=body.artifact_ids,
            model_id=body.model_id,
            thinking_level=body.thinking_level,
            check_answer=body.check_answer,
            can_ask=body.can_ask,
            space=sp,
        )
        return {
            "to": "agent",
            "role": decision.get("role") or "lead",
            "mentions": decision.get("mentions") or [],
            "run": run,
        }

    msg_payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.artifact_ids:
        msg_payload["artifact_ids"] = list(body.artifact_ids)
    if body.thread_root_id:
        msg_payload["thread_root_id"] = body.thread_root_id
    created = await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=msg_payload)
    try:
        msg = await svc.core(
            "GET",
            f"/v1/spaces/{space_id}/messages/{created['message_id']}",
            params={"viewer": user},
            timeout=5.0,
        )
    except (Upstream, httpx.HTTPError, OSError):
        body_out: dict = dict(msg_payload["body"])
        if body.artifact_ids:
            body_out["attachments"] = list(body.artifact_ids)
        msg = {
            **created,
            "space_id": space_id,
            "author": user,
            "kind": "chat",
            "body": body_out,
            "task_id": None,
            "thread_root_id": body.thread_root_id,
            "created_at": datetime.now(UTC).isoformat(),
        }
    return {"to": "people", "role": None, "mentions": decision.get("mentions") or [], "message": msg}
