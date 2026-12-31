from __future__ import annotations

import os
import tempfile
from pathlib import Path

from tests.helpers import as_user
from tests.rooms.basics.helpers import _intern_label


def test_files_download_only_for_people_who_can_read_them(client, stack, room):
    core, s = stack["core"], stack["session"]
    shared = _intern_label(stack, all_of=["credit"])
    falcon = _intern_label(stack, all_of=["deal-falcon"])
    folder = Path(tempfile.mkdtemp(dir=os.environ["CONCLAVE_ARTIFACT_BASE"].removeprefix("file://")))
    (folder / "x.csv").write_text("a,b\n1,2\n")
    epoch = client.get(f"/api/spaces/{room}", headers=as_user("ana")).json()["current_epoch"]

    def make(label: int) -> str:
        return core.post(
            f"{s}/v1/artifacts",
            json={
                "space_id": room,
                "epoch": epoch,
                "label_ids": [label],
                "uri": f"file://{folder}/x.csv",
                "kind": "csv",
                "name": "x.csv",
            },
        ).json()["artifact_id"]

    ok, secret = make(shared), make(falcon)
    r = client.get(f"/api/artifacts/{ok}", headers=as_user("ben"))
    assert r.status_code == 200 and r.content == b"a,b\n1,2\n"
    assert client.get(f"/api/artifacts/{secret}", headers=as_user("ben")).status_code == 404
    assert client.get(f"/api/artifacts/{ok}", headers=as_user("chloe")).status_code == 404
    listed = {
        a["artifact_id"] for a in client.get(f"/api/spaces/{room}/artifacts", headers=as_user("ben")).json()
    }
    assert ok in listed and secret not in listed


def test_division_spaces_are_joined_by_policy(client):
    listed = {s["space_id"]: s for s in client.get("/api/spaces", headers=as_user("ben")).json()}
    assert listed["div-credit"]["member"] is False and "div-eq" not in listed
    assert client.post("/api/spaces/div-eq/join", headers=as_user("ben")).status_code == 404
    assert client.get("/api/spaces/div-credit/messages", headers=as_user("ben")).status_code == 404
    assert client.post("/api/spaces/div-credit/join", headers=as_user("ben")).status_code == 200
    assert client.get("/api/spaces/div-credit/messages", headers=as_user("ben")).status_code == 200


def test_invitations_respect_core(client, room):
    assert (
        client.post(
            f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("chloe")
        ).status_code
        == 404
    )
    r = client.post(f"/api/spaces/{room}/members", json={"principal_id": "chloe"}, headers=as_user("ana"))
    assert r.status_code == 200 and r.json()["changed"] is True
    assert client.get(f"/api/spaces/{room}", headers=as_user("chloe")).status_code == 200
