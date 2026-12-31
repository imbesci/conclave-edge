from __future__ import annotations

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.deps import _ART_ID_RE, _SAFE_ID_RE, _space_for, svc
from edge_api.routes.artifacts_files.router import router


@router.get("/api/spaces/{space_id}/diff/files")
async def diff_space_files(
    space_id: str, left_id: str, right_id: str, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(left_id) or not _ART_ID_RE.fullmatch(right_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/diff/files",
        params={"left_id": left_id, "right_id": right_id, "viewer": user},
    )


@router.get("/api/spaces/{space_id}/diff/artifacts")
async def diff_space_artifacts(
    space_id: str, left_id: str, right_id: str, user: str = Depends(current_user)
) -> dict:
    if not _ART_ID_RE.fullmatch(left_id) or not _ART_ID_RE.fullmatch(right_id):
        raise HTTPException(400, "invalid artifact id")
    await _space_for(space_id, user)
    return await svc.core(
        "GET",
        f"/v1/spaces/{space_id}/diff/artifacts",
        params={"left_id": left_id, "right_id": right_id, "viewer": user},
    )


@router.get("/api/playbooks/{playbook_id}/diff")
async def diff_playbook_runs(
    playbook_id: str, left_run_id: str, right_run_id: str, user: str = Depends(current_user)
) -> dict:
    if not (
        _SAFE_ID_RE.fullmatch(playbook_id)
        and _SAFE_ID_RE.fullmatch(left_run_id)
        and _SAFE_ID_RE.fullmatch(right_run_id)
    ):
        raise HTTPException(400, "invalid playbook or run id")
    return await svc.core(
        "GET",
        f"/v1/playbooks/{playbook_id}/diff",
        params={"left_run_id": left_run_id, "right_run_id": right_run_id, "viewer": user},
    )
