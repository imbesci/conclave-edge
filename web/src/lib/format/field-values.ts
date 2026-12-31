import { exactNumber } from "@/lib/format/figures";

export function fieldLabel(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return /^(?:pnl|oas|dv01|ltv|cds|ebitda|isin|cusip|fx)$/i.test(words)
    ? words.toUpperCase().replace("PNL", "P&L")
    : words.charAt(0).toUpperCase() + words.slice(1);
}

export function rawFieldValue(value: unknown): string {
  if (typeof value === "number") return exactNumber(value);
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "—");
}
