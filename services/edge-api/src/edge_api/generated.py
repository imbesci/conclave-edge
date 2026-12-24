"""Store a file a feature built, then register it through that feature's own core endpoint."""

from __future__ import annotations

import asyncio
from typing import Any

from .clients import delete_artifact, write_artifact
from .deps import svc
from .uploads import parse_upload


async def save_generated(*, space_id: str, epoch: int, filename: str, data: bytes, path: str, body: dict[str, Any]) -> Any:
    """Write ``data`` and POST ``{**body, "file": {...}}`` to core ``path``.

    That endpoint takes a ``StoredFile`` as ``file``, decides the labels from what went into it, and calls
    ``save_artifact``. If it refuses, the stored bytes are removed again.
    """
    parsed = await asyncio.to_thread(parse_upload, filename, data)
    uri = await write_artifact(space_id, epoch, parsed.name, data)
    file = {
        "uri": uri,
        "name": parsed.name,
        "kind": parsed.kind,
        "size_bytes": len(data),
        "page_count": parsed.page_count,
        "meta": parsed.meta,
        "chunks": parsed.chunks,
        "notice": parsed.notice,
    }
    try:
        return await svc.core("POST", path, json={**body, "file": file})
    except BaseException:
        await delete_artifact(uri)
        raise
