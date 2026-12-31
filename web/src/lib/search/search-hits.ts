import { enc } from "../http/request";
import { parseRoute } from "../navigation/parse-route";
import { type AppRoute } from "../navigation/route-types";
import type { SearchHit } from "@/lib/search/search-types";

export type HighlightPart = { text: string; hit: boolean };

export function splitHighlight(text: string, ranges?: [number, number][] | null): HighlightPart[] {
  if (!text) return [];
  if (!ranges?.length) return [{ text, hit: false }];
  const chars = Array.from(text);
  const sorted = [...ranges]
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  if (!sorted.length) return [{ text, hit: false }];
  const out: HighlightPart[] = [];
  let cursor = 0;
  for (const [rawStart, rawEnd] of sorted) {
    const start = Math.max(cursor, Math.min(rawStart, chars.length));
    const end = Math.max(start, Math.min(rawEnd, chars.length));
    if (start > cursor) out.push({ text: chars.slice(cursor, start).join(""), hit: false });
    if (end > start) out.push({ text: chars.slice(start, end).join(""), hit: true });
    cursor = end;
  }
  if (cursor < chars.length) out.push({ text: chars.slice(cursor).join(""), hit: false });
  return out;
}

export function hitHref(hit: SearchHit): string {
  const base = hit.link || "/";
  return hit.kind === "file" && hit.mark
    ? `${base}${base.includes("?") ? "&" : "?"}q=${enc(hit.mark)}`
    : base;
}

export function hrefToRoute(href: string): AppRoute {
  const url = new URL(href, "https://conclave.local");
  return parseRoute(url.pathname, url.search, url.hash);
}

export function searchDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
