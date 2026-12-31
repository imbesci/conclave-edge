"""Data rooms, background file extraction, zip expansion, review grids, and Excel export through conclave-edge."""

from __future__ import annotations

from tests.helpers import as_user


def _upload_file(
    client,
    room: str,
    name: str,
    data: bytes,
    who: str = "ana",
    *,
    mime: str = "application/pdf",
    endpoint: str = "files",
    **form: str,
):
    return client.post(
        f"/api/spaces/{room}/{endpoint}",
        files={"file": (name, data, mime)},
        data=form or None,
        headers=as_user(who),
    )
