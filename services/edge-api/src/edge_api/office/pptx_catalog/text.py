from __future__ import annotations

import re

from edge_api.office.pptx_catalog.limits import _CTRL_RE, _STOPWORDS, _WS_RE


def _clean(raw: str | None, max_len: int) -> str:
    if not raw:
        return ""
    s = _CTRL_RE.sub("", str(raw))
    s = _WS_RE.sub(" ", s)
    s = re.sub(r" {2,}", " ", s).strip()
    return s[:max_len]


def _slug_icon(raw: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", raw.lower()).strip("_")
    return s[:48] or "corp_icon"


def _icon_tokens(raw: str) -> list[str]:
    toks = [t for t in re.findall(r"[a-z0-9]+", raw.lower()) if len(t) >= 2 and t not in _STOPWORDS]
    return list(dict.fromkeys(toks))
