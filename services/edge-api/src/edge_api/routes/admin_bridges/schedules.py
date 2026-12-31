from __future__ import annotations

from urllib.parse import quote

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.clients.services import Upstream
from edge_api.deps import _require_any_admin, _space_for, holds, svc
from edge_api.routes.admin_bridges.router import router
from edge_api.routes.admin_bridges.schedule_sync import _schedule_id_for
from edge_api.routes.admin_bridges.schemas import PlaybookRunBody


@router.get("/api/schedules")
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


@router.post("/api/playbooks/{playbook_id}/trigger-schedule", status_code=202)
async def trigger_playbook_schedule_now(playbook_id: str, user: str = Depends(current_user)) -> dict:
    """Immediately fire a playbook's Temporal Schedule (whoever manages automations there)."""
    p = await _require_any_admin(user)
    pb = await svc.core("GET", f"/v1/playbooks/{playbook_id}", params={"viewer": user})
    if not holds(p, "automations.manage", division_id=pb.get("division_id")):
        raise HTTPException(403, "you need the 'manage automations' permission to start a schedule")
    if not pb.get("schedule_cron"):
        raise HTTPException(400, "playbook has no schedule configured")
    if not pb.get("space_id"):
        raise HTTPException(400, "playbook has no target space_id")
    if not pb.get("schedule_enabled"):
        raise HTTPException(409, "playbook schedule is paused")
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
    await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    return await svc.agents_call("POST", f"/v1/schedules/{quote(_schedule_id_for(pb), safe='')}/trigger")


@router.post("/api/playbooks/{playbook_id}/run", status_code=201)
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
