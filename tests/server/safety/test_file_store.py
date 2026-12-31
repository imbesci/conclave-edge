from __future__ import annotations

import io
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import pytest

from tests.server.safety.helpers import ANA, _room

MB = 1024 * 1024


class FakeS3:
    def __init__(self, store: Path) -> None:
        self.store = store

    def _at(self, bucket, key):
        p = self.store / bucket / key
        p.parent.mkdir(parents=True, exist_ok=True)
        return p

    def upload_fileobj(self, src, bucket, key):
        self._at(bucket, key).write_bytes(src.read())

    def upload_file(self, src, bucket, key):
        self._at(bucket, key).write_bytes(Path(src).read_bytes())

    def download_file(self, bucket, key, dest):
        Path(dest).write_bytes(self._at(bucket, key).read_bytes())

    def get_object(self, Bucket, Key):
        data = self._at(Bucket, Key).read_bytes()
        return {"Body": io.BytesIO(data), "ContentLength": len(data)}

    def delete_object(self, Bucket, Key):
        self._at(Bucket, Key).unlink(missing_ok=True)


@pytest.fixture
def s3(tmp_path, monkeypatch):
    """Files in S3, and every named temp file that is made."""
    import boto3

    fake = FakeS3(tmp_path / "s3")
    made: list[str] = []
    real = tempfile.mkstemp

    def mkstemp(*a, **kw):
        fd, name = real(*a, **kw)
        made.append(Path(name).name)
        return fd, name

    monkeypatch.setattr(boto3, "client", lambda *_a, **_kw: fake)
    monkeypatch.setattr(tempfile, "mkstemp", mkstemp)
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://bucket/artifacts")
    return made


def test_uploads_and_downloads_with_s3_need_no_temp_copy(client, s3):
    sid = _room(client, "Data room")
    body = b"Covenant certificate. " * 200_000
    r = client.post(f"/api/spaces/{sid}/files", headers=ANA, files={"file": ("big.txt", body, "text/plain")})
    assert r.status_code == 201, r.text
    assert not [n for n in s3 if n.startswith("conclave-")]
    for path in ("", "/content"):
        got = client.get(f"/api/artifacts/{r.json()['artifact_id']}{path}", headers=ANA)
        assert got.content == body and got.headers["content-length"] == str(len(body))
    assert not [n for n in s3 if n.startswith("conclave-")]


def test_a_zip_is_read_without_copying_it(client, s3):
    sid = _room(client, "Zip room")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("a.txt", "first file")
        z.writestr("b.txt", "second file")
    r = client.post(
        f"/api/spaces/{sid}/files/zip",
        headers=ANA,
        files={"file": ("d.zip", buf.getvalue(), "application/zip")},
    )
    assert r.status_code == 201 and len(r.json()["uploaded"]) == 2, r.text
    assert not [n for n in s3 if n.startswith("conclave-zip-")]


async def test_only_files_in_the_file_store_are_read_or_deleted(tmp_path, monkeypatch):
    from edge_api.clients import artifact_storage

    store, secret = tmp_path / "store", tmp_path / "token"
    store.mkdir()
    (store / "ok.txt").write_text("fine")
    secret.write_text("secret")
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", f"file://{store}")
    assert await artifact_storage.read_artifact(f"file://{store}/ok.txt") == b"fine"
    for uri in (f"file://{secret}", f"file://{store}/../token", "s3://bucket/artifacts/x"):
        with pytest.raises(ValueError):
            await artifact_storage.read_artifact(uri)
        with pytest.raises(ValueError):
            await artifact_storage.open_artifact(uri)
        with pytest.raises(ValueError):
            async with artifact_storage.artifact_file_path(uri):
                pass
        await artifact_storage.delete_artifact(uri)
    assert secret.exists()
    monkeypatch.setenv("CONCLAVE_ARTIFACT_BASE", "s3://bucket/artifacts")
    for uri in ("s3://bucket/sandbox-snapshots/x", "s3://other/artifacts/x", "s3://bucket/artifacts-old/x"):
        with pytest.raises(ValueError):
            await artifact_storage.read_artifact(uri)


@pytest.mark.parametrize(
    ("media", "sandboxed"),
    [
        ("application/pdf", False),
        ("image/png", False),
        ("image/svg+xml", True),
        ("text/html; charset=utf-8", True),
        ("application/rss+xml", True),
        ("application/mathml+xml", True),
        ("text/plain", True),
    ],
)
def test_files_shown_in_the_page_cannot_run_script(media, sandboxed):
    from edge_api.routes.artifacts_files.access import _needs_sandbox

    assert _needs_sandbox(media) is sandboxed


def test_a_large_json_file_is_read_in_little_memory(tmp_path):
    big = tmp_path / "big.json"
    row = json.dumps({"id": 1, "name": "Falcon", "values": [1, 2, 3, {"a": "b"}]})
    with open(big, "w") as f:
        f.write("[")
        while f.tell() < 33 * MB:
            f.write((row + ",") * 1000)
        f.write(row + "]")
    code = (
        "import resource, sys, pathlib\n"
        "from edge_api.uploads.extracting import extract_file_streaming\n"
        "peak = lambda: resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1 if sys.platform == 'darwin' else 1 / 1024)\n"
        "before = peak()\n"
        "s = extract_file_streaming(pathlib.Path(sys.argv[1]), 'big.json', on_batch=lambda *a: None)\n"
        "print(s.meta['truncated'], int((peak() - before) / 1048576))"
    )
    out = subprocess.run(
        [sys.executable, "-c", code, str(big)], capture_output=True, text=True, check=True
    ).stdout.split()
    assert out[0] == "True" and int(out[1]) < 150, out


def test_small_text_files_read_as_before():
    from edge_api.uploads.extracting import parse_upload

    assert parse_upload("a.json", b'{"a":[1,2]}').chunks[0]["text"] == '{\n  "a": [\n    1,\n    2\n  ]\n}'
    assert parse_upload("a.txt", "Größe €5".encode("cp1252")).chunks[0]["text"] == "Größe €5"
    assert parse_upload("a.txt", "\ufeffhello\r\nthere".encode()).chunks[0]["text"] == "hello\r\nthere"
    with pytest.raises(ValueError, match="invalid JSON"):
        parse_upload("a.json", b"{nope")
