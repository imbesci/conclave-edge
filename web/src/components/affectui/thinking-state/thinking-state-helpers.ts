import type { ThinkingSource } from "./thinking-state-types";

export function normalizePositiveInt(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}
export function dedupeSources(sources?: ThinkingSource[]): ThinkingSource[] {
  if (!sources || sources.length === 0) return [];
  const seen = new Set<string>();
  const out: ThinkingSource[] = [];
  for (const s of sources) {
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}
