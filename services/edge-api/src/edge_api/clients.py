"""Calls from the edge to core, the agents API and artifact storage, as the edge's own service identity."""

from __future__ import annotations

import asyncio
import os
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


async def read_artifact(uri: str) -> bytes:
    parsed = urlparse(uri)
    if parsed.scheme == "file":
        return await asyncio.to_thread(Path(parsed.path).read_bytes)
    if parsed.scheme == "s3":
        import boto3

        obj = await asyncio.to_thread(boto3.client("s3").get_object, Bucket=parsed.netloc, Key=parsed.path.lstrip("/"))
        return await asyncio.to_thread(obj["Body"].read)
    raise ValueError(f"unsupported artifact uri {uri}")
