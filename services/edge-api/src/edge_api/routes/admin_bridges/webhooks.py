from __future__ import annotations

import json
from typing import Any

from fastapi import Header, HTTPException, Request

from edge_api.clients.services import Upstream
from edge_api.deps import svc
from edge_api.room_runs import post_run_card
from edge_api.routes.admin_bridges.router import router


async def _read_capped_body(request: Request, max_bytes: int, err_msg: str) -> bytes:
    cl = request.headers.get("content-length")
    if cl:
        try:
            if int(cl) > max_bytes:
                raise HTTPException(413, err_msg)
        except ValueError:
            pass
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(413, err_msg)
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/api/bridges/{provider}/webhook")
async def bridge_webhook(
    provider: str,
    request: Request,
    x_conclave_bridge_signature: str | None = Header(default=None),
    x_conclave_bridge_timestamp: str | None = Header(default=None),
) -> dict[str, Any]:
    """Inbound HMAC-verified Teams interactive Adaptive Card & channel webhook."""
    if provider != "teams":
        raise HTTPException(404, "unknown bridge provider")
    if not x_conclave_bridge_signature or not x_conclave_bridge_timestamp:
        raise HTTPException(401, "missing bridge webhook signature or timestamp")
    raw_bytes = await _read_capped_body(request, 262_144, "webhook payload exceeds 256 KB limit")
    try:
        raw_text = raw_bytes.decode("utf-8")
        payload = json.loads(raw_text)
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
        await post_run_card(
            res["space_id"],
            run,
            {
                "author": res["principal_id"],
                "kind": "task",
                "body": {"prompt": res["prompt"], "role": "lead", "via_bridge": provider},
                "task_id": run["task_id"],
            },
        )
        res["run"] = run
    return res
