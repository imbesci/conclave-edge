from __future__ import annotations

import math
import re

from fastapi import HTTPException

from edge_api.deps import _ART_ID_RE, _CMT_ID_RE

_RVW_ID_RE = re.compile(r"^rvw_[a-z0-9]+$")


_MSG_ID_RE = re.compile(r"^msg_[a-z0-9]+$")


_TEXT_MODES = frozenset({"markdown", "html", "svg", "mermaid", "chart", "text", "csv", "json"})


_OFFICE_MODES = frozenset({"docx", "xlsx", "pptx"})


_ART_CHK = {"artifact_id": (_ART_ID_RE, 400, "invalid artifact id")}


_ART_CMT_CHK = {**_ART_CHK, "comment_id": (_CMT_ID_RE, 400, "invalid artifact or comment id")}


_RVW_CHK = {"review_id": (_RVW_ID_RE, 400, "invalid review id")}


_MSG_CHK = {"message_id": (_MSG_ID_RE, 400, "invalid message id")}


def _check_anchor_shape(anchor: dict) -> None:
    if len(anchor) > 16 or any(
        not isinstance(k, str)
        or len(k) > 64
        or not isinstance(v, (str, int, float, bool, type(None)))
        or (isinstance(v, str) and len(v) > 1000)
        or (isinstance(v, float) and not math.isfinite(v))
        for k, v in anchor.items()
    ):
        raise HTTPException(400, "comment anchor must be a flat map of scalar values")


def _infer_mode(art: dict) -> str:
    explicit = str(art.get("render_mode") or "").lower()
    if explicit and explicit != "file":
        return explicit
    name = str(art.get("name") or "").lower()
    kind = str(art.get("kind") or "").lower()
    if kind in _TEXT_MODES | _OFFICE_MODES:
        return kind
    for ext, mode in (
        (".docx", "docx"),
        (".xlsx", "xlsx"),
        (".pptx", "pptx"),
        (".potx", "pptx"),
        (".md", "markdown"),
        (".markdown", "markdown"),
        (".html", "html"),
        (".htm", "html"),
        (".svg", "svg"),
        (".mmd", "mermaid"),
        (".mermaid", "mermaid"),
        (".chart.json", "chart"),
        (".csv", "csv"),
        (".json", "json"),
        (".txt", "text"),
    ):
        if name.endswith(ext):
            return mode
    return "file"
