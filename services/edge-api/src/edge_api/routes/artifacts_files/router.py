"""Room uploads, unified artifact drawer CRUD/versioning/comments/revise, and document/run diffs."""

from __future__ import annotations

from fastapi import APIRouter

from edge_api.deps import _ART_ID_RE

router = APIRouter()


_ART_404 = {"artifact_id": (_ART_ID_RE, 404, "no such file")}
