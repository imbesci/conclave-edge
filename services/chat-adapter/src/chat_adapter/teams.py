"""Microsoft Teams side of the chat adapter: Bot Framework JWT validation, Adaptive Cards, and proactive outbox.

Off completely unless ``CONCLAVE_TEAMS_APP_ID`` and ``CONCLAVE_TEAMS_APP_PASSWORD`` are both set.
Never logs message content.
"""

from __future__ import annotations

import asyncio
import html
import http.cookiejar
import ipaddress
import json
import logging
import os
import re
import socket
import time
import weakref
from typing import Any
from urllib.parse import quote, urlparse

import httpx
import jwt
from fastapi import HTTPException

from .core_client import CoreChatClient, CoreError

log = logging.getLogger("conclave.chat.teams")

_DEFAULT_OPENID_URL = "https://login.botframework.com/v1/.well-known/openidconfiguration"
_ALLOWED_ALGS = ("RS256", "RS384", "RS512")
# Exact Microsoft Teams Bot Framework connector hosts (commercial and US Government clouds).
# Never use wildcard suffixes such as .trafficmanager.net, which anyone can register in Azure.
_TEAMS_SERVICE_HOSTS = frozenset(
    {
        "smba.trafficmanager.net",
        "smba.infra.gcc.teams.microsoft.com",
        "smba.infra.gov.teams.microsoft.us",
        "smba.infra.dod.teams.microsoft.us",
    }
)
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_AT_TAG_RE = re.compile(r"<at\b[^>]*>(.*?)</at>", re.IGNORECASE | re.DOTALL)
_CLOCK_LEEWAY_SECONDS = 300  # what Microsoft's own validation allows


def plain_text(activity: dict[str, Any], bot_name: str) -> str:
    """A Teams message as people see it, without the mention that called the bot. Other people's names stay."""
    bot = activity.get("recipient") or {}
    own = {str(bot.get("name") or "").strip().lower(), bot_name.strip().lower()} - {""}
    for e in activity.get("entities") or []:
        if isinstance(e, dict) and e.get("type") == "mention" and bot.get("id"):
            who = e.get("mentioned") or {}
            if who.get("id") == bot["id"]:
                own |= {str(who.get("name") or "").strip().lower(), *(t.strip().lower() for t in _AT_TAG_RE.findall(str(e.get("text") or "")))}

    def show(m: re.Match[str]) -> str:
        name = html.unescape(m[1]).strip()
        return "" if name.lower() in own or m[1].strip().lower() in own else f"@{name}"

    text = _AT_TAG_RE.sub(show, str(activity.get("text") or ""))
    return html.unescape(text).replace("\xa0", " ").strip()


def _extra_service_hosts() -> set[str]:
    return {
        h.strip().lower().rstrip(".")
        for h in os.environ.get("CONCLAVE_TEAMS_ALLOWED_SERVICE_HOSTS", "").split(",")
        if h.strip()
    }


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return ip.is_global and not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _resolve_pinned_public_ip(hostname: str, port: int = 443) -> str:
    """Resolve hostname and require every address to be globally routable (DNS rebinding guard)."""
    infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    addrs = sorted({info[4][0] for info in infos})
    if not addrs:
        raise ValueError("DNS resolution returned no addresses")
    for addr in addrs:
        if not _is_public_ip(addr):
            raise ValueError(f"resolved non-public IP {addr}")
    return addrs[0]


def _normalize_service_url(url: str) -> str:
    u = urlparse(url.strip())
    host = (u.hostname or "").lower().rstrip(".")
    port = f":{u.port}" if u.port and not ((u.scheme == "https" and u.port == 443) or (u.scheme == "http" and u.port == 80)) else ""
    path = u.path.rstrip("/")
    return f"{u.scheme.lower()}://{host}{port}{path}"


def service_url_ok(url: str) -> bool:
    cleaned = (url or "").strip()
    if not cleaned or any(ord(c) < 32 or c.isspace() for c in cleaned):
        return False
    try:
        u = urlparse(cleaned)
        port = u.port
    except ValueError:
        return False
    if u.username or u.password or not u.hostname or u.query or u.fragment:
        return False
    host = u.hostname.lower().rstrip(".")
    if host in _extra_service_hosts():
        if host in _LOOPBACK_HOSTS:
            return u.scheme in ("http", "https")
        return u.scheme == "https" and port in (None, 443)
    return u.scheme == "https" and port in (None, 443) and host in _TEAMS_SERVICE_HOSTS


def _adaptive_card_attachment(card: dict[str, Any]) -> dict[str, Any]:
    return {"contentType": "application/vnd.microsoft.card.adaptive", "content": card}


def _reply_card(reply: dict[str, Any]) -> dict[str, Any]:
    links = [x for x in (reply.get("links") or []) if isinstance(x, dict) and x.get("url")]
    actions = [
        {"type": "Action.OpenUrl", "title": str(lnk.get("text") or "Open in Conclave")[:80], "url": str(lnk["url"])}
        for lnk in links[:5]
    ]
    return {
        "type": "AdaptiveCard",
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "version": "1.5",
        "body": [{"type": "TextBlock", "text": str(reply.get("text") or ""), "wrap": True}],
        **({"actions": actions} if actions else {}),
    }


def _personal_card(item: dict[str, Any]) -> dict[str, Any]:
    title = str(item.get("title") or "Conclave notification")
    label = str(item.get("label") or "")
    body_text = str(item.get("body") or "").strip()
    items = item.get("items") or []
    link = str(item.get("link") or "")
    approval_id = item.get("approval_id")

    body: list[dict[str, Any]] = []
    if label:
        body.append({"type": "TextBlock", "text": label, "isSubtle": True, "size": "Small", "wrap": True})
    body.append({"type": "TextBlock", "text": title, "weight": "Bolder", "size": "Medium", "wrap": True})
    if body_text:
        body.append({"type": "TextBlock", "text": body_text[:1200], "wrap": True})
    for entry in items[:10]:
        t = str(entry.get("title") or "")
        u = str(entry.get("link") or "")
        body.append({"type": "TextBlock", "text": f"- [{t}]({u})" if u else f"- {t}", "wrap": True})

    actions: list[dict[str, Any]] = []
    if approval_id:
        actions.extend(
            [
                {
                    "type": "Action.Submit",
                    "title": "Approve",
                    "style": "positive",
                    "data": {"action": "approval_decide", "approval_id": approval_id, "allow": True},
                },
                {
                    "type": "Action.Submit",
                    "title": "Decline",
                    "style": "destructive",
                    "data": {"action": "approval_decide", "approval_id": approval_id, "allow": False},
                },
            ]
        )
    if link:
        actions.append({"type": "Action.OpenUrl", "title": "Open in Conclave", "url": link})
    return {
        "type": "AdaptiveCard",
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "version": "1.5",
        "body": body,
        **({"actions": actions} if actions else {}),
    }


class TeamsAdapter:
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
            no_cookies = http.cookiejar.CookieJar(policy=http.cookiejar.DefaultCookiePolicy(allowed_domains=[]))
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

    # ------------------------------------------------------------------ Bot Framework JWT validation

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

    # ------------------------------------------------------------------ Bot Framework OAuth2 token

    async def _connector_token(self, *, force: bool = False) -> str:
        now = time.monotonic()
        if not force and self._access_token and now < self._token_expires_at - 120:
            return self._access_token
        resp = await self._http_client().post(
            self.token_url,
            data={
                "grant_type": "client_credentials",
                "client_id": self.app_id,
                "client_secret": self.app_password,
                "scope": "https://api.botframework.com/.default",
            },
        )
        if resp.status_code >= 300:
            raise RuntimeError(f"oauth_http_{resp.status_code}")
        data = resp.json()
        tok = str(data.get("access_token") or "")
        if not tok:
            raise RuntimeError("oauth_missing_token")
        expires_in = int(data.get("expires_in") or 3600)
        self._access_token = tok
        self._token_expires_at = now + max(60, expires_in)
        return tok

    async def check_connection(self) -> bool:
        if not self.configured():
            return False
        try:
            await self._connector_token()
            res = await self.core.report_connection(
                "teams",
                workspace_id=self.tenant_id,
                workspace_name=self.tenant_id or "Microsoft Teams",
                bot_name=self.bot_name,
                state="ok",
            )
            self.enabled_in_core = bool(res.get("enabled", True))
            return True
        except Exception as exc:  # noqa: BLE001
            log.warning("teams heartbeat error: %s", type(exc).__name__)
            try:
                await self.core.report_connection("teams", state="error", detail=str(exc)[:200] or type(exc).__name__)
            except (httpx.HTTPError, CoreError):
                pass
            return False

    # ------------------------------------------------------------------ Connector API calls

    async def _connector_send(
        self,
        method: str,
        service_url: str,
        conversation_id: str,
        payload: dict[str, Any],
        *,
        activity_id: str = "",
    ) -> tuple[bool, str, float | None, bool, str]:
        """Send or update a Teams activity. Returns (ok, ref, retry_after, gone, error)."""
        if not service_url_ok(service_url):
            return False, "", None, True, "invalid_service_url"
        u = urlparse(service_url.strip())
        host = (u.hostname or "").lower().rstrip(".")
        base_path = u.path.rstrip("/")
        conv_seg = quote(conversation_id, safe="")
        rel_path = f"{base_path}/v3/conversations/{conv_seg}/activities"
        if activity_id:
            rel_path = f"{rel_path}/{quote(activity_id, safe='')}"

        headers: dict[str, str] = {}
        extensions: dict[str, Any] = {}
        if self.transport is None and host not in _extra_service_hosts():
            try:
                pinned_ip = await asyncio.to_thread(_resolve_pinned_public_ip, host, 443)
            except OSError:  # the name can't be looked up just now
                return False, "", 30.0, False, "dns_failed"
            except ValueError:
                return False, "", None, True, "disallowed_service_ip"
            ip_host = f"[{pinned_ip}]" if ":" in pinned_ip else pinned_ip
            url = f"https://{ip_host}:443{rel_path}"
            headers["Host"] = host
            extensions["sni_hostname"] = host
        else:
            url = f"{service_url.strip().rstrip('/')}/v3/conversations/{conv_seg}/activities"
            if activity_id:
                url = f"{url}/{quote(activity_id, safe='')}"

        client = self._http_client()
        for renew in (False, True):  # a token that was withdrawn early is replaced once
            headers["Authorization"] = f"Bearer {await self._connector_token(force=renew)}"
            resp = await client.request(
                method,
                url,
                json=payload,
                headers=headers,
                extensions=extensions or None,
            )
            if resp.status_code != 401:
                break
        if resp.status_code == 429:
            retry = float(resp.headers.get("retry-after", "5") or "5")
            return False, "", retry, False, "ratelimited"
        if resp.status_code in (403, 404):
            return False, "", None, True, f"http_{resp.status_code}"
        if resp.status_code >= 300:
            return False, "", None, False, f"http_{resp.status_code}"
        try:
            ref = str((resp.json() or {}).get("id") or "")
        except ValueError:
            ref = ""
        return True, ref, None, False, ""

    # ------------------------------------------------------------------ inbound activity handler

    async def handle_activity_http(
        self, raw_body: bytes, authorization: str | None
    ) -> dict[str, Any]:
        if not self.configured():
            raise HTTPException(404, "Teams adapter is not configured")
        try:
            activity = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise HTTPException(400, "invalid JSON activity") from exc
        if not isinstance(activity, dict):
            raise HTTPException(400, "invalid activity")
        service_url = str(activity.get("serviceUrl") or "").strip()
        claims = await self.verify_jwt(authorization, service_url)

        atype = str(activity.get("type") or "")
        conv = activity.get("conversation") or {}
        raw_conv_id = str(conv.get("id") or "")
        conv_type = str(conv.get("conversationType") or "")
        scope = "personal" if conv_type == "personal" else "channel"
        channel_data = activity.get("channelData") or {}
        activity_tenant = str(
            (channel_data.get("tenant") or {}).get("id") or conv.get("tenantId") or ""
        ).strip()
        token_tid = str(claims.get("tid") or "").strip()
        if self.tenant_id:
            if token_tid and token_tid.lower() != self.tenant_id.lower():
                raise HTTPException(403, "untrusted Teams tenant")
            if not activity_tenant or activity_tenant.lower() != self.tenant_id.lower():
                raise HTTPException(403, "activity from untrusted Teams tenant")
            workspace_id = self.tenant_id
        else:
            if not activity_tenant:
                raise HTTPException(403, "missing Teams tenant id")
            workspace_id = activity_tenant
        if scope == "channel":
            conversation_id = str(
                (channel_data.get("channel") or {}).get("id") or raw_conv_id.split(";messageid=")[0]
            )
            thread_ref = raw_conv_id if ";messageid=" in raw_conv_id else str(activity.get("replyToId") or activity.get("id") or "")
        else:
            conversation_id = raw_conv_id
            thread_ref = ""
        from_obj = activity.get("from") or {}
        recipient_obj = activity.get("recipient") or {}
        user_id = str(from_obj.get("aadObjectId") or from_obj.get("id") or "")
        user_name = str(from_obj.get("name") or "")
        event_id = str(activity.get("id") or "")

        if not conversation_id:
            return {}

        if atype in ("conversationUpdate", "installationUpdate"):
            await self.core.send_event(
                "teams",
                {
                    "event_id": event_id or f"inst:{conversation_id}:{int(time.time())}",
                    "type": "installed",
                    "workspace_id": workspace_id,
                    "user_id": user_id,
                    "user_name": user_name,
                    "scope": scope,
                    "conversation_id": conversation_id,
                    "service_url": service_url,
                    "service_url_verified": True,
                },
            )
            return {}

        if atype == "invoke" and activity.get("name") == "adaptiveCard/action":
            action_data = ((activity.get("value") or {}).get("action") or {}).get("data") or {}
            if action_data.get("action") == "approval_decide" and user_id:
                res = await self.core.send_event(
                    "teams",
                    {
                        "event_id": event_id or f"inv:{conversation_id}:{user_id}:{action_data.get('approval_id')}",
                        "type": "decide",
                        "workspace_id": workspace_id,
                        "user_id": user_id,
                        "user_name": user_name,
                        "scope": scope,
                        "conversation_id": conversation_id,
                        "thread_ref": thread_ref,
                        "service_url": service_url,
                        "service_url_verified": True,
                        "approval_id": str(action_data.get("approval_id") or ""),
                        "allow": bool(action_data.get("allow")),
                    },
                )
                replies = res.get("replies") or []
                if replies:
                    return {
                        "statusCode": 200,
                        "type": "application/vnd.microsoft.card.adaptive",
                        "value": _reply_card(replies[0]),
                    }
            return {"statusCode": 200, "type": "application/vnd.microsoft.activity.message", "value": "Done"}

        if atype != "message":
            return {}
        if from_obj.get("id") and from_obj.get("id") == recipient_obj.get("id"):
            return {}
        if not user_id or not event_id:
            return {}

        # Message ids are times in milliseconds, unique only within their conversation.
        seen_id = f"{conversation_id}:{event_id}"[-300:]
        val = activity.get("value")
        if isinstance(val, dict) and val.get("action") == "approval_decide":
            event = {
                "event_id": seen_id,
                "type": "decide",
                "workspace_id": workspace_id,
                "user_id": user_id,
                "user_name": user_name,
                "scope": scope,
                "conversation_id": conversation_id,
                "thread_ref": thread_ref,
                "service_url": service_url,
                "service_url_verified": True,
                "approval_id": str(val.get("approval_id") or ""),
                "allow": bool(val.get("allow")),
            }
        else:
            cleaned = plain_text(activity, self.bot_name)
            event = {
                "event_id": seen_id,
                "type": "message",
                "workspace_id": workspace_id,
                "user_id": user_id,
                "user_name": user_name,
                "scope": scope,
                "conversation_id": conversation_id,
                "thread_ref": thread_ref,
                "service_url": service_url,
                "service_url_verified": True,
                "text": cleaned[:12_000],
            }

        res = await self.core.send_event("teams", event)
        reply_to_id = str(activity.get("replyToId") or "")
        for reply in res.get("replies") or []:
            await self._send_activity_reply(
                service_url=service_url,
                raw_conv_id=raw_conv_id,
                activity_id=event_id,
                reply_to_id=reply_to_id,
                reply=reply,
            )
        return {}

    async def _send_activity_reply(
        self,
        *,
        service_url: str,
        raw_conv_id: str,
        activity_id: str,
        reply_to_id: str,
        reply: dict[str, Any],
    ) -> None:
        links = reply.get("links") or []
        if reply.get("replace") and reply_to_id:
            payload: dict[str, Any] = {
                "type": "message",
                "id": reply_to_id,
                "attachments": [_adaptive_card_attachment(_reply_card(reply))],
            }
            await self._connector_send("PUT", service_url, raw_conv_id, payload, activity_id=reply_to_id)
            return
        if links:
            payload = {
                "type": "message",
                "replyToId": activity_id,
                "attachments": [_adaptive_card_attachment(_reply_card(reply))],
            }
        else:
            payload = {
                "type": "message",
                "replyToId": activity_id,
                "text": str(reply.get("text") or ""),
            }
        await self._connector_send("POST", service_url, raw_conv_id, payload, activity_id=activity_id)

    # ------------------------------------------------------------------ proactive outbox

    async def drain_outbox(self) -> int:
        if not self.configured() or not self.enabled_in_core:
            return 0
        try:
            items = await self.core.claim_outbox("teams", limit=10)
        except (httpx.HTTPError, CoreError) as exc:
            log.debug("teams outbox claim skipped: %s", type(exc).__name__)
            return 0
        if not items:
            return 0
        # Preserve per-(conversation, thread) FIFO ordering while delivering distinct conversations concurrently.
        groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for idx, item in enumerate(items):
            to = item.get("to") or {}
            conv_id = str(to.get("conversation_id") or item.get("conversation_id") or "")
            thread_key = str(
                to.get("thread_ref")
                or to.get("thread_id")
                or to.get("reply_to")
                or item.get("thread_ref")
                or item.get("thread_id")
                or item.get("reply_to")
                or ""
            )
            key = (conv_id, thread_key) if conv_id else (f"__invalid_{idx}", str(item.get("delivery_id") or idx))
            groups.setdefault(key, []).append(item)

        sem = asyncio.Semaphore(5)

        async def _run_group(group: list[dict[str, Any]]) -> None:
            async with sem:
                for item in group:
                    try:
                        await self._deliver_item(item)
                    except Exception as exc:  # noqa: BLE001
                        log.warning(
                            "teams delivery %s raised unexpectedly: %s",
                            item.get("delivery_id", "?"),
                            type(exc).__name__,
                        )

        results = await asyncio.gather(*(_run_group(group) for group in groups.values()), return_exceptions=True)
        for res in results:
            if isinstance(res, BaseException) and not isinstance(res, Exception):
                raise res
            if isinstance(res, Exception):
                log.warning("teams outbox group failed: %s", type(res).__name__)
        return len(items)

    async def _deliver_item(self, item: dict[str, Any]) -> None:
        from conclave_edge_obs import start_span

        did = str(item["delivery_id"])
        attempt = int(item["attempt"])
        parent_carrier = {"traceparent": item["traceparent"]} if item.get("traceparent") else None
        with start_span(
            "chat.teams.deliver",
            parent_carrier=parent_carrier,
            delivery_id=did,
            kind=str(item.get("kind") or ""),
        ):
            to = item.get("to") or {}
            conv_id = str(to.get("conversation_id") or "")
            service_url = str(to.get("service_url") or "")
            if not conv_id or not service_url or not service_url_ok(service_url):
                await self.core.report_sent(
                    "teams", did, attempt=attempt, ok=False, gone=True, error="invalid conversation reference"
                )
                return
            try:
                card = item["card"] if item.get("kind") == "room" else _personal_card(item)
                target_conv = conv_id
                thread_ref = str(to.get("thread_ref") or "")
                if thread_ref and to.get("scope") == "channel":
                    target_conv = thread_ref if ";messageid=" in thread_ref else f"{conv_id};messageid={thread_ref}"
                update_ref = str(to.get("update_ref") or "")
                payload: dict[str, Any] = {
                    "type": "message",
                    "attachments": [_adaptive_card_attachment(card)],
                }
                if update_ref:
                    payload["id"] = update_ref
                    ok, ref, retry, gone, err = await self._connector_send(
                        "PUT", service_url, target_conv, payload, activity_id=update_ref
                    )
                else:
                    ok, ref, retry, gone, err = await self._connector_send(
                        "POST", service_url, target_conv, payload
                    )
                await self.core.report_sent(
                    "teams", did, attempt=attempt, ok=ok, ref=ref, retry_after=retry, gone=gone, error=err
                )
            except Exception as exc:  # noqa: BLE001
                log.warning("teams delivery %s failed: %s", did, type(exc).__name__)
                try:
                    await self.core.report_sent("teams", did, attempt=attempt, ok=False, error=type(exc).__name__)
                except (httpx.HTTPError, CoreError):
                    pass
