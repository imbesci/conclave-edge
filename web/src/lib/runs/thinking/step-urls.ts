import { resolveSourceProvider } from "@/components/affectui/source-badge/source-badge-helpers";
import type { KnownSourceProvider } from "@/components/affectui/source-badge/source-badge-types";

export const WEB_FETCH_PREFIXES = new Set([
  "web",
  "search",
  "browser",
  "fetch",
  "google",
  "bing",
  "exa",
  "tavily",
  "perplexity",
]);
export const HTTP_URL_RE = /^https?:\/\/[^\s"'<>)\]]+$/i;
export function humanTitleFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const segs = parsed.pathname
      .split("/")
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    if (host.endsWith("wikipedia.org") && segs[0] === "wiki" && segs[1]) {
      return segs[1].replace(/_/g, " ");
    }
    if ((host === "x.com" || host === "twitter.com") && segs[0]) {
      return segs[0].startsWith("@") ? segs[0] : `@${segs[0]}`;
    }
    if (host === "github.com" && segs.length >= 2) {
      return `${segs[0]}/${segs[1]}`;
    }
    const last = segs[segs.length - 1];
    if (last) return last.replace(/[_-]+/g, " ");
    return host;
  } catch {
    return undefined;
  }
}
export function trustedStepUrl(
  prefix: string,
  rawUrl: string | undefined,
  resolvedPrefix: KnownSourceProvider,
): string | undefined {
  if (!rawUrl || !HTTP_URL_RE.test(rawUrl)) return undefined;
  if (WEB_FETCH_PREFIXES.has(prefix)) return rawUrl;
  const urlProvider = resolveSourceProvider({ url: rawUrl });
  if (urlProvider !== "web" && urlProvider === resolvedPrefix) return rawUrl;
  return undefined;
}
