from __future__ import annotations

from edge_api.clients.services import Upstream
from edge_api.deps import svc


def _schedule_id_for(pb: dict) -> str:
    div = pb.get("division_id")
    return f"conclave-playbook:div:{div}:{pb['slug']}" if div else f"conclave-playbook:global:{pb['slug']}"


async def _sync_schedule_best_effort(pb: dict) -> dict | None:
    try:
        return await svc.agents_call("POST", "/v1/schedules/sync", json=pb)
    except Upstream:
        return None
