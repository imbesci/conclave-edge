"""Roles, spend and closed rooms through the edge, and what a room's record holds."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import time
import zipfile

from tests.files.test_scanned_pages import TERMS, scan


def u(who: str) -> dict:
    return {"X-Conclave-User": who}


def test_a_role_made_here_opens_only_what_was_ticked(stack, client):
    assert client.get("/api/access/roles", headers=u("ben")).status_code == 403
    assert client.get("/api/audit/exports", headers=u("ben")).status_code == 403
    stack["core"].post(
        f"{stack['session']}/v1/roles", json={"principal_id": "dana", "role": "super_admin", "scope_id": "*"}
    ).raise_for_status()
    mine = client.get("/api/me", headers=u("dana")).json()["permissions"]
    assert {"permission": "roles.manage", "scopes": ["*"]} in mine
    made = client.post(
        "/api/access/roles",
        json={"name": "Auditor", "description": "Reads the log", "permissions": ["audit.view"]},
        headers=u("dana"),
    )
    assert made.status_code == 201, made.text
    role = next(
        r
        for r in client.get("/api/access/roles", headers=u("dana")).json()["roles"]
        if r["name"] == "Auditor"
    )["role_id"]
    url = f"/api/access/roles/{role}"
    client.post(f"{url}/members", json={"principal_id": "ben"}, headers=u("dana")).raise_for_status()
    assert client.get("/api/audit/exports", headers=u("ben")).status_code == 200
    assert client.get("/api/connectors", headers=u("ben")).status_code == 200, (
        "may read the setup, not change it"
    )
    assert (
        client.post(
            "/api/barriers/conflicts", json={"barrier_a": "a", "barrier_b": "b"}, headers=u("ben")
        ).status_code
        == 403
    )
    assert client.get("/api/spend", headers=u("ben")).status_code == 403
    client.put(
        url, json={"name": "Auditor", "permissions": ["audit.view", "spend.view"]}, headers=u("dana")
    ).raise_for_status()
    assert client.get("/api/spend", headers=u("ben")).json()["whole_firm"]
    assert (
        client.put("/api/spend/caps", json={"scope_id": "*", "monthly_usd": 5}, headers=u("ben")).status_code
        == 403
    )
    assert (
        client.delete(f"{url}/members", params={"principal_id": "ben"}, headers=u("dana")).status_code == 200
    )
    assert client.get("/api/audit/exports", headers=u("ben")).status_code == 403
    assert client.delete(url, headers=u("dana")).status_code == 200


def test_a_role_with_models_manage_edits_the_model_lists(stack, client):
    stack["core"].post(
        f"{stack['session']}/v1/roles", json={"principal_id": "dana", "role": "super_admin", "scope_id": "*"}
    ).raise_for_status()
    role = client.post(
        "/api/access/roles",
        json={"name": "Model keeper", "permissions": ["models.manage"]},
        headers=u("dana"),
    )
    assert role.status_code == 201, role.text
    url = f"/api/access/roles/{role.json()['role_id']}"
    arn = "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/a1b2c3d4e5f6"
    model = {
        "id": arn,
        "name": "Team Sonnet",
        "note": "All-rounder.",
        "base_model": "anthropic.claude-sonnet-4-6",
    }
    before = client.get("/api/config/platform", headers=u("dana")).json()
    pool = [*before["model_pools"]["bedrock"], model]
    change = {"model_pools": {"bedrock": pool}, "reason": "team profile"}
    assert client.get("/api/config/platform", headers=u("ben")).status_code == 403
    assert client.post("/api/config/platform", json=change, headers=u("ben")).status_code == 403
    client.post(f"{url}/members", json={"principal_id": "ben"}, headers=u("dana")).raise_for_status()
    try:
        assert client.get("/api/config/platform", headers=u("ben")).status_code == 200
        saved = client.post("/api/config/platform", json=change, headers=u("ben"))
        assert saved.status_code == 200, saved.text
        assert saved.json()["model_pools"]["bedrock"] == pool
        bad = {
            "model_pools": {"bedrock": [*pool, {**model, "id": "arn:aws:s3:::bucket"}]},
            "reason": "not a model",
        }
        r = client.post("/api/config/platform", json=bad, headers=u("ben"))
        assert r.status_code == 400 and "ARN" in r.json()["detail"]
    finally:
        client.post(
            "/api/config/platform",
            json={"model_pools": before["model_pools"], "reason": "put back"},
            headers=u("dana"),
        ).raise_for_status()
        client.delete(url, headers=u("dana")).raise_for_status()


def _record(client, room, who):
    r = client.get(f"/api/spaces/{room}/record.zip", headers=u(who))
    assert r.status_code == 200, r.text
    zf = zipfile.ZipFile(io.BytesIO(r.content))
    assert zf.testzip() is None
    return zf


def test_closing_a_room_and_taking_its_record(stack, client, monkeypatch):
    room = client.post(
        "/api/spaces", json={"kind": "private", "name": "Harbor / close", "members": []}, headers=u("ana")
    ).json()["space_id"]
    post = f"/api/spaces/{room}/messages"
    first = client.post(post, json={"text": "Before <script>alert(1)</script>"}, headers=u("ana"))
    assert first.status_code == 201, first.text
    client.post(
        post, json={"text": "A reply", "thread_root_id": first.json()["message_id"]}, headers=u("ana")
    ).raise_for_status()
    for text in ("one", "two"):
        client.post(
            f"/api/spaces/{room}/files", files={"file": ("Terms.md", f"# {text}".encode())}, headers=u("ana")
        ).raise_for_status()
    client.post(
        f"/api/spaces/{room}/members", json={"principal_id": "ben"}, headers=u("ana")
    ).raise_for_status()
    client.post(post, json={"text": "After Ben came"}, headers=u("ana")).raise_for_status()

    question = {"title": "Law", "question": "Which law governs?", "answer_type": "text"}
    lost = client.post(
        f"/api/spaces/{room}/files", files={"file": ("Lost.md", b"# lost")}, headers=u("ana")
    ).json()["artifact_id"]
    grid = {"title": "Loan review", "questions": [question], "artifact_ids": [lost]}
    client.post(f"/api/spaces/{room}/grids", json=grid, headers=u("ana")).raise_for_status()

    assert client.post(f"/api/spaces/{room}/close", headers=u("ben")).status_code == 403
    closed = client.post(f"/api/spaces/{room}/close", headers=u("ana")).json()
    assert closed["closed_by"] == "Ana Reyes" and closed["can_close"]
    refused = client.post(f"/api/spaces/{room}/files", files={"file": ("x.md", b"# x")}, headers=u("ana"))
    assert refused.status_code == 409 and "closed" in refused.json()["detail"]

    from edge_api.office import room_record

    real, handed = room_record.open_artifact, []

    async def storage(uri):
        size, blocks = await real(uri)
        if b"lost" not in (first := b"".join([b async for b in blocks])):

            async def again():
                yield first

            return size, again()
        handed.append(uri)
        raise RuntimeError("the storage service says no")

    monkeypatch.setattr(room_record, "open_artifact", storage)
    zf = _record(client, room, "ana")
    assert handed, "a file that can't be read is noted and costs nothing else"
    held = {
        "Conversation.html",
        "Record.json",
        "Files/Terms.md",
        "Files/Terms (2).md",
        "Data rooms/Loan review.xlsx",
        "Contents.csv",
    }
    assert held == set(zf.namelist())
    assert {zf.read("Files/Terms.md"), zf.read("Files/Terms (2).md")} == {b"# one", b"# two"}
    page = zf.read("Conversation.html").decode()
    assert (
        "&lt;script&gt;" in page
        and "<script" not in page
        and page.index("A reply") < page.index("After Ben came")
    )
    data = json.loads(zf.read("Record.json"))
    assert data["room"]["closed_by"] == "Ana Reyes" and data["people"]["ben"] == "Ben Okafor"
    for row in csv.DictReader(io.StringIO(zf.read("Contents.csv").decode())):
        if row["File"] == "Files/Lost.md":
            assert "Left out" in row["Note"]
        else:
            assert hashlib.sha256(zf.read(row["File"])).hexdigest() == row["SHA-256"]

    bens = _record(client, room, "ben")
    assert "After Ben came" in bens.read("Conversation.html").decode()
    assert "A reply" not in bens.read("Conversation.html").decode() and not [
        n for n in bens.namelist() if n.startswith("Files/")
    ]
    assert client.get(f"/api/spaces/{room}/record.zip", headers=u("elena")).status_code == 404

    names = client.get("/api/closed-rooms", headers=u("elena")).json()["rooms"]
    assert next(r for r in names if r["space_id"] == room)["name"] == "Harbor / close"
    hold = f"/api/closed-rooms/{room}/hold"
    client.put(hold, json={"held": True, "reason": "Case 7"}, headers=u("elena")).raise_for_status()
    assert client.post(f"/api/spaces/{room}/reopen", headers=u("ana")).status_code == 409
    client.put(hold, json={"held": False}, headers=u("elena")).raise_for_status()
    assert client.post(f"/api/spaces/{room}/reopen", headers=u("ana")).json()["closed_at"] is None


def test_a_scan_uploaded_to_a_room_is_read_with_its_layout(stack, client, tmp_path):
    from edge_api.background.file_reader import drain_pending_files

    path = tmp_path / "Signed.pdf"
    scan(TERMS).save(path, resolution=150)
    r = client.post(
        "/api/spaces/div-credit/files", files={"file": ("Signed.pdf", path.read_bytes())}, headers=u("ana")
    )
    assert r.status_code == 201, r.text
    aid = r.json()["artifact_id"]
    import asyncio

    url = f"/api/spaces/div-credit/files/{aid}/scanned-pages"
    for _ in range(40):
        asyncio.run(drain_pending_files())
        if client.get(url, headers=u("ana")).json()["pages"]:
            break
        time.sleep(0.5)
    assert client.get(url, headers=u("ana")).json() == {"pages": [1]}
    lines = client.get(url, params={"page": 1}, headers=u("ana")).json()["lines"]
    assert any("SOFR plus 325" in line[0] for line in lines)
    text = client.get(f"/api/spaces/div-credit/files/{aid}/text", headers=u("ana")).json()
    assert "4.75 to 1.00" in json.dumps(text) and "check figures" in json.dumps(text)
