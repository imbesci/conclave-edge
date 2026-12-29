"""Calls from the edge to core, the agents API and artifact storage, as the edge's own service identity."""

from __future__ import annotations

import asyncio
import functools
import hashlib
import json
import logging
import os
import re
import shutil
import ssl
import tempfile
import uuid
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import ParseResult, unquote, urlparse

import httpx
from conclave_edge_obs import inject_trace_headers
from fastapi import UploadFile


def _service_headers() -> dict[str, str]:
    if os.environ.get("CONCLAVE_SERVICE_AUTH", "static") == "k8s":
        token = Path(os.environ.get("CONCLAVE_PROJECTED_TOKEN", "/var/run/secrets/conclave/token")).read_text().strip()
    else:
        token = os.environ.get("CONCLAVE_SERVICE_TOKEN", "dev-service-token")
    return inject_trace_headers({"Authorization": f"Bearer {token}", "X-Conclave-Service": "edge"})


@functools.cache
def _tls() -> ssl.SSLContext:
    """One for all streams. There are two for every open page, and each would load the certificates again."""
    return httpx.create_ssl_context()


class Upstream(Exception):
    def __init__(self, status: int, detail: Any) -> None:
        super().__init__(f"{status}: {detail}")
        self.status = status
        self.detail = detail


def _check_path(path: str) -> None:
    """Fail closed when an id put into ``path`` would make the request reach another endpoint."""
    if any(c in path for c in "?#\\") or any(unquote(part) in (".", "..") for part in path.split("/")):
        raise Upstream(404, "not found")


class Services:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.session = os.environ.get("CONCLAVE_SESSION_URL", "http://localhost:8101").rstrip("/")
        self.policy = os.environ.get("CONCLAVE_POLICY_URL", "http://localhost:8102").rstrip("/")
        self.agents = os.environ.get("CONCLAVE_AGENTS_URL", "http://localhost:8401").rstrip("/")
        self.transport = transport
        self._shared: tuple[asyncio.AbstractEventLoop, httpx.AsyncClient] | None = None

    @asynccontextmanager
    async def connected(self) -> AsyncIterator[None]:
        """Keep connections open between calls while the app runs, instead of a new one for every call."""
        # Idle connections go before the other side drops them (5 s in uvicorn and Node).
        limits = httpx.Limits(max_connections=200, max_keepalive_connections=50, keepalive_expiry=4)
        async with httpx.AsyncClient(timeout=30, limits=limits, transport=self.transport) as c:
            mine = self._shared = (asyncio.get_running_loop(), c)
            try:
                yield
            finally:
                if self._shared is mine:
                    self._shared = None

    async def call(self, method: str, base: str, path: str, **kw: Any) -> Any:
        _check_path(path)
        extra_headers = kw.pop("headers", None)
        cleaned_extra = (
            {k: v for k, v in extra_headers.items() if k.lower() not in ("traceparent", "tracestate")}
            if extra_headers
            else {}
        )
        merged_headers = {**cleaned_extra, **_service_headers()}
        shared = self._shared
        if shared is not None and shared[0] is asyncio.get_running_loop():
            r = await shared[1].request(method, f"{base}{path}", headers=merged_headers, **kw)
        else:
            async with httpx.AsyncClient(timeout=30, transport=self.transport) as c:
                r = await c.request(method, f"{base}{path}", headers=merged_headers, **kw)
        if r.status_code >= 300:
            try:
                detail = r.json().get("detail")
            except ValueError:
                detail = r.text
            raise Upstream(r.status_code, detail)
        return r.json() if r.content else None

    # core
    def core(self, method: str, path: str, **kw: Any):
        return self.call(method, self.session, path, **kw)

    def policy_call(self, method: str, path: str, **kw: Any):
        return self.call(method, self.policy, path, **kw)

    def agents_call(self, method: str, path: str, **kw: Any):
        return self.call(method, self.agents, path, **kw)

    async def core_sse(
        self, path: str, params: dict[str, Any] | None = None, *, on_open: Callable[[], None] | None = None
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream JSON events from session-svc's SSE endpoint. ``on_open`` runs once it is open. It says something at least
        every 10 seconds or so, so one that is silent for a minute is dead and has to be opened again."""
        _check_path(path)
        timeout = httpx.Timeout(connect=10.0, read=60.0, write=10.0, pool=10.0)
        async with (
            httpx.AsyncClient(headers=_service_headers(), timeout=timeout, transport=self.transport, verify=_tls()) as c,
            c.stream("GET", f"{self.session}{path}", params=params) as r,
        ):
            if r.status_code >= 300:
                body = await r.aread()
                raise Upstream(r.status_code, body.decode(errors="replace"))
            if on_open is not None:
                on_open()
            async for line in r.aiter_lines():
                if not line or line.startswith(":"):
                    continue
                if line.startswith("data:"):
                    raw = line[5:].strip()
                    if raw:
                        try:
                            yield json.loads(raw)
                        except json.JSONDecodeError:
                            continue


_SAFE_KEY_RE = re.compile(r"[^A-Za-z0-9._-]+")


class OutsideStorageError(ValueError):
    pass


def _stored_at(uri: str) -> ParseResult:
    """Where a stored file is, only if that is inside the configured file store: never any other file of this machine."""
    parsed = urlparse(uri)
    base = urlparse(os.environ.get("CONCLAVE_ARTIFACT_BASE", "file:///tmp/conclave-artifacts").rstrip("/"))
    if parsed.scheme == base.scheme == "file":
        if Path(parsed.path).resolve().is_relative_to(Path(base.path).resolve()):
            return parsed
    elif parsed.scheme == base.scheme == "s3" and parsed.netloc == base.netloc:
        if parsed.path.startswith(f"{base.path}/"):
            return parsed
    elif parsed.scheme not in ("file", "s3"):
        raise ValueError(f"unsupported artifact uri {uri}")
    logging.getLogger("conclave.edge.clients").error("%s is not under CONCLAVE_ARTIFACT_BASE; refusing it", uri)
    raise OutsideStorageError("This file isn't in Conclave's file storage.")


async def write_artifact(space_id: str, epoch: int, filename: str, data: bytes) -> str:
    """Persist uploaded file bytes into the configured CONCLAVE_ARTIFACT_BASE (file:// locally, s3:// on EKS)."""
    base = os.environ.get("CONCLAVE_ARTIFACT_BASE", "file:///tmp/conclave-artifacts").rstrip("/")
    safe = _SAFE_KEY_RE.sub("_", Path(filename).name).strip(" .")[:100] or "upload"
    rel = f"{space_id}/e{epoch}/uploads/{uuid.uuid4().hex[:16]}-{safe}"
    parsed = urlparse(base)
    if parsed.scheme == "file":
        dest = Path(parsed.path) / rel
        await asyncio.to_thread(dest.parent.mkdir, parents=True, exist_ok=True)
        await asyncio.to_thread(dest.write_bytes, data)
        return f"file://{dest}"
    if parsed.scheme == "s3":
        import boto3

        prefix = parsed.path.lstrip("/")
        key = f"{prefix}/{rel}" if prefix else rel
        await asyncio.to_thread(
            boto3.client("s3").put_object,
            Bucket=parsed.netloc,
            Key=key,
            Body=data,
        )
        return f"s3://{parsed.netloc}/{key}"
    raise ValueError(f"unsupported artifact base {base}")


async def read_artifact(uri: str) -> bytes:
    parsed = _stored_at(uri)
    if parsed.scheme == "file":
        return await asyncio.to_thread(Path(parsed.path).read_bytes)
    import boto3

    obj = await asyncio.to_thread(boto3.client("s3").get_object, Bucket=parsed.netloc, Key=parsed.path.lstrip("/"))
    return await asyncio.to_thread(obj["Body"].read)


async def stat_artifact(uri: str) -> int:
    """Total byte length of a stored file without reading its contents."""
    parsed = _stored_at(uri)
    if parsed.scheme == "file":
        return (await asyncio.to_thread(os.stat, parsed.path)).st_size
    import boto3

    head = await asyncio.to_thread(
        boto3.client("s3").head_object, Bucket=parsed.netloc, Key=parsed.path.lstrip("/")
    )
    return int(head["ContentLength"])


async def open_artifact(uri: str) -> tuple[int, AsyncIterator[bytes]]:
    """``(size, blocks)`` of a stored file, read from storage a block at a time as they are sent on."""
    parsed = _stored_at(uri)
    if parsed.scheme == "file":
        body: Any = await asyncio.to_thread(open, parsed.path, "rb")
        size = os.fstat(body.fileno()).st_size
    else:
        import boto3

        obj = await asyncio.to_thread(boto3.client("s3").get_object, Bucket=parsed.netloc, Key=parsed.path.lstrip("/"))
        body, size = obj["Body"], int(obj["ContentLength"])

    async def blocks() -> AsyncIterator[bytes]:
        try:
            while block := await asyncio.to_thread(body.read, 262_144):
                yield block
        finally:
            body.close()

    return size, blocks()


async def open_artifact_range(uri: str, start: int, end: int) -> AsyncIterator[bytes]:
    """Stream an inclusive byte range ``[start, end]`` of a stored file (local disk or S3)."""
    parsed = _stored_at(uri)
    remaining = max(0, end - start + 1)
    if parsed.scheme == "file":
        body: Any = await asyncio.to_thread(open, parsed.path, "rb")
        try:
            await asyncio.to_thread(body.seek, start)
        except Exception:
            body.close()
            raise

        async def file_blocks() -> AsyncIterator[bytes]:
            nonlocal remaining
            try:
                while remaining > 0:
                    chunk = await asyncio.to_thread(body.read, min(65_536, remaining))
                    if not chunk:
                        break
                    remaining -= len(chunk)
                    yield chunk
            finally:
                body.close()

        return file_blocks()

    import boto3

    obj = await asyncio.to_thread(
        boto3.client("s3").get_object,
        Bucket=parsed.netloc,
        Key=parsed.path.lstrip("/"),
        Range=f"bytes={start}-{end}",
    )
    s3_body = obj["Body"]

    async def s3_blocks() -> AsyncIterator[bytes]:
        try:
            while chunk := await asyncio.to_thread(s3_body.read, 65_536):
                yield chunk
        finally:
            s3_body.close()

    return s3_blocks()


async def delete_artifact(uri: str) -> None:
    """Best-effort cleanup of an uploaded object when downstream core registration fails (L7)."""
    try:
        parsed = _stored_at(uri)
        if parsed.scheme == "file":
            await asyncio.to_thread(Path(parsed.path).unlink, True)
        elif parsed.scheme == "s3":
            import boto3

            await asyncio.to_thread(
                boto3.client("s3").delete_object,
                Bucket=parsed.netloc,
                Key=parsed.path.lstrip("/"),
            )
    except Exception as exc:  # noqa: BLE001 - best-effort cleanup must not mask original error
        logging.getLogger("conclave.edge.clients").debug("cleanup of %s skipped: %s", uri, exc)


def _artifact_location(space_id: str, epoch: int, filename: str) -> tuple[str, str, str]:
    base = os.environ.get("CONCLAVE_ARTIFACT_BASE", "file:///tmp/conclave-artifacts").rstrip("/")
    safe = _SAFE_KEY_RE.sub("_", Path(filename).name).strip(" .")[:100] or "upload"
    rel = f"{space_id}/e{epoch}/uploads/{uuid.uuid4().hex[:16]}-{safe}"
    parsed = urlparse(base)
    if parsed.scheme == "file":
        return "file", str(Path(parsed.path) / rel), ""
    if parsed.scheme == "s3":
        prefix = parsed.path.lstrip("/")
        key = f"{prefix}/{rel}" if prefix else rel
        return "s3", parsed.netloc, key
    raise ValueError(f"unsupported artifact base {base}")


async def write_artifact_from_path(space_id: str, epoch: int, filename: str, src_path: Path) -> str:
    """Move or stream a local temp file into artifact storage without buffering the whole file in RAM."""
    scheme, target, key = _artifact_location(space_id, epoch, filename)
    if scheme == "file":
        dest = Path(target)
        await asyncio.to_thread(dest.parent.mkdir, parents=True, exist_ok=True)
        try:
            await asyncio.to_thread(os.replace, src_path, dest)
        except OSError:
            await asyncio.to_thread(shutil.copyfile, src_path, dest)
            await asyncio.to_thread(src_path.unlink, True)
        return f"file://{dest}"
    import boto3

    try:
        await asyncio.to_thread(boto3.client("s3").upload_file, str(src_path), target, key)
    finally:
        await asyncio.to_thread(src_path.unlink, True)
    return f"s3://{target}/{key}"


async def stream_upload_to_storage(
    space_id: str,
    epoch: int,
    filename: str,
    file: UploadFile,
    *,
    max_bytes: int,
    chunk_size: int = 262_144,
) -> tuple[str, int, str, bytes]:
    """Stream an uploaded file to storage in bounded memory, without another copy of it on this machine's disk.

    Returns ``(uri, size_bytes, raw_sha256, head_bytes)``. Raises ``OverflowError`` if ``max_bytes`` is exceeded
    and cleans up what was written before raising.
    """
    scheme, target, key = _artifact_location(space_id, epoch, filename)
    hasher = hashlib.sha256()
    head = bytearray()
    size = 0
    fh = tmp_path = None
    try:
        if scheme == "file":
            dest = Path(target)
            await asyncio.to_thread(dest.parent.mkdir, parents=True, exist_ok=True)
            tmp_path = dest.with_name(f".{dest.name}.{uuid.uuid4().hex[:8]}.part")
            fh = await asyncio.to_thread(open, tmp_path, "wb")
        while True:
            part = await file.read(chunk_size)
            if not part:
                break
            size += len(part)
            if size > max_bytes:
                limit_lbl = (
                    f"{max_bytes // (1024 * 1024)} MB"
                    if max_bytes % (1024 * 1024) == 0
                    else f"{max_bytes / 1_000_000:.1f} MB"
                )
                raise OverflowError(f"file exceeds {limit_lbl} limit")
            hasher.update(part)
            if len(head) < 4096:
                head.extend(part[: 4096 - len(head)])
            if fh is not None:
                await asyncio.to_thread(fh.write, part)
        if fh is not None:
            await asyncio.to_thread(fh.close)
            fh = None
            await asyncio.to_thread(os.replace, tmp_path, target)
            uri = f"file://{target}"
        else:
            import boto3

            await file.seek(0)
            await asyncio.to_thread(boto3.client("s3").upload_fileobj, file.file, target, key)
            uri = f"s3://{target}/{key}"
        return uri, size, f"sha256:{hasher.hexdigest()}", bytes(head)
    except BaseException:
        if fh is not None:
            try:
                await asyncio.to_thread(fh.close)
            except OSError:
                pass
        if tmp_path is not None:
            await asyncio.to_thread(tmp_path.unlink, True)
        raise


@asynccontextmanager
async def artifact_file_path(uri: str) -> AsyncIterator[Path]:
    """Yield a readable local path for ``uri`` with O(1) RAM (zero-copy for file://, streamed download for s3://)."""
    parsed = _stored_at(uri)
    if parsed.scheme == "file":
        yield Path(parsed.path)
        return
    import boto3

    fd, raw_tmp = tempfile.mkstemp(prefix="conclave-read-", suffix=".bin")
    os.close(fd)
    tmp_path = Path(raw_tmp)
    try:
        await asyncio.to_thread(
            boto3.client("s3").download_file,
            parsed.netloc,
            parsed.path.lstrip("/"),
            str(tmp_path),
        )
        yield tmp_path
    finally:
        await asyncio.to_thread(tmp_path.unlink, True)
