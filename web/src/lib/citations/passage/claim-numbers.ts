import { withoutDays, SCALE_MULT } from "@/lib/citations/passage/numbers";

type ClaimNumber = { value: number; mult: number; pct: boolean; step: number };

export function claimNumbers(claim: string): ClaimNumber[] {
  const out: ClaimNumber[] = [];
  const re =
    /(?<![\w.])[-−+]?([$€£]\s*)?(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|bps?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)?/gi;
  for (const m of withoutDays(claim).matchAll(re)) {
    const digits = m[2]!.replace(/,/g, "");
    const unit = (m[3] ?? "").toLowerCase();
    if (!m[1] && !unit && (/^(?:19|20)\d{2}$/.test(digits) || digits.length < 2)) continue;
    const decimals = digits.split(".")[1]?.length ?? 0;
    out.push({
      value: Number(digits),
      mult: SCALE_MULT[unit] ?? 1,
      pct: unit === "%",
      step: 10 ** -decimals,
    });
  }
  return out;
}

export function sameNumber(claim: ClaimNumber, raw: string): boolean {
  const m = /^\(?[-−+]?\s*[$€£]?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|x|[a-z]{0,2})\)?$/i.exec(raw.trim());
  if (!m) return false;
  const cell = Number(m[1]!.replace(/,/g, "")) * (SCALE_MULT[m[2]!.toLowerCase()] ?? 1);
  const near = (want: number, step: number) => Math.abs(cell - want) <= step / 2 + 1e-9 * Math.abs(want);
  return (
    near(claim.value, claim.step) ||
    (claim.mult > 1 && near(claim.value * claim.mult, claim.step * claim.mult)) ||
    (claim.mult >= 1e6 && near((claim.value * claim.mult) / 1e6, (claim.step * claim.mult) / 1e6)) ||
    (claim.pct && m[2] !== "%" && near(claim.value / 100, claim.step / 100))
  );
}

export function claimHasNumber(claim: string, value: unknown): boolean {
  if (typeof value !== "number" && typeof value !== "string") return false;
  const raw = String(value).trim();
  return claimNumbers(claim).some((n) => sameNumber(n, raw));
}
