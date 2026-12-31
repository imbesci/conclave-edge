from __future__ import annotations

from typing import Literal

from edge_api.background.file_reader import wake_reader
from edge_api.proxy import ProxySpec, register_proxy_routes
from edge_api.routes.grids.id_checks import (
    _ART_CHK,
    _GRID_CELL_CHK,
    _GRID_CHK,
    _GRID_COL_CHK,
    _GRID_ROW_CHK,
    _SET_CHK,
)
from edge_api.routes.grids.router import router
from edge_api.routes.grids.schemas import (
    GridAskAgainBody,
    GridCellChangeBody,
    GridColumnPatchBody,
    GridColumnsBody,
    GridColumnsOrderBody,
    GridCreateBody,
    GridRenameBody,
    GridRowsBody,
    GridStopBody,
    KnownFilesBody,
    QuestionSetBody,
)

register_proxy_routes(
    router,
    [
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/files",
            guard="space",
            user_key="viewer",
            query={
                "q": (str, ""),
                "state": (Literal["", "waiting", "reading", "ready", "no_text", "failed"], ""),
                "usable": (bool, False),
                "limit": (int, 100),
                "offset": (int, 0),
            },
            bool_as_str=True,
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/files/known",
            guard="space",
            body=KnownFilesBody,
            user_key="viewer",
        ),
        ProxySpec(
            "GET",
            "/api/spaces/{space_id}/files/{artifact_id}/text",
            core_path="/v1/spaces/{space_id}/uploads/{artifact_id}/text",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            query={
                "page": (int | None, None),
                "from_ord": (int | None, None),
                "before_ord": (int | None, None),
                "find": (str | None, None),
                "limit": (int, 40),
            },
            strip_query=("find",),
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/files/{artifact_id}/read-again",
            core_path="/v1/spaces/{space_id}/uploads/{artifact_id}/read-again",
            guard="space",
            id_checks=_ART_CHK,
            user_key="viewer",
            after=lambda _res: wake_reader(),
        ),
        ProxySpec("GET", "/api/question-sets", user_key="viewer", response_model=list[dict]),
        ProxySpec(
            "POST",
            "/api/question-sets",
            status_code=201,
            body=QuestionSetBody,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec(
            "PUT",
            "/api/question-sets/{set_id}",
            id_checks=_SET_CHK,
            body=QuestionSetBody,
            space_in_body="space_id",
            user_key="actor",
        ),
        ProxySpec("DELETE", "/api/question-sets/{set_id}", id_checks=_SET_CHK, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/grids",
            user_key="viewer",
            space_in_query=True,
            query={"space_id": (str | None, None), "limit": (int, 60)},
            omit_falsy=("space_id",),
            response_model=list[dict],
        ),
        ProxySpec(
            "POST",
            "/api/spaces/{space_id}/grids",
            status_code=201,
            guard="space",
            body=GridCreateBody,
            user_key="created_by",
        ),
        ProxySpec("GET", "/api/grids/{grid_id}", id_checks=_GRID_CHK, user_key="viewer"),
        ProxySpec(
            "PATCH", "/api/grids/{grid_id}", id_checks=_GRID_CHK, body=GridRenameBody, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/grids/{grid_id}", id_checks=_GRID_CHK, user_key="actor"),
        ProxySpec(
            "GET",
            "/api/grids/{grid_id}/rows",
            id_checks=_GRID_CHK,
            user_key="viewer",
            query={"offset": (int, 0), "limit": (int, 100), "since": (str | None, None)},
        ),
        ProxySpec(
            "POST", "/api/grids/{grid_id}/rows", id_checks=_GRID_CHK, body=GridRowsBody, user_key="actor"
        ),
        ProxySpec("DELETE", "/api/grids/{grid_id}/rows/{row_id}", id_checks=_GRID_ROW_CHK, user_key="actor"),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/columns",
            id_checks=_GRID_CHK,
            body=GridColumnsBody,
            user_key="actor",
        ),
        ProxySpec(
            "PATCH",
            "/api/grids/{grid_id}/columns/{column_id}",
            id_checks=_GRID_COL_CHK,
            body=GridColumnPatchBody,
            user_key="actor",
        ),
        ProxySpec(
            "DELETE", "/api/grids/{grid_id}/columns/{column_id}", id_checks=_GRID_COL_CHK, user_key="actor"
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/columns/order",
            id_checks=_GRID_CHK,
            body=GridColumnsOrderBody,
            user_key="actor",
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/ask-again",
            id_checks=_GRID_CHK,
            body=GridAskAgainBody,
            user_key="actor",
        ),
        ProxySpec(
            "POST", "/api/grids/{grid_id}/stop", id_checks=_GRID_CHK, body=GridStopBody, user_key="actor"
        ),
        ProxySpec(
            "GET",
            "/api/grids/{grid_id}/cells/{row_id}/{column_id}",
            id_checks=_GRID_CELL_CHK,
            user_key="viewer",
        ),
        ProxySpec(
            "POST",
            "/api/grids/{grid_id}/cells/{row_id}/{column_id}",
            id_checks=_GRID_CELL_CHK,
            body=GridCellChangeBody,
            exclude_none=True,
            user_key="actor",
        ),
    ],
)
