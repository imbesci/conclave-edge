from __future__ import annotations

from dataclasses import asdict, dataclass

SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}


@dataclass(frozen=True)
class Finding:
    kind: str
    severity: str
    sheet: str
    cell: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {
            **asdict(self),
            "sheet": self.sheet[:200],
            "cell": self.cell[:60],
            "message": self.message[:500],
        }


@dataclass(frozen=True)
class WorkbookReport:
    findings: list[dict[str, str]]
    formulas: int
    sheets: int
    truncated: bool


class FindingList:
    """The findings so far. Only the first of a kind is kept for a cell."""

    def __init__(self) -> None:
        self._found: dict[tuple[str, str, str], Finding] = {}

    def add(self, kind: str, severity: str, sheet: str, cell: str, message: str) -> None:
        self._found.setdefault((kind, sheet, cell), Finding(kind, severity, sheet, cell, message))

    def in_order(self, sheet_names: list[str]) -> list[Finding]:
        """The worst first, and then in the order of the sheets."""
        rank = {name: position for position, name in enumerate(sheet_names)}
        return sorted(
            self._found.values(),
            key=lambda f: (SEVERITY_ORDER.get(f.severity, 9), rank.get(f.sheet, 999), f.cell, f.kind),
        )
