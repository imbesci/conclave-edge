from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Finding:
    kind: str
    severity: str
    sheet: str
    cell: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {
            "kind": self.kind,
            "severity": self.severity,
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
