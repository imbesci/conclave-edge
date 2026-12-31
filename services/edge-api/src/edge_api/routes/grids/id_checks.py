from __future__ import annotations

import re

from edge_api.deps import _ART_ID_RE

_GRID_ID_RE = re.compile(r"^grd_[a-z0-9]+$")


_ROW_ID_RE = re.compile(r"^grw_[a-z0-9]+$")


_COL_ID_RE = re.compile(r"^gcl_[a-z0-9]+$")


_SET_ID_RE = re.compile(r"^[a-z0-9_-]{3,80}$")


_GRID_CHK = {"grid_id": (_GRID_ID_RE, 400, "invalid grid id")}


_GRID_ROW_CHK = {**_GRID_CHK, "row_id": (_ROW_ID_RE, 400, "invalid row id")}


_GRID_COL_CHK = {**_GRID_CHK, "column_id": (_COL_ID_RE, 400, "invalid column id")}


_GRID_CELL_CHK = {**_GRID_ROW_CHK, "column_id": (_COL_ID_RE, 400, "invalid column id")}


_SET_CHK = {"set_id": (_SET_ID_RE, 400, "invalid question set id")}


_ART_CHK = {"artifact_id": (_ART_ID_RE, 400, "invalid artifact id")}
