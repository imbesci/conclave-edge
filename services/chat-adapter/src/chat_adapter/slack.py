"""Slack side of the chat adapter: Events API, Interactivity, Block Kit, and outbox delivery.

Off completely unless ``CONCLAVE_SLACK_BOT_TOKEN`` and ``CONCLAVE_SLACK_SIGNING_SECRET`` are both set.
Never logs message content.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import logging
import os
import re
import time
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import HTTPException

from .core_client import CoreChatClient, CoreError

log = logging.getLogger("conclave.chat.slack")

MAX_BODY_BYTES = 262_144
REPLAY_WINDOW_SECONDS = 300
# Errors about this person or channel. One about the bot itself ("token_revoked", "account_inactive") is tried again.
_GONE_ERRORS = frozenset(
    {
        "cannot_dm_bot",
        "channel_not_found",
        "is_archived",
        "not_in_channel",
        "user_not_found",
        "user_is_bot",
    }
)


_MARKUP_RE = re.compile(r"<([^<>|]+)(?:\|([^<>]*))?>")


def plain_text(text: str, names: dict[str, str]) -> str:
    """A Slack message as people see it: links, mentions and the three characters that Slack encodes."""

    def show(m: re.Match[str]) -> str:
        target, label = m[1], m[2] or ""
        if target[0] == "@":
            return f"@{label or names.get(target[1:]) or 'someone'}"
        if target[0] == "#":
            return f"#{label or 'channel'}"
        if target[0] == "!":
            return label or f"@{target[1:].split('^')[0]}"
        address = target.removeprefix("mailto:")
        return address if not label or label in (address, re.sub(r"^https?://", "", address)) else f"{label} ({address})"

    text = _MARKUP_RE.sub(show, text)
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").strip()


def _escape_mrkdwn(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def verify_slack_signature(
    signing_secret: str, timestamp: str | None, signature: str | None, raw_body: bytes
) -> None:
    if not timestamp or not signature:
        raise HTTPException(401, "missing Slack signature or timestamp")
    try:
        ts = int(timestamp)
    except ValueError as exc:
        raise HTTPException(401, "invalid Slack timestamp") from exc
    if abs(time.time() - ts) > REPLAY_WINDOW_SECONDS:
        raise HTTPException(401, "Slack request timestamp outside replay window")
    basestring = f"v0:{timestamp}:".encode() + raw_body
    expected = "v0=" + hmac.new(signing_secret.encode("utf-8"), basestring, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise HTTPException(401, "invalid Slack signature")


def _reply_blocks(reply: dict[str, Any]) -> list[dict[str, Any]]:
    text = str(reply.get("text") or "")
    blocks: list[dict[str, Any]] = [
        {"type": "section", "text": {"type": "mrkdwn", "text": _escape_mrkdwn(text)[:3000] or " "}}
    ]
    links = [x for x in (reply.get("links") or []) if isinstance(x, dict) and x.get("url")]
    if links:
        buttons = [
            {
                "type": "button",
                "text": {"type": "plain_text", "text": str(lnk.get("text") or "Open in Conclave")[:75]},
                "action_id": f"conclave_open_{i}",
                "url": str(lnk["url"]),
            }
            for i, lnk in enumerate(links[:5])
        ]
        blocks.append({"type": "actions", "elements": buttons})
    return blocks


def _personal_blocks(item: dict[str, Any]) -> list[dict[str, Any]]:
    title = str(item.get("title") or "Conclave notification")
    label = str(item.get("label") or "")
    body = str(item.get("body") or "").strip()
    items = item.get("items") or []
    link = str(item.get("link") or "")
    approval_id = item.get("approval_id")

    blocks: list[dict[str, Any]] = []
    if label:
        blocks.append(
            {"type": "context", "elements": [{"type": "mrkdwn", "text": f"*{_escape_mrkdwn(label)}*"}]}
        )
    blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": f"*{_escape_mrkdwn(title)[:2900]}*"}})
    if body:
        blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": _escape_mrkdwn(body)[:3000]}})
    if items:
        lines = []
        for entry in items[:10]:
            t = _escape_mrkdwn(str(entry.get("title") or ""))
            u = str(entry.get("link") or "")
            lines.append(f"• <{u}|{t}>" if u else f"• {t}")
        if lines:
            blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": "\n".join(lines)[:3000]}})
    elements: list[dict[str, Any]] = []
    if approval_id:
        elements.extend(
            [
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "Approve"},
                    "style": "primary",
                    "action_id": "conclave_approve",
                    "value": json.dumps({"action": "approval_decide", "approval_id": approval_id, "allow": True}),
                },
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "Decline"},
                    "style": "danger",
                    "action_id": "conclave_decline",
                    "value": json.dumps({"action": "approval_decide", "approval_id": approval_id, "allow": False}),
                },
            ]
        )
    if link:
        elements.append(
            {
                "type": "button",
                "text": {"type": "plain_text", "text": "Open in Conclave"},
                "action_id": "conclave_open",
                "url": link,
            }
        )
    if elements:
        blocks.append({"type": "actions", "elements": elements})
    return blocks


class SlackAdapter:
    def __init__(
        self,
        core: CoreChatClient,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.core = core
        self.transport = transport
        self.bot_user_id: str = ""
        self.workspace_id: str = ""
        self.workspace_name: str = ""
        self.bot_name: str = ""
        self.enabled_in_core: bool = True
        self._user_names: dict[str, tuple[str, float]] = {}
        self._tasks: set[asyncio.Task] = set()

    @property
    def bot_token(self) -> str:
        return os.environ.get("CONCLAVE_SLACK_BOT_TOKEN", "").strip()

    @property
    def signing_secret(self) -> str:
        return os.environ.get("CONCLAVE_SLACK_SIGNING_SECRET", "").strip()

    @property
    def api_base(self) -> str:
        return os.environ.get("CONCLAVE_SLACK_API_BASE", "https://slack.com/api").strip().rstrip("/")

    def configured(self) -> bool:
        return bool(self.bot_token and self.signing_secret)

    def _expected_workspace_id(self) -> str:
        return (self.workspace_id or os.environ.get("CONCLAVE_SLACK_WORKSPACE_ID", "")).strip()

    def _workspace_ok(self, workspace_id: str) -> bool:
        expected = self._expected_workspace_id()
        if expected:
            return bool(workspace_id) and workspace_id == expected
        return bool(workspace_id)

    def _response_url_ok(self, url: str) -> bool:
        try:
            u = urlparse(url)
        except ValueError:
            return False
        if u.username or u.password or not u.hostname:
            return False
        host = u.hostname.lower()
        if u.scheme == "https" and (host == "hooks.slack.com" or host.endswith(".slack.com")):
            return True
        extra = {
            h.strip().lower()
            for h in os.environ.get("CONCLAVE_SLACK_ALLOWED_RESPONSE_HOSTS", "").split(",")
            if h.strip()
        }
        base = urlparse(self.api_base)
        if base.hostname and base.hostname.lower() in ("127.0.0.1", "localhost"):
            extra.add(base.hostname.lower())
        if host in extra:
            return u.scheme == "https" or (u.scheme == "http" and host in ("127.0.0.1", "localhost"))
        return False

    def _spawn(self, coro) -> None:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def wait_pending(self, timeout: float = 5.0) -> None:
        if not self._tasks:
            return
        await asyncio.wait_for(asyncio.gather(*list(self._tasks), return_exceptions=True), timeout=timeout)

    async def _api(self, method: str, payload: dict[str, Any]) -> tuple[dict[str, Any], float | None]:
        async with httpx.AsyncClient(
            headers={"Authorization": f"Bearer {self.bot_token}"},
            timeout=10.0,
            follow_redirects=False,
            transport=self.transport,
        ) as client:
            resp = await client.post(f"{self.api_base}/{method}", json=payload)
        if resp.status_code == 429:
            retry = float(resp.headers.get("retry-after", "5") or "5")
            return {"ok": False, "error": "ratelimited"}, retry
        if resp.status_code >= 300:
            return {"ok": False, "error": f"http_{resp.status_code}"}, None
        try:
            return resp.json(), None
        except ValueError:
            return {"ok": False, "error": "invalid_json"}, None

    async def _post_response_url(self, url: str, payload: dict[str, Any]) -> bool:
        if not self._response_url_ok(url):
            return False
        try:
            async with httpx.AsyncClient(
                timeout=10.0, follow_redirects=False, transport=self.transport
            ) as client:
                resp = await client.post(url, json=payload)
            return resp.status_code < 300
        except httpx.HTTPError:
            return False

    async def _user_display_name(self, user_id: str) -> str:
        if not user_id:
            return ""
        cached = self._user_names.get(user_id)
        now = time.monotonic()
        if cached and now - cached[1] < 600:
            return cached[0]
        try:
            async with httpx.AsyncClient(
                headers={"Authorization": f"Bearer {self.bot_token}"},
                timeout=5.0,
                follow_redirects=False,
                transport=self.transport,
            ) as client:
                resp = await client.get(f"{self.api_base}/users.info", params={"user": user_id})
            if resp.status_code == 200:
                data = resp.json()
                if data.get("ok") and isinstance(data.get("user"), dict):
                    u = data["user"]
                    prof = u.get("profile") or {}
                    name = str(
                        prof.get("display_name")
                        or prof.get("real_name")
                        or u.get("real_name")
                        or u.get("name")
                        or ""
                    ).strip()[:200]
                    if len(self._user_names) > 1000:
                        self._user_names.clear()
                    self._user_names[user_id] = (name, now)
                    return name
        except (httpx.HTTPError, ValueError):
            pass
        return ""

    async def check_connection(self) -> bool:
        if not self.configured():
            return False
        try:
            data, _ = await self._api("auth.test", {})
            if data.get("ok"):
                self.bot_user_id = str(data.get("user_id") or "")
                self.workspace_id = str(data.get("team_id") or "")
                self.workspace_name = str(data.get("team") or "")
                self.bot_name = str(data.get("user") or "Conclave")
                res = await self.core.report_connection(
                    "slack",
                    workspace_id=self.workspace_id,
                    workspace_name=self.workspace_name,
                    bot_name=self.bot_name,
                    state="ok",
                )
                self.enabled_in_core = bool(res.get("enabled", True))
                return True
            err = str(data.get("error") or "auth_failed")
            await self.core.report_connection("slack", state="error", detail=f"Slack auth.test failed: {err}")
            return False
        except (httpx.HTTPError, CoreError) as exc:
            log.warning("slack heartbeat error: %s", type(exc).__name__)
            try:
                await self.core.report_connection("slack", state="error", detail=type(exc).__name__)
            except (httpx.HTTPError, CoreError):
                pass
            return False

    # ------------------------------------------------------------------ inbound endpoints

    async def handle_events_http(
        self, raw_body: bytes, timestamp: str | None, signature: str | None
    ) -> dict[str, Any]:
        if not self.configured():
            raise HTTPException(404, "Slack adapter is not configured")
        verify_slack_signature(self.signing_secret, timestamp, signature, raw_body)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise HTTPException(400, "invalid JSON body") from exc
        if not isinstance(payload, dict):
            raise HTTPException(400, "invalid payload")
        if payload.get("type") == "url_verification":
            return {"challenge": str(payload.get("challenge") or "")}
        if payload.get("type") == "event_callback":
            ev = payload.get("event") if isinstance(payload.get("event"), dict) else {}
            ev_team = str(payload.get("team_id") or ev.get("team") or "").strip()
            if not self._workspace_ok(ev_team):
                return {"ok": True}
            self._spawn(self._process_event_callback(payload))
        return {"ok": True}

    async def _process_event_callback(self, payload: dict[str, Any]) -> None:
        try:
            event = payload.get("event")
            if not isinstance(event, dict):
                return
            workspace_id = str(payload.get("team_id") or event.get("team") or "").strip()
            if not self._workspace_ok(workspace_id):
                return
            if event.get("bot_id") or event.get("subtype"):
                return
            user_id = str(event.get("user") or "")
            if not user_id or (self.bot_user_id and user_id == self.bot_user_id):
                return
            etype = str(event.get("type") or "")
            channel = str(event.get("channel") or "")
            if not channel:
                return
            raw_text = str(event.get("text") or "")
            if etype == "app_mention":
                scope = "channel"
                thread_ref = str(event.get("thread_ts") or event.get("ts") or "")
                cleaned = self._strip_bot_mention(raw_text)
            elif etype == "message" and event.get("channel_type") == "im":
                scope = "personal"
                thread_ref = str(event.get("thread_ts") or "")
                cleaned = raw_text.strip()
            else:
                return
            mentioned = list(dict.fromkeys(re.findall(r"<@([UW][A-Z0-9]+)>", cleaned)))[:20]
            cleaned = plain_text(cleaned, {uid: await self._user_display_name(uid) for uid in mentioned})
            event_id = str(
                payload.get("event_id") or f"ev:{channel}:{event.get('event_ts') or event.get('ts') or ''}"
            )
            user_name = await self._user_display_name(user_id)
            res = await self.core.send_event(
                "slack",
                {
                    "event_id": event_id,
                    "type": "message",
                    "workspace_id": workspace_id,
                    "user_id": user_id,
                    "user_name": user_name,
                    "scope": scope,
                    "conversation_id": channel,
                    "thread_ref": thread_ref,
                    "text": cleaned[:12_000],
                },
            )
            for reply in res.get("replies") or []:
                await self._send_reply(channel, user_id, scope, thread_ref, reply)
        except Exception as exc:  # noqa: BLE001 - background task must never crash loop
            log.warning("slack event handling failed: %s", type(exc).__name__)

    def _strip_bot_mention(self, text: str) -> str:
        if self.bot_user_id:
            text = re.sub(rf"<@{re.escape(self.bot_user_id)}(?:\|[^>]+)?>", "", text)
        else:
            text = re.sub(r"^\s*<@U[A-Z0-9]+(?:\|[^>]+)?>\s*", "", text)
        return text.strip()

    async def _send_reply(
        self,
        channel: str,
        user_id: str,
        scope: str,
        thread_ref: str,
        reply: dict[str, Any],
    ) -> None:
        text = str(reply.get("text") or "")
        blocks = _reply_blocks(reply)
        body: dict[str, Any] = {"channel": channel, "text": text, "blocks": blocks}
        if thread_ref:
            body["thread_ts"] = thread_ref
        if reply.get("private") and scope == "channel":
            body["user"] = user_id
            await self._api("chat.postEphemeral", body)
        else:
            await self._api("chat.postMessage", body)

    async def handle_interactions_http(
        self, raw_body: bytes, timestamp: str | None, signature: str | None
    ) -> dict[str, Any]:
        if not self.configured():
            raise HTTPException(404, "Slack adapter is not configured")
        verify_slack_signature(self.signing_secret, timestamp, signature, raw_body)
        parsed_form = parse_qs(raw_body.decode("utf-8", errors="ignore"))
        raw_payload = (parsed_form.get("payload") or [""])[0]
        if not raw_payload:
            raise HTTPException(400, "missing interaction payload")
        try:
            data = json.loads(raw_payload)
        except json.JSONDecodeError as exc:
            raise HTTPException(400, "invalid interaction payload") from exc
        if isinstance(data, dict) and data.get("type") == "block_actions":
            act_team = str((data.get("team") or {}).get("id") or (data.get("user") or {}).get("team_id") or "").strip()
            if not self._workspace_ok(act_team):
                return {}
            self._spawn(self._process_block_actions(data))
        return {}

    async def _process_block_actions(self, data: dict[str, Any]) -> None:
        try:
            workspace_id = str(
                (data.get("team") or {}).get("id") or (data.get("user") or {}).get("team_id") or ""
            ).strip()
            if not self._workspace_ok(workspace_id):
                return
            actions = data.get("actions") or []
            user_obj = data.get("user") or {}
            user_id = str(user_obj.get("id") or "")
            user_name = str(user_obj.get("name") or user_obj.get("username") or "")
            channel = str((data.get("channel") or {}).get("id") or "")
            msg_obj = data.get("message") or {}
            msg_ts = str(msg_obj.get("ts") or (data.get("container") or {}).get("message_ts") or "")
            thread_ref = str(msg_obj.get("thread_ts") or msg_ts)
            response_url = str(data.get("response_url") or "")
            scope = "personal" if channel.startswith("D") else "channel"
            if not user_id or not channel:
                return

            for act in actions:
                if not isinstance(act, dict):
                    continue
                if act.get("action_id") not in ("conclave_approve", "conclave_decline"):
                    continue
                try:
                    val = json.loads(str(act.get("value") or "{}"))
                except json.JSONDecodeError:
                    continue
                approval_id = str(val.get("approval_id") or "")
                allow = val.get("allow")
                if not approval_id or not isinstance(allow, bool):
                    continue
                action_ts = str(act.get("action_ts") or data.get("trigger_id") or "")
                event_id = f"act:{channel}:{msg_ts}:{action_ts}:{user_id}"
                res = await self.core.send_event(
                    "slack",
                    {
                        "event_id": event_id,
                        "type": "decide",
                        "workspace_id": workspace_id,
                        "user_id": user_id,
                        "user_name": user_name,
                        "scope": scope,
                        "conversation_id": channel,
                        "thread_ref": thread_ref,
                        "approval_id": approval_id,
                        "allow": allow,
                    },
                )
                for reply in res.get("replies") or []:
                    await self._send_interaction_reply(
                        response_url, channel, user_id, scope, msg_ts, thread_ref, reply
                    )
        except Exception as exc:  # noqa: BLE001
            log.warning("slack interaction handling failed: %s", type(exc).__name__)

    async def _send_interaction_reply(
        self,
        response_url: str,
        channel: str,
        user_id: str,
        scope: str,
        msg_ts: str,
        thread_ref: str,
        reply: dict[str, Any],
    ) -> None:
        text = str(reply.get("text") or "")
        blocks = _reply_blocks(reply)
        if response_url:
            if reply.get("replace"):
                payload = {"replace_original": True, "text": text, "blocks": blocks}
            elif reply.get("private"):
                payload = {
                    "response_type": "ephemeral",
                    "replace_original": False,
                    "text": text,
                    "blocks": blocks,
                }
            else:
                payload = {
                    "response_type": "in_channel",
                    "replace_original": False,
                    "text": text,
                    "blocks": blocks,
                }
            if await self._post_response_url(response_url, payload):
                return
        if reply.get("replace") and msg_ts:
            await self._api("chat.update", {"channel": channel, "ts": msg_ts, "text": text, "blocks": blocks})
        else:
            await self._send_reply(channel, user_id, scope, thread_ref, reply)

    # ------------------------------------------------------------------ outbound outbox

    async def drain_outbox(self) -> int:
        if not self.configured() or not self.enabled_in_core:
            return 0
        try:
            items = await self.core.claim_outbox("slack", limit=10)
        except (httpx.HTTPError, CoreError) as exc:
            log.debug("slack outbox claim skipped: %s", type(exc).__name__)
            return 0
        for item in items:
            await self._deliver_item(item)
        return len(items)

    async def _deliver_item(self, item: dict[str, Any]) -> None:
        did = str(item["delivery_id"])
        attempt = int(item["attempt"])
        to = item.get("to") or {}
        try:
            if item.get("kind") == "room":
                card = item.get("card") or {}
                blocks = card.get("blocks") or []
                channel = str(to.get("conversation_id") or "")
                update_ref = str(to.get("update_ref") or "")
                title = str(item.get("title") or "Conclave")
                if update_ref:
                    data, retry = await self._api(
                        "chat.update", {"channel": channel, "ts": update_ref, "text": title, "blocks": blocks}
                    )
                else:
                    body: dict[str, Any] = {"channel": channel, "text": title, "blocks": blocks}
                    if to.get("thread_ref"):
                        body["thread_ts"] = str(to["thread_ref"])
                    data, retry = await self._api("chat.postMessage", body)
            else:
                channel = str(to.get("conversation_id") or "")
                if not channel:
                    uid = str(to.get("user_id") or "")
                    if not uid:
                        await self.core.report_sent("slack", did, attempt=attempt, ok=False, gone=True, error="no user_id")
                        return
                    opened, retry = await self._api("conversations.open", {"users": uid})
                    if not opened.get("ok"):
                        err = str(opened.get("error") or "open_failed")
                        await self.core.report_sent(
                            "slack",
                            did,
                            attempt=attempt,
                            ok=False,
                            error=err,
                            retry_after=retry,
                            gone=err in _GONE_ERRORS,
                        )
                        return
                    channel = str((opened.get("channel") or {}).get("id") or "")
                body = {
                    "channel": channel,
                    "text": str(item.get("title") or "Conclave notification"),
                    "blocks": _personal_blocks(item),
                }
                if to.get("thread_ref"):
                    body["thread_ts"] = str(to["thread_ref"])
                data, retry = await self._api("chat.postMessage", body)

            if data.get("ok"):
                await self.core.report_sent(
                    "slack", did, attempt=attempt, ok=True, ref=str(data.get("ts") or "")
                )
            else:
                err = str(data.get("error") or "slack_error")
                await self.core.report_sent(
                    "slack",
                    did,
                    attempt=attempt,
                    ok=False,
                    error=err,
                    retry_after=retry,
                    gone=err in _GONE_ERRORS,
                )
        except Exception as exc:  # noqa: BLE001
            log.warning("slack delivery %s failed: %s", did, type(exc).__name__)
            try:
                await self.core.report_sent("slack", did, attempt=attempt, ok=False, error=type(exc).__name__)
            except (httpx.HTTPError, CoreError):
                pass
