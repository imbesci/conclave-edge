"""Microsoft Teams side of the chat adapter: Bot Framework JWT validation, Adaptive Cards, and proactive outbox.

Off completely unless ``CONCLAVE_TEAMS_APP_ID`` and ``CONCLAVE_TEAMS_APP_PASSWORD`` are both set.
Never logs message content.
"""

from __future__ import annotations

import html
import logging
import re
from typing import Any

log = logging.getLogger("conclave.chat.teams")


_AT_TAG_RE = re.compile(r"<at\b[^>]*>(.*?)</at>", re.IGNORECASE | re.DOTALL)


def plain_text(activity: dict[str, Any], bot_name: str) -> str:
    """A Teams message as people see it, without the mention that called the bot. Other people's names stay."""
    bot = activity.get("recipient") or {}
    own = {str(bot.get("name") or "").strip().lower(), bot_name.strip().lower()} - {""}
    for e in activity.get("entities") or []:
        if isinstance(e, dict) and e.get("type") == "mention" and bot.get("id"):
            who = e.get("mentioned") or {}
            if who.get("id") == bot["id"]:
                own |= {
                    str(who.get("name") or "").strip().lower(),
                    *(t.strip().lower() for t in _AT_TAG_RE.findall(str(e.get("text") or ""))),
                }

    def show(m: re.Match[str]) -> str:
        name = html.unescape(m[1]).strip()
        return "" if name.lower() in own or m[1].strip().lower() in own else f"@{name}"

    text = _AT_TAG_RE.sub(show, str(activity.get("text") or ""))
    return html.unescape(text).replace("\xa0", " ").strip()
