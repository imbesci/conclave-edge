import {
  PROVIDER_ALIASES,
  AMBIGUOUS_IN_COMPOUND,
  EXT_MAP,
  DOMAIN_RULES,
  GENERIC_PROVIDERS,
} from "./source-badge-constants";
import type { KnownSourceProvider, ResolveSourceInput } from "./source-badge-types";

function parseExternalUrl(raw?: string): { host: string; pathname: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return { host: parsed.hostname.toLowerCase(), pathname: parsed.pathname };
  } catch {
    return null;
  }
}
function parseDomainHost(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.startsWith("/") || trimmed.includes("/") || trimmed.includes(" ")) return null;
  const stripped = trimmed.replace(/^https?:\/\//, "");
  try {
    const parsed = new URL(`https://${stripped}`);
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}
function resolveFromProviderString(rawProvider: string): KnownSourceProvider | null {
  const trimmed = rawProvider.trim().toLowerCase();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const exact = PROVIDER_ALIASES.get(normalized);
  if (exact) return exact;

  const headRaw = trimmed.split(/[.:/]/)[0] ?? "";
  const headNorm = headRaw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const headMatch = PROVIDER_ALIASES.get(headNorm);
  if (headMatch) return headMatch;

  const tokens = headNorm.split("-").filter(Boolean);
  if (tokens.length === 0) return null;

  for (let len = Math.min(tokens.length, 3); len >= 2; len--) {
    for (let i = 0; i <= tokens.length - len; i++) {
      const span = tokens.slice(i, i + len).join("-");
      const hit = PROVIDER_ALIASES.get(span);
      if (hit) return hit;
    }
  }

  let bestHit: { provider: KnownSourceProvider; score: number } | null = null;
  for (const tok of tokens) {
    if (tokens.length > 1 && AMBIGUOUS_IN_COMPOUND.has(tok)) continue;
    const hit = PROVIDER_ALIASES.get(tok);
    if (!hit) continue;
    const score = (hit === "microsoft" || hit === "google" ? 1 : 10) * 100 + tok.length;
    if (!bestHit || score > bestHit.score) {
      bestHit = { provider: hit, score };
    }
  }
  return bestHit?.provider ?? null;
}
function resolveFromExtension(nameOrPath: string): KnownSourceProvider | null {
  const leaf = nameOrPath.split("/").pop()?.trim() ?? "";
  const dot = leaf.lastIndexOf(".");
  if (dot <= 0 || dot === leaf.length - 1) return null;
  const ext = leaf.slice(dot + 1).toLowerCase();
  return EXT_MAP.get(ext) ?? null;
}
function resolveFromUrlOrDomain(url?: string, domain?: string): KnownSourceProvider | null {
  const parsedUrl = parseExternalUrl(url);
  const host = parseDomainHost(domain) ?? parsedUrl?.host ?? null;
  const pathname = parsedUrl?.pathname ?? "";

  if (host) {
    if ((host === "atlassian.net" || host.endsWith(".atlassian.net")) && /^\/wiki(?:\/|$)/i.test(pathname)) {
      return "confluence";
    }
    if (host === "docs.google.com" && /^\/spreadsheets(?:\/|$)/i.test(pathname)) {
      return "google-sheets";
    }
    for (const [pattern, provider] of DOMAIN_RULES) {
      if (pattern.test(host)) return provider;
    }
  }

  if (pathname) {
    const extHit = resolveFromExtension(pathname);
    if (extHit) return extHit;
  }

  return null;
}
function resolveFromMime(mimeType?: string): KnownSourceProvider | null {
  const mime = mimeType?.toLowerCase().trim() ?? "";
  if (!mime) return null;
  if (mime === "application/vnd.google-apps.spreadsheet") return "google-sheets";
  if (mime === "application/vnd.google-apps.document") return "google-docs";
  if (mime.includes("pdf")) return "pdf";
  if (mime.includes("spreadsheet") || mime.includes("excel")) return "excel";
  if (mime.includes("wordprocessing") || mime.includes("msword")) return "word";
  if (mime.includes("presentation") || mime.includes("powerpoint")) return "powerpoint";
  if (mime.includes("csv")) return "csv";
  return null;
}

export function resolveSourceProvider(input: ResolveSourceInput): KnownSourceProvider {
  const fromProvider = input.provider ? resolveFromProviderString(input.provider) : null;
  if (fromProvider && !GENERIC_PROVIDERS.has(fromProvider)) {
    return fromProvider;
  }

  const fromUrl = resolveFromUrlOrDomain(input.url, input.domain);
  if (fromUrl) return fromUrl;

  if (input.filename) {
    const fromFile = resolveFromExtension(input.filename);
    if (fromFile) return fromFile;
  }

  const fromMime = resolveFromMime(input.mimeType);
  if (fromMime) return fromMime;

  return fromProvider ?? "web";
}
