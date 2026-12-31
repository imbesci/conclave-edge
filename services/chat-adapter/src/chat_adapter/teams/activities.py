from __future__ import annotations

import json
import time
from typing import Any

from fastapi import HTTPException

from chat_adapter.teams.cards import _reply_card
from chat_adapter.teams.text import plain_text


class ActivityHandling:
    async def _handle_known_activity(
        self, activity, service_url, atype, raw_conv_id, scope, workspace_id, conversation_id, thread_ref
    ) -> dict[str, Any]:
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
                        "event_id": event_id
                        or f"inv:{conversation_id}:{user_id}:{action_data.get('approval_id')}",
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

    async def handle_activity_http(self, raw_body: bytes, authorization: str | None) -> dict[str, Any]:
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
            thread_ref = (
                raw_conv_id
                if ";messageid=" in raw_conv_id
                else str(activity.get("replyToId") or activity.get("id") or "")
            )
        else:
            conversation_id = raw_conv_id
            thread_ref = ""
        return await self._handle_known_activity(
            activity, service_url, atype, raw_conv_id, scope, workspace_id, conversation_id, thread_ref
        )
