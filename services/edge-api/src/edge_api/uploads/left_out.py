from __future__ import annotations

from typing import Any

from edge_api.uploads.sections import _SectionSink

MAX_NOTICE_CHARS = 600


class LeftOut:
    """What a reader had to leave out of a file, in words for the person who uploaded it."""

    def __init__(self) -> None:
        self.anything = False
        self._notices: list[str] = []

    def add(self, notice: str = "") -> None:
        self.anything = True
        if notice:
            self._notices.append(notice)

    @property
    def notice(self) -> str:
        return " ".join(dict.fromkeys(self._notices))[:MAX_NOTICE_CHARS]


def file_details(
    counts: dict[str, Any], sink: _SectionSink, left_out: LeftOut, labels: list[dict[str, Any]]
) -> dict[str, Any]:
    """The details kept with an Office file: its counts, what was left out, and its sensitivity labels."""
    details = {**counts, "truncated": left_out.anything}
    if sink.total == 0:
        details["no_text"] = True
    if left_out.notice:
        details["notice"] = left_out.notice
    if labels:
        details["sensitivity_labels"] = labels
    return details
