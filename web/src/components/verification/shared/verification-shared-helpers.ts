import type { ClaimVerdict, VerifiedClaim } from "@/lib/verification/verification-types";

export function verdictVariant(verdict: ClaimVerdict): "success" | "warning" | "destructive" | "secondary" {
  if (verdict === "supported" || verdict === "calculated") return "success";
  if (verdict === "partial") return "warning";
  if (verdict === "unsupported") return "destructive";
  return "secondary";
}

export function scoreLabel(passed: number, total: number): string {
  const flagged = total - passed;
  if (flagged <= 0) return `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`;
  return `${passed} of ${total} verified, ${flagged} need${flagged === 1 ? "s" : ""} a look`;
}

export function cleanClaimText(raw: string): string {
  const cleaned = raw
    .replace(
      /\s*[([](?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+)(?:\s*,\s*(?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+))*[)\]]/gi,
      "",
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || raw.trim();
}

export function methodBadge(claim: VerifiedClaim): string | null {
  if (claim.verdict === "calculated" || claim.calculations.length > 0) return "Formula verified";
  if (claim.method === "rule" && claim.passes) return "Direct match";
  if (claim.method === "agent" && claim.passes) return "Verified against source";
  if (claim.verdict === "unchecked") return "Not machine-checked";
  return null;
}
