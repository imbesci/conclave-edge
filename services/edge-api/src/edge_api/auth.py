"""Who is calling.

On AWS the Application Load Balancer signs people in with the firm's identity provider (OIDC) and forwards a signed
``x-amzn-oidc-data`` JWT. We verify it with the ALB's public key for that key id and region, check it came from our
load balancer (when ``CONCLAVE_ALB_ARN`` is configured), and map a claim to an Conclave principal. Locally, a header (or
``?as=`` on a WebSocket, since browsers can't set headers there) names the person; that mode is refused unless
explicitly enabled.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import re
from functools import lru_cache

import httpx
import jwt
from fastapi import HTTPException, Request, WebSocket

log = logging.getLogger("conclave.edge.auth")
_KID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
_REGION_RE = re.compile(r"^[a-z]{2}-[a-z]+-\d+$")


class Auth:
    def __init__(self) -> None:
        self.mode = os.environ.get("CONCLAVE_EDGE_AUTH", "dev")
        self.region = os.environ.get("AWS_REGION", "us-east-1")
        self.alb_arn = os.environ.get("CONCLAVE_ALB_ARN", "").strip()
        self.allow_any_alb = os.environ.get("CONCLAVE_ALB_ARN_ALLOW_ANY") == "1"
        self.claim = os.environ.get("CONCLAVE_PRINCIPAL_CLAIM", "preferred_username")
        self.email_domain = os.environ.get("CONCLAVE_EMAIL_DOMAIN", "").strip().lower()
        if self.mode == "dev" and os.environ.get("CONCLAVE_EDGE_DEV_AUTH_OK") != "1":
            raise RuntimeError("dev sign-in is for local use only; set CONCLAVE_EDGE_DEV_AUTH_OK=1 to allow it")
        if self.mode == "alb":
            if not _REGION_RE.fullmatch(self.region):
                raise RuntimeError(f"invalid AWS_REGION: {self.region!r}")
            # Fail closed by default (N1): require CONCLAVE_ALB_ARN unless CONCLAVE_ALB_ARN_ALLOW_ANY=1 is explicitly set for bootstrap.
            if not self.alb_arn and not self.allow_any_alb:
                raise RuntimeError(
                    "CONCLAVE_ALB_ARN must be set in alb auth mode (or temporarily set oidc.allowAnyAlbBootstrap=true during first deploy)"
                )
            if not self.alb_arn and self.allow_any_alb:
                log.warning(
                    "CONCLAVE_ALB_ARN_ALLOW_ANY=1 is enabled; pin CONCLAVE_ALB_ARN to the Ingress ALB ARN immediately after first deploy"
                )

    def principal(self, headers, query) -> str:
        if self.mode == "dev":
            who = headers.get("x-conclave-user") or query.get("as")
            if not who:
                raise HTTPException(401, "sign in")
            return who
        token = headers.get("x-amzn-oidc-data")
        if not token:
            raise HTTPException(401, "sign in")
        return self._verify_alb(token)

    def _verify_alb(self, token: str) -> str:
        parts = token.split(".")
        if len(parts) != 3:
            raise HTTPException(401, "invalid sign-in")
        try:
            head = json.loads(base64.urlsafe_b64decode(parts[0] + "==="))
        except Exception as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        if not isinstance(head, dict):
            raise HTTPException(401, "invalid sign-in")
        if self.alb_arn and head.get("signer") != self.alb_arn:
            raise HTTPException(401, "not from our load balancer")
        kid = head.get("kid")
        if not isinstance(kid, str) or not _KID_RE.fullmatch(kid):
            raise HTTPException(401, "invalid sign-in key id")
        try:
            key = _alb_key(self.region, kid)
            claims = jwt.decode(token, key, algorithms=["ES256"], options={"verify_aud": False})
        except (jwt.PyJWTError, httpx.HTTPError) as exc:
            raise HTTPException(401, "invalid sign-in") from exc
        who = claims.get(self.claim)
        if not who:
            raise HTTPException(401, "no principal in sign-in")
        principal = str(who).strip()
        if "@" in principal:
            local, _, domain = principal.partition("@")
            if self.email_domain and domain.lower() != self.email_domain:
                raise HTTPException(401, "principal domain not allowed")
            return local
        return principal


@lru_cache(maxsize=32)
def _alb_key(region: str, kid: str) -> str:
    resp = httpx.get(f"https://public-keys.auth.elb.{region}.amazonaws.com/{kid}", timeout=5)
    resp.raise_for_status()
    return resp.text


_auth: Auth | None = None


def auth() -> Auth:
    global _auth
    if _auth is None:
        _auth = Auth()
    return _auth


def current_user(request: Request) -> str:
    return auth().principal(request.headers, request.query_params)


def ws_user(ws: WebSocket) -> str:
    return auth().principal(ws.headers, ws.query_params)
