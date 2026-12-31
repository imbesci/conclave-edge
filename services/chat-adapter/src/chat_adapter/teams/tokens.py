from __future__ import annotations

import json
import os
import time
from typing import Any

import httpx
import jwt
from fastapi import HTTPException

from chat_adapter.teams.service_urls import _normalize_service_url, service_url_ok

_DEFAULT_OPENID_URL = "https://login.botframework.com/v1/.well-known/openidconfiguration"


_ALLOWED_ALGS = ("RS256", "RS384", "RS512")


_CLOCK_LEEWAY_SECONDS = 300


class TokenChecks:
    def _allowed_issuers(self) -> set[str]:
        raw = os.environ.get("CONCLAVE_TEAMS_ISSUERS", "").strip()
        if raw:
            return {x.strip() for x in raw.split(",") if x.strip()}
        return {
            "https://api.botframework.com",
            "https://api.botframework.us",
            "https://sts.windows.net/d6d49420-f39b-4df7-a1dc-d59a935871db/",
            "https://login.microsoftonline.com/d6d49420-f39b-4df7-a1dc-d59a935871db/v2.0",
            "https://sts.windows.net/cab8a31a-1906-4287-a0d8-4eef66b95f6e/",
            "https://login.microsoftonline.us/cab8a31a-1906-4287-a0d8-4eef66b95f6e/v2.0",
        }

    def configured(self) -> bool:
        return bool(self.app_id and self.app_password)

    async def _load_jwks(self, *, force: bool = False) -> dict[str, Any]:
        now = time.monotonic()
        if not force and self._jwks_keys and now - self._jwks_fetched_at < 3600:
            return self._jwks_keys
        if force and self._jwks_fetched_at and now - self._jwks_fetched_at < 10:
            return self._jwks_keys
        client = self._http_client()
        meta_resp = await client.get(self.openid_url)
        meta_resp.raise_for_status()
        meta = meta_resp.json()
        jwks_uri = str(meta.get("jwks_uri") or "")
        if not jwks_uri:
            raise HTTPException(401, "Bot Framework OpenID metadata missing jwks_uri")
        jwks_resp = await client.get(jwks_uri)
        jwks_resp.raise_for_status()
        jwks = jwks_resp.json()
        keys: dict[str, Any] = {}
        for jwk in jwks.get("keys") or []:
            kid = jwk.get("kid")
            if kid and jwk.get("kty") == "RSA":
                keys[str(kid)] = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(jwk))
        self._jwks_keys = keys
        self._jwks_fetched_at = now
        return keys

    async def verify_jwt(self, authorization: str | None, service_url: str) -> dict[str, Any]:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(401, "missing Bot Framework bearer token")
        token = authorization[7:].strip()
        if not token:
            raise HTTPException(401, "empty Bot Framework bearer token")
        if not service_url_ok(service_url):
            raise HTTPException(401, "disallowed Bot Framework serviceUrl")
        try:
            header = jwt.get_unverified_header(token)
        except jwt.InvalidTokenError as exc:
            raise HTTPException(401, "malformed Bot Framework JWT header") from exc
        alg = str(header.get("alg") or "")
        kid = str(header.get("kid") or "")
        if alg not in _ALLOWED_ALGS or not kid:
            raise HTTPException(401, "unsupported Bot Framework JWT algorithm or missing kid")
        try:
            keys = await self._load_jwks(force=False)
            if kid not in keys:
                keys = await self._load_jwks(force=True)
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(401, "could not fetch Bot Framework signing keys") from exc
        key = keys.get(kid)
        if not key:
            raise HTTPException(401, "unknown Bot Framework signing key")
        try:
            claims = jwt.decode(
                token,
                key=key,
                algorithms=[alg],
                audience=self.app_id,
                leeway=_CLOCK_LEEWAY_SECONDS,
                options={"require": ["exp", "iss", "aud", "serviceurl"]},
            )
        except jwt.InvalidTokenError as exc:
            raise HTTPException(401, f"invalid Bot Framework JWT: {type(exc).__name__}") from exc
        if str(claims.get("iss") or "") not in self._allowed_issuers():
            raise HTTPException(401, "untrusted Bot Framework JWT issuer")
        token_service_url = str(claims.get("serviceurl") or "").strip()
        if not token_service_url or not service_url_ok(token_service_url):
            raise HTTPException(401, "Bot Framework JWT missing or disallowed serviceurl claim")
        if _normalize_service_url(token_service_url) != _normalize_service_url(service_url):
            raise HTTPException(401, "Bot Framework JWT serviceurl does not match activity serviceUrl")
        return claims
