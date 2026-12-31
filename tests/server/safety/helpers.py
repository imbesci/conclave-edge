"""Requests that must not get through, and work that must stay small: paths, other websites, sign-in, run progress,
stored files, temp space, memory and the live connection."""

from __future__ import annotations

ANA, BEN = {"X-Conclave-User": "ana"}, {"X-Conclave-User": "ben"}


def _room(client, name="Safety room", members=("ben",)) -> str:
    r = client.post("/api/spaces", headers=ANA, json={"name": name, "members": list(members)})
    assert r.status_code == 201, r.text
    return r.json()["space_id"]
