"""Every agent run that goes on, for whoever may manage runs, and stopping one. Core decides who that is and what they
may read; the agents add whether anything still happens in each run."""

from __future__ import annotations

import logging
from datetime import datetime
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import current_user
from ..clients import Upstream
from ..deps import svc

log = logging.getLogger("conclave.edge.admin_runs")
router = APIRouter()

# A run changes hands between workers within a minute or two, and a retry waits for up to two.
LOST_SECONDS = 5 * 60
# Few steps take this long. It may be a long calculation, or an agent that hangs.
QUIET_SECONDS = 10 * 60


class StopRunIn(BaseModel):
    reason: str = Field(default="", max_length=500)


def _state(run: dict, seen: dict | None, now: datetime) -> tuple[str, int | None]:
    """How the run stands, and for how many seconds nothing new has come from it."""
    if run["waits_for_approval"]:
        return "waiting_approval", None
    if run["waits_for_answer"]:
        return "waiting_answer", None
    if seen is None:
        return "unknown", None
    last = datetime.fromisoformat(seen.get("lastStepAt") or run["created_at"])
    quiet = max(0, int((now - last).total_seconds()))
    if not seen["held"] and quiet >= LOST_SECONDS:
        return ("lost" if seen["steps"] else "not_started"), quiet
    return ("quiet" if quiet >= QUIET_SECONDS else "working"), quiet


@router.get("/api/admin/runs")
async def running(user: str = Depends(current_user)) -> dict:
    got = await svc.core("GET", "/v1/admin/runs", params={"viewer": user})
    activity: dict | None = {}
    if got["runs"]:
        try:
            ids = [r["task_id"] for r in got["runs"]]
            activity = (await svc.agents_call("POST", "/v1/runs/activity", json={"task_ids": ids}))["runs"]
        except (Upstream, httpx.HTTPError, OSError) as exc:
            log.warning("the agents service did not say what its runs are doing: %s", exc)
            activity = None
    now = datetime.fromisoformat(got["now"])
    runs = []
    for r in got["runs"]:
        seen = activity.get(r["task_id"], {"held": False, "steps": 0}) if activity is not None else None
        state, quiet = _state(r, seen, now)
        # Only the tool's name: what it was called with is what the room is about.
        doing = {"steps": seen["steps"], "tool": seen.get("tool"), "tool_status": seen.get("toolStatus")} if seen else {}
        age = max(0, int((now - datetime.fromisoformat(r["created_at"])).total_seconds()))
        runs.append({**r, **doing, "state": state, "quiet_seconds": quiet, "age_seconds": age})
    return {"runs": runs, "more": got["more"], "agents_reachable": activity is not None}


@router.post("/api/admin/runs/{task_id}/stop")
async def stop(task_id: str, body: StopRunIn, user: str = Depends(current_user)) -> dict:
    """Core ends the run, which holds whatever the agent does. Told here, the agent stops at once; otherwise the agents
    service finds out for itself, and it also ends a run that doesn't react."""
    tid = quote(task_id, safe="")
    await svc.core("POST", f"/v1/admin/runs/{tid}/stop", json={"actor": user, "reason": body.reason})
    try:
        told = (await svc.agents_call("POST", f"/v1/runs/{tid}/cancel")).get("told", True)
    except (Upstream, httpx.HTTPError, OSError) as exc:
        log.warning("run %s is stopped, but its agent could not be told: %s", task_id, exc)
        told = False
    return {"task_id": task_id, "stopped": True, "agent_told": told}
