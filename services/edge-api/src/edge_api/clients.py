"""Calls from the edge to core, the agents API and artifact storage, as the edge's own service identity."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx


def _service_headers() -> dict[str, str]:
    if os.environ.get("CONCLAVE_SERVICE_AUTH", "static") == "k8s":
        token = Path(os.environ.get("CONCLAVE_PROJECTED_TOKEN", "/var/run/secrets/conclave/token")).read_text().strip()
    else:
        token = os.environ.get("CONCLAVE_SERVICE_TOKEN", "dev-service-token")
    return {"Authorization": f"Bearer {token}", "X-Conclave-Service": "edge"}


class Upstream(Exception):
    def __init__(self, status: int, detail: Any) -> None:
        super().__init__(f"{status}: {detail}")
        self.status = status
        self.detail = detail


class Services:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.session = os.environ.get("CONCLAVE_SESSION_URL", "http://localhost:8101").rstrip("/")
        self.policy = os.environ.get("CONCLAVE_POLICY_URL", "http://localhost:8102").rstrip("/")
        self.agents = os.environ.get("CONCLAVE_AGENTS_URL", "http://localhost:8401").rstrip("/")
        self.transport = transport

    async def call(self, method: str, url: str, **kw: Any) -> Any:
        async with httpx.AsyncClient(headers=_service_headers(), timeout=30, transport=self.transport) as c:
            r = await c.request(method, url, **kw)
        if r.status_code >= 300:
            try:
                detail = r.json().get("detail")
            except ValueError:
                detail = r.text
            raise Upstream(r.status_code, detail)
        return r.json() if r.content else None

    # core
    def core(self, method: str, path: str, **kw: Any):
        return self.call(method, f"{self.session}{path}", **kw)

    def policy_call(self, method: str, path: str, **kw: Any):
        return self.call(method, f"{self.policy}{path}", **kw)

    def agents_call(self, method: str, path: str, **kw: Any):
        return self.call(method, f"{self.agents}{path}", **kw)

    async def core_sse(self, path: str, params: dict[str, Any] | None = None) -> AsyncIterator[dict[str, Any]]:
        """Stream JSON events from session-svc's SSE endpoint with no read timeout."""
        timeout = httpx.Timeout(connect=10.0, read=None, write=10.0, pool=10.0)
        async with (
            httpx.AsyncClient(headers=_service_headers(), timeout=timeout, transport=self.transport) as c,
            c.stream("GET", f"{self.session}{path}", params=params) as r,
        ):
            if r.status_code >= 300:
                body = await r.aread()
                raise Upstream(r.status_code, body.decode(errors="replace"))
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
    parsed = urlparse(uri)
    if parsed.scheme == "file":
        return await asyncio.to_thread(Path(parsed.path).read_bytes)
    if parsed.scheme == "s3":
        import boto3

        obj = await asyncio.to_thread(boto3.client("s3").get_object, Bucket=parsed.netloc, Key=parsed.path.lstrip("/"))
        return await asyncio.to_thread(obj["Body"].read)
    raise ValueError(f"unsupported artifact uri {uri}")


async def delete_artifact(uri: str) -> None:
    """Best-effort cleanup of an uploaded object when downstream core registration fails (L7)."""
    try:
        parsed = urlparse(uri)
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
