"""Bringing files in from SharePoint, OneDrive (a stand-in for Microsoft) and network folders."""

from __future__ import annotations

import base64
import hashlib
import os
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response

from tests.conftest import Served

CLIENT = "00000000-1111-2222-3333-444444444444"
SITE = "firm.sharepoint.com,11111111-1111-1111-1111-111111111111,22222222-2222-2222-2222-222222222222"
ORIGIN = {"origin": "http://testserver"}


def u(who: str) -> dict:
    return {"X-Conclave-User": who, **ORIGIN}


def _file(i: str, name: str, size: int, drive: str = "b!one") -> dict:
    return {
        "id": i,
        "name": name,
        "size": size,
        "file": {},
        "parentReference": {"driveId": drive},
        "lastModifiedDateTime": "2027-01-05T10:00:00Z",
    }


def _folder(i: str, name: str) -> dict:
    return {"id": i, "name": name, "folder": {}, "parentReference": {"driveId": "b!one"}}


def fake_microsoft() -> tuple[FastAPI, dict]:
    app = FastAPI()
    seen: dict = {"codes": {}, "valid": set(), "refresh_ok": True, "asked": [], "downloads": []}

    def tokens(user: str) -> dict:
        n = len(seen["valid"]) + 1
        seen["valid"].add(f"at-{user}-{n}")
        return {"access_token": f"at-{user}-{n}", "refresh_token": f"rt-{user}", "expires_in": 3600}

    @app.post("/{tenant}/oauth2/v2.0/token")
    async def token(tenant: str, request: Request):
        form = {k: v[0] for k, v in parse_qs((await request.body()).decode()).items()}
        if form["client_secret"] != "app-secret":
            return JSONResponse({"error": "invalid_client"}, 401)
        if form["grant_type"] == "refresh_token":
            if not seen["refresh_ok"]:
                return JSONResponse({"error": "invalid_grant"}, 400)
            return tokens(form["refresh_token"].removeprefix("rt-"))
        code = seen["codes"].pop(form["code"], None)
        want = (
            base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest())
            .rstrip(b"=")
            .decode()
        )
        if not code or code["challenge"] != want or code["redirect_uri"] != form["redirect_uri"]:
            return JSONResponse({"error": "invalid_grant"}, 400)
        return tokens(code["user"])

    @app.api_route("/v1.0/{path:path}", methods=["GET", "POST"])
    async def graph(path: str, request: Request):
        who = request.headers.get("authorization", "").removeprefix("Bearer ")
        if who not in seen["valid"]:
            return JSONResponse({"error": {}}, 401)
        seen["asked"].append(f"{path}?{request.url.query}")
        if path == "me":
            return {"mail": "ana@firm.example"}
        if path == "sites":
            return {
                "value": [
                    {"id": SITE, "displayName": "Falcon deal"},
                    {"id": "../../evil", "displayName": "Bad"},
                ]
            }
        if path == f"sites/{SITE}/drives":
            return {"value": [{"id": "b!one", "name": "Documents"}]}
        if path == "drives/b!one/root/children":
            if "skiptoken=p2" in request.url.query:
                return {"value": [_file("f9", "Last.pdf", 5)]}
            onward = f"{request.base_url}v1.0/drives/b!one/root/children?$skiptoken=p2"
            return {
                "value": [
                    _file("f1", "Terms 10.md", 20),
                    _folder("d1", "Legal"),
                    _file("f2", "Terms 2.md", 20),
                    _file("v1", "Call.mp4", 9),
                    {"id": "n", "name": "Notebook", "package": {}, "parentReference": {"driveId": "b!one"}},
                ],
                "@odata.nextLink": onward,
            }
        if path.startswith("drives/b!one/root/search("):
            return {"value": [_file("f1", "Terms 10.md", 20)]}
        if path == "search/query":
            hit = {
                **_file("f1", "Terms 10.md", 20),
                "webUrl": "https://firm.sharepoint.com/sites/falcon/Shared%20Documents/Legal/Terms.md",
            }
            hit.pop("file")
            return {
                "value": [{"hitsContainers": [{"hits": [{"resource": hit}], "moreResultsAvailable": False}]}]
            }
        if path == "drives/b!one/items/f1":
            return _file("f1", "Terms 10.md", 20)
        if path == "drives/b!one/items/f1/extractSensitivityLabels":
            return {"labels": []}
        if path == "drives/b!one/items/d1":
            return _folder("d1", "Legal")
        if path == "drives/b!one/items/f1/content":
            return RedirectResponse(f"{request.base_url}v1.0-download/f1", 302)
        return JSONResponse({"error": {}}, 404)

    @app.get("/v1.0-download/f1")
    def download(request: Request) -> Response:
        seen["downloads"].append(request.headers.get("authorization"))
        return Response(b"# Terms\n\nLeverage may not exceed 4.75x.")

    return app, seen


@pytest.fixture
def microsoft(stack, client, monkeypatch):
    from edge_api.file_sources import microsoft as file_sources_microsoft
    from edge_api.file_sources import sources

    app, seen = fake_microsoft()
    served = Served(app, "microsoft")
    monkeypatch.setattr(file_sources_microsoft, "LOGIN", served.url)
    monkeypatch.setattr(sources, "LOGIN", served.url)
    monkeypatch.setattr(file_sources_microsoft, "GRAPH", f"{served.url}/v1.0")
    body = {
        "kind": "microsoft",
        "name": "Microsoft 365",
        "tenant_id": "firm.example",
        "client_id": CLIENT,
        "client_secret": "app-secret",
    }
    assert client.post("/api/admin/file-sources", json=body, headers=u("ana")).status_code == 403
    r = client.post("/api/admin/file-sources", json=body, headers=u("frank"))
    assert r.status_code == 201, r.text
    seen["id"] = r.json()["source_id"]
    yield seen
    client.delete(f"/api/admin/file-sources/{seen['id']}", headers=u("frank"))


def _sign_in(client, seen, who="ana"):
    url = client.post(f"/api/file-sources/{seen['id']}/connect", headers=u(who)).json()["url"]
    ask = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
    assert ask["code_challenge_method"] == "S256" and "app-secret" not in url
    assert ask["redirect_uri"] == "http://testserver/connect/files"
    seen["codes"]["c1"] = {
        "user": who,
        "challenge": ask["code_challenge"],
        "redirect_uri": ask["redirect_uri"],
    }
    return ask["state"]


def test_microsoft_files_are_browsed_as_the_person_and_copied_in(microsoft, client):
    src = f"/api/file-sources/{microsoft['id']}"
    assert client.get(f"{src}/items", headers=u("ana")).status_code == 409, "not signed in yet"
    state = _sign_in(client, microsoft)
    assert (
        client.post(
            "/api/file-sources/finish", json={"state": state, "code": "c1"}, headers=u("ben")
        ).status_code
        == 400
    )
    done = client.post("/api/file-sources/finish", json={"state": state, "code": "c1"}, headers=u("ana"))
    assert done.status_code == 200, done.text
    mine = next(
        s
        for s in client.get("/api/file-sources", headers=u("ana")).json()
        if s["source_id"] == microsoft["id"]
    )
    assert mine["connected"] and mine["account"] == "ana@firm.example"

    def look(at="", **params):
        r = client.get(f"{src}/items", params={"at": at, **params}, headers=u("ana"))
        assert r.status_code == 200, r.text
        return r.json()

    assert [i["at"] for i in look()["items"]] == ["onedrive", "sites"]
    [site] = look("sites")["items"]
    [library] = look(site["at"])["items"]
    first = look(library["at"])
    assert [i["name"] for i in first["items"]] == ["Legal", "Call.mp4", "Terms 2.md", "Terms 10.md"]
    assert first["items"][1]["problem"] and not first["items"][2]["problem"]
    assert [i["name"] for i in look(library["at"], more=first["more"])["items"]] == ["Last.pdf"]
    look(library["at"], q="o'brien & co")
    assert (
        "search(q='o''brien%20%26%20co')" in microsoft["asked"][-1].replace("%27", "'")
        or "o''brien & co" in microsoft["asked"][-1]
    )
    [hit] = look(q="terms")["items"]
    assert hit["where"] == "Shared Documents / Legal"
    for bad in ("drive:../x:root", "site:../../me", "elsewhere", "drive:b!one:../f1"):
        assert client.get(f"{src}/items", params={"at": bad}, headers=u("ana")).status_code == 404

    got = client.post(
        "/api/spaces/div-credit/files/from-source",
        json={"source_id": microsoft["id"], "at": hit["at"]},
        headers=u("ana"),
    )
    assert got.status_code == 201, got.text
    assert client.get(f"/api/artifacts/{got.json()['artifact_id']}", headers=u("ana")).text.startswith(
        "# Terms"
    )
    assert microsoft["downloads"] == [None], "the sign-in is never sent to the download address"
    folder = client.post(
        "/api/spaces/div-credit/files/from-source",
        json={"source_id": microsoft["id"], "at": "drive:b!one:d1"},
        headers=u("ana"),
    )
    assert folder.status_code == 400
    assert (
        client.post(
            "/api/spaces/div-eq/files/from-source",
            json={"source_id": microsoft["id"], "at": hit["at"]},
            headers=u("ana"),
        ).status_code
        == 404
    )

    microsoft["valid"].clear()
    assert look("sites")["items"]
    microsoft["valid"].clear()
    microsoft["refresh_ok"] = False
    r = client.get(f"{src}/items", params={"at": "sites"}, headers=u("ana"))
    assert r.status_code == 409 and "Sign in again" in r.json()["detail"]
    client.delete(f"{src}/connection", headers=u("ana")).raise_for_status()
    assert not next(
        s
        for s in client.get("/api/file-sources", headers=u("ana")).json()
        if s["source_id"] == microsoft["id"]
    )["connected"]


def test_a_wrong_app_secret_is_explained(microsoft, client):
    body = {
        "kind": "microsoft",
        "name": "Microsoft 365",
        "tenant_id": "firm.example",
        "client_id": CLIENT,
        "client_secret": "stale",
    }
    client.put(f"/api/admin/file-sources/{microsoft['id']}", json=body, headers=u("frank")).raise_for_status()
    state = _sign_in(client, microsoft)
    r = client.post("/api/file-sources/finish", json={"state": state, "code": "c1"}, headers=u("ana"))
    assert r.status_code == 502 and "admin" in r.json()["detail"]


def test_a_network_folder_never_gives_anything_outside_it(stack, client, tmp_path, monkeypatch):
    deals = tmp_path / "share" / "deals"
    (deals / "Falcon").mkdir(parents=True)
    (deals / "Falcon" / "Notes.md").write_text("# Notes\n\nPrice is 12.")
    (deals / ".hidden").write_text("x")
    (deals / "Big.exe").write_text("x")
    (tmp_path / "secret.md").write_text("secret")
    (deals / "way-out.md").symlink_to(tmp_path / "secret.md")
    (deals / "loop").symlink_to(deals)
    body = {"kind": "folder", "name": "Deals drive", "path": str(deals), "allowed_groups": ["credit"]}
    sid = client.post("/api/admin/file-sources", json=body, headers=u("frank")).json()["source_id"]
    items, bring = f"/api/file-sources/{sid}/items", "/api/spaces/div-credit/files/from-source"

    listed = client.get("/api/admin/file-sources", headers=u("frank")).json()
    assert not listed["folders_allowed"] and "CONCLAVE_FILE_SHARE_ROOTS" in listed["sources"][0]["problem"]
    assert client.get(items, headers=u("ana")).status_code == 409, "the operator hasn't allowed any folder"
    monkeypatch.setenv("CONCLAVE_FILE_SHARE_ROOTS", str(tmp_path / "other"))
    assert client.get(items, headers=u("ana")).status_code == 409
    monkeypatch.setenv("CONCLAVE_FILE_SHARE_ROOTS", str(tmp_path / "share"))
    assert client.get("/api/admin/file-sources", headers=u("frank")).json()["sources"][0]["problem"] == ""

    assert client.get(items, headers=u("chloe")).status_code == 404, "not in the group"
    got = client.get(items, headers=u("ana")).json()["items"]
    assert [i["name"] for i in got] == ["Falcon", "loop", "Big.exe"] and got[2]["problem"]
    [note] = client.get(items, params={"q": "note"}, headers=u("ana")).json()["items"]
    assert (note["at"], note["where"]) == ("Falcon/Notes.md", "Falcon")
    for bad in ("../secret.md", "way-out.md", ".hidden", "/etc/passwd", "Falcon/../../../secret.md"):
        assert client.get(items, params={"at": bad}, headers=u("ana")).status_code == 404, bad
        assert client.post(bring, json={"source_id": sid, "at": bad}, headers=u("ana")).status_code == 404, (
            bad
        )
    r = client.post(bring, json={"source_id": sid, "at": note["at"]}, headers=u("ana"))
    assert r.status_code == 201, r.text
    assert "Price is 12" in client.get(f"/api/artifacts/{r.json()['artifact_id']}", headers=u("ana")).text
    assert client.post(bring, json={"source_id": sid, "at": "Falcon"}, headers=u("ana")).status_code == 400
    client.delete(f"/api/admin/file-sources/{sid}", headers=u("frank")).raise_for_status()


def test_a_folder_swapped_for_a_link_after_the_check_is_refused(tmp_path):
    from edge_api.file_sources import shared_folders

    (tmp_path / "share" / "Falcon").mkdir(parents=True)
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "Notes.md").write_text("secret")
    root = (tmp_path / "share").resolve()
    (root / "Falcon" / "Notes.md").write_text("fine")
    os.close(shared_folders._open_inside(root, root / "Falcon" / "Notes.md"))
    (root / "Falcon").rename(root / "Old")
    (root / "Falcon").symlink_to(tmp_path / "outside")
    with pytest.raises(OSError):
        shared_folders._open_inside(root, root / "Falcon" / "Notes.md")
