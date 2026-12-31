import { exactNumber } from "@/lib/format/figures";

export function fmtCompact(v: number, prefix = "", suffix = ""): string {
  const abs = Math.abs(v);
  let num: string;
  if (abs >= 1e9) num = `${(v / 1e9).toFixed(2)}B`;
  else if (abs >= 1e6) num = `${(v / 1e6).toFixed(2)}M`;
  else if (abs >= 1e4) num = `${(v / 1e3).toFixed(1)}K`;
  else num = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, "");
  return `${prefix}${num}${suffix}`;
}
export function fmtExact(v: number, prefix = "", suffix = ""): string {
  const sign = v < 0 ? "−" : "";
  return `${sign}${prefix}${exactNumber(Math.abs(v))}${suffix}`;
}
