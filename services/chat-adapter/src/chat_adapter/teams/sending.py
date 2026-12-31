from __future__ import annotations

import asyncio
import logging
import time
from typing import Any
from urllib.parse import quote, urlparse

import httpx

from chat_adapter.core_client import CoreError
from chat_adapter.teams.cards import _adaptive_card_attachment, _personal_card, _reply_card
from chat_adapter.teams.service_urls import _extra_service_hosts, _resolve_pinned_public_ip, service_url_ok

log = logging.getLogger("conclave.chat.teams")


class MessageSending:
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
        except Exception as exc:
            log.warning("teams heartbeat error: %s", type(exc).__name__)
            try:
                await self.core.report_connection(
                    "teams", state="error", detail=str(exc)[:200] or type(exc).__name__
                )
            except (httpx.HTTPError, CoreError):
                pass
            return False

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
            except OSError:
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
        for renew in (False, True):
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
            key = (
                (conv_id, thread_key)
                if conv_id
                else (f"__invalid_{idx}", str(item.get("delivery_id") or idx))
            )
            groups.setdefault(key, []).append(item)

        sem = asyncio.Semaphore(5)

        async def _run_group(group: list[dict[str, Any]]) -> None:
            async with sem:
                for item in group:
                    try:
                        await self._deliver_item(item)
                    except Exception as exc:
                        log.warning(
                            "teams delivery %s raised unexpectedly: %s",
                            item.get("delivery_id", "?"),
                            type(exc).__name__,
                        )

        results = await asyncio.gather(
            *(_run_group(group) for group in groups.values()), return_exceptions=True
        )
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
                    target_conv = (
                        thread_ref if ";messageid=" in thread_ref else f"{conv_id};messageid={thread_ref}"
                    )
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
            except Exception as exc:
                log.warning("teams delivery %s failed: %s", did, type(exc).__name__)
                try:
                    await self.core.report_sent(
                        "teams", did, attempt=attempt, ok=False, error=type(exc).__name__
                    )
                except (httpx.HTTPError, CoreError):
                    pass
