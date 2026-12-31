from __future__ import annotations

from typing import Any


def _adaptive_card_attachment(card: dict[str, Any]) -> dict[str, Any]:
    return {"contentType": "application/vnd.microsoft.card.adaptive", "content": card}


def _reply_card(reply: dict[str, Any]) -> dict[str, Any]:
    links = [x for x in (reply.get("links") or []) if isinstance(x, dict) and x.get("url")]
    actions = [
        {
            "type": "Action.OpenUrl",
            "title": str(lnk.get("text") or "Open in Conclave")[:80],
            "url": str(lnk["url"]),
        }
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
