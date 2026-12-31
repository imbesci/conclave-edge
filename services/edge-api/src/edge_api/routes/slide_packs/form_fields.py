from __future__ import annotations

import contextlib
import json
import re
from typing import Any

from fastapi import Depends, HTTPException

from edge_api.auth.current import current_user
from edge_api.office.pptx_catalog.limits import MAX_TEMPLATE_BYTES

_USER = Depends(current_user)


_PACK_ID_RE = re.compile(r"^spk_[a-z0-9]{6,40}$")


_MAX_LOGO_BYTES = 5_000_000


_MAX_FONT_BYTES = 4_000_000


_MAX_FONTS = 4


_MAX_PACK_TOTAL_BYTES = MAX_TEMPLATE_BYTES


def _check_pack_id(pack_id: str) -> str:
    if not _PACK_ID_RE.fullmatch(pack_id):
        raise HTTPException(404, "slide pack not found")
    return pack_id


def _strip_sha256_prefix(sha: str) -> str:
    """Strip `sha256:` prefix returned by `stream_upload_to_storage` to match core's 64-hex contract (C2)."""
    s = str(sha or "").strip().lower()
    return s.removeprefix("sha256:")


def _parse_bool(raw: Any, default: bool = False) -> bool:
    if raw is None or raw == "":
        return default
    if isinstance(raw, bool):
        return raw
    return str(raw).strip().lower() in ("1", "true", "yes", "on")


def _parse_tags(raw: Any) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()][:16]
    s = str(raw).strip()
    if s.startswith("["):
        with contextlib.suppress(ValueError, TypeError):
            arr = json.loads(s)
            if isinstance(arr, list):
                return [str(x).strip() for x in arr if str(x).strip()][:16]
    return [t.strip() for t in s.split(",") if t.strip()][:16]
