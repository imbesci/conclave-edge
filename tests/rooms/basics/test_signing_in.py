from __future__ import annotations

from tests.helpers import as_user


def test_sign_in_is_required(client):
    assert client.get("/api/spaces").status_code == 401


def test_rooms_are_invisible_to_outsiders(client, room):
    assert client.get(f"/api/spaces/{room}", headers=as_user("ben")).json()["people"] == [
        {"principal_id": "ana", "display_name": "Ana Reyes"},
        {"principal_id": "ben", "display_name": "Ben Okafor"},
    ]
    assert room not in {s["space_id"] for s in client.get("/api/spaces", headers=as_user("chloe")).json()}
    for path in (f"/api/spaces/{room}", f"/api/spaces/{room}/messages", f"/api/spaces/{room}/artifacts"):
        assert client.get(path, headers=as_user("chloe")).status_code == 404
    assert client.get("/api/spaces/nope", headers=as_user("chloe")).status_code == 404, (
        "missing and hidden look the same"
    )
    assert (
        client.post(f"/api/spaces/{room}/messages", json={"text": "hi"}, headers=as_user("chloe")).status_code
        == 404
    )
