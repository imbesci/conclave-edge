from __future__ import annotations

import asyncio
import http.cookiejar
import os
import weakref
from typing import Any

import httpx

from chat_adapter.core_client import CoreChatClient
from chat_adapter.teams.activities import ActivityHandling
from chat_adapter.teams.sending import MessageSending
from chat_adapter.teams.tokens import _DEFAULT_OPENID_URL, TokenChecks


class TeamsAdapter(TokenChecks, MessageSending, ActivityHandling):
    def __init__(
        self,
        core: CoreChatClient,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.core = core
        self.transport = transport
        self.enabled_in_core: bool = True
        self._jwks_keys: dict[str, Any] = {}
        self._jwks_fetched_at: float = 0.0
        self._access_token: str = ""
        self._token_expires_at: float = 0.0
        self._clients: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
            weakref.WeakKeyDictionary()
        )

    def _http_client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        client = self._clients.get(loop)
        if client is None or client.is_closed:
            no_cookies = http.cookiejar.CookieJar(
                policy=http.cookiejar.DefaultCookiePolicy(allowed_domains=[])
            )
            client = httpx.AsyncClient(
                timeout=10.0,
                follow_redirects=False,
                cookies=no_cookies,
                transport=self.transport,
                limits=httpx.Limits(max_connections=50, max_keepalive_connections=20, keepalive_expiry=30),
            )
            self._clients[loop] = client
        return client

    async def aclose(self) -> None:
        loop = asyncio.get_running_loop()
        client = self._clients.pop(loop, None)
        if client is not None and not client.is_closed:
            await client.aclose()

    @property
    def app_id(self) -> str:
        return os.environ.get("CONCLAVE_TEAMS_APP_ID", "").strip()

    @property
    def app_password(self) -> str:
        return os.environ.get("CONCLAVE_TEAMS_APP_PASSWORD", "").strip()

    @property
    def tenant_id(self) -> str:
        return os.environ.get("CONCLAVE_TEAMS_TENANT_ID", "").strip()

    @property
    def bot_name(self) -> str:
        return os.environ.get("CONCLAVE_TEAMS_BOT_NAME", "Conclave").strip() or "Conclave"

    @property
    def openid_url(self) -> str:
        return os.environ.get("CONCLAVE_TEAMS_OPENID_URL", _DEFAULT_OPENID_URL).strip()

    @property
    def token_url(self) -> str:
        override = os.environ.get("CONCLAVE_TEAMS_TOKEN_URL", "").strip()
        if override:
            return override
        tenant = self.tenant_id or "botframework.com"
        return f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
