import { isReserved } from "../formula-text";

export function toIdentifier(raw: string, fallback = "item"): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!clean) return fallback;
  const name = (/^[a-z]/.test(clean) ? clean : `v_${clean}`).slice(0, 40).replace(/_+$/, "");
  return isReserved(name) ? `${name}_value` : name;
}

export function toSlug(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (clean.length >= 2 ? clean : "custom-calculator").slice(0, 48);
}

export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 40 - String(n).length - 1)}_${n}`;
    if (!used.has(next)) return next;
  }
}
export const isUnnamed = (label: string): boolean => /^(Input|Table|Step) \d+$/.test(label);
