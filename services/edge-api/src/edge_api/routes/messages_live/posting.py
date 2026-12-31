from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Query
from pydantic import BaseModel, Field

from edge_api.auth.current import current_user
from edge_api.deps import _space_for, svc
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.messages_live.router import router


class Post(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    thread_root_id: str | None = None


class ShareBody(BaseModel):
    target_space_id: str


register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages",
            guard="space",
            user_key="viewer",
            query={"thread_root_id": (str | None, None)},
            omit_falsy=("thread_root_id",),
            response_model=list[dict],
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/messages/page",
            guard="space",
            user_key="viewer",
            query={
                "before": (Annotated[str | None, Query(max_length=200)], None),
                "after": (Annotated[str | None, Query(max_length=200)], None),
                "around": (Annotated[str | None, Query(max_length=120)], None),
                "thread_root_id": (Annotated[str | None, Query(max_length=120)], None),
                "limit": (Annotated[int, Query(ge=1, le=200)], 60),
            },
        ),
        ProxySpec(
            "POST",
            "/api/messages/{message_id}/share",
            body=ShareBody,
            space_in_body="target_space_id",
            user_key="shared_by",
        ),
    ],
)


@router.post("/api/spaces/{space_id}/messages", status_code=201)
async def post(space_id: str, body: Post, user: str = Depends(current_user)) -> dict:
    await _space_for(space_id, user)
    payload: dict = {"author": user, "kind": "chat", "body": {"text": body.text}}
    if body.thread_root_id:
        payload["thread_root_id"] = body.thread_root_id
    return await svc.core("POST", f"/v1/spaces/{space_id}/messages", json=payload)
