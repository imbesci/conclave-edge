import {
  BarChart3,
  BookOpen,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Globe,
  Landmark,
  Mail,
  Search,
  Shapes,
  ShieldCheck,
  Sparkles,
  Table2,
  Terminal,
  Users,
  Zap,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

import airtableSvg from "@/assets/sources/airtable.svg";
import boxSvg from "@/assets/sources/box.svg";
import confluenceSvg from "@/assets/sources/confluence.svg";
import databricksSvg from "@/assets/sources/databricks.svg";
import dropboxSvg from "@/assets/sources/dropbox.svg";
import figmaSvg from "@/assets/sources/figma.svg";
import githubSvg from "@/assets/sources/github.svg";
import googleCalendarSvg from "@/assets/sources/google-calendar.svg";
import googleDocsSvg from "@/assets/sources/google-docs.svg";
import googleDriveSvg from "@/assets/sources/google-drive.svg";
import googleGmailSvg from "@/assets/sources/google-gmail.svg";
import googleSheetsSvg from "@/assets/sources/google-sheets.svg";
import googleSvg from "@/assets/sources/google.svg";
import hubspotSvg from "@/assets/sources/hubspot.svg";
import jiraSvg from "@/assets/sources/jira.svg";
import linearSvg from "@/assets/sources/linear.svg";
import linkedinSvg from "@/assets/sources/linkedin.svg";
import microsoftExcelSvg from "@/assets/sources/microsoft-excel.svg";
import microsoftOnedriveSvg from "@/assets/sources/microsoft-onedrive.svg";
import microsoftOutlookSvg from "@/assets/sources/microsoft-outlook.svg";
import microsoftPowerpointSvg from "@/assets/sources/microsoft-powerpoint.svg";
import microsoftSharepointSvg from "@/assets/sources/microsoft-sharepoint.svg";
import microsoftSvg from "@/assets/sources/microsoft.svg";
import microsoftTeamsSvg from "@/assets/sources/microsoft-teams.svg";
import microsoftWordSvg from "@/assets/sources/microsoft-word.svg";
import notionSvg from "@/assets/sources/notion.svg";
import pdfSvg from "@/assets/sources/pdf.svg";
import postgresqlSvg from "@/assets/sources/postgresql.svg";
import pythonSvg from "@/assets/sources/python.svg";
import redditSvg from "@/assets/sources/reddit.svg";
import salesforceSvg from "@/assets/sources/salesforce.svg";
import slackSvg from "@/assets/sources/slack.svg";
import snowflakeSvg from "@/assets/sources/snowflake.svg";
import stripeSvg from "@/assets/sources/stripe.svg";
import wikipediaSvg from "@/assets/sources/wikipedia.svg";
import xSvg from "@/assets/sources/x.svg";
import youtubeSvg from "@/assets/sources/youtube.svg";

export type KnownSourceProvider =
  | "slack"
  | "x"
  | "notion"
  | "wikipedia"
  | "google"
  | "google-drive"
  | "gmail"
  | "google-calendar"
  | "google-docs"
  | "google-sheets"
  | "microsoft"
  | "teams"
  | "onedrive"
  | "sharepoint"
  | "outlook"
  | "excel"
  | "word"
  | "powerpoint"
  | "github"
  | "linear"
  | "jira"
  | "confluence"
  | "figma"
  | "salesforce"
  | "hubspot"
  | "snowflake"
  | "databricks"
  | "postgresql"
  | "airtable"
  | "dropbox"
  | "box"
  | "python"
  | "reddit"
  | "youtube"
  | "linkedin"
  | "stripe"
  | "pdf"
  | "bloomberg"
  | "sec"
  | "store1"
  | "docs"
  | "crm"
  | "room_files"
  | "memory"
  | "grids"
  | "conclave"
  | "artifacts"
  | "sandbox"
  | "diagrams"
  | "actions"
  | "email"
  | "folder"
  | "csv"
  | "web";

/** Any known provider key or arbitrary platform / MCP server identifier. */
export type SourceProviderId = KnownSourceProvider | (string & {});

type BrandAssetEntry = {
  src: string;
  label: string;
  tile: "light" | "dark";
};

const BRAND_ASSETS = new Map<KnownSourceProvider, BrandAssetEntry>([
  ["slack", { src: slackSvg, label: "Slack", tile: "light" }],
  ["x", { src: xSvg, label: "X", tile: "dark" }],
  ["notion", { src: notionSvg, label: "Notion", tile: "light" }],
  ["wikipedia", { src: wikipediaSvg, label: "Wikipedia", tile: "light" }],
  ["google", { src: googleSvg, label: "Google", tile: "light" }],
  ["google-drive", { src: googleDriveSvg, label: "Google Drive", tile: "light" }],
  ["gmail", { src: googleGmailSvg, label: "Gmail", tile: "light" }],
  ["google-calendar", { src: googleCalendarSvg, label: "Google Calendar", tile: "light" }],
  ["google-docs", { src: googleDocsSvg, label: "Google Docs", tile: "light" }],
  ["google-sheets", { src: googleSheetsSvg, label: "Google Sheets", tile: "light" }],
  ["microsoft", { src: microsoftSvg, label: "Microsoft 365", tile: "light" }],
  ["teams", { src: microsoftTeamsSvg, label: "Teams", tile: "light" }],
  ["onedrive", { src: microsoftOnedriveSvg, label: "OneDrive", tile: "light" }],
  ["sharepoint", { src: microsoftSharepointSvg, label: "SharePoint", tile: "light" }],
  ["outlook", { src: microsoftOutlookSvg, label: "Outlook", tile: "light" }],
  ["excel", { src: microsoftExcelSvg, label: "Excel", tile: "light" }],
  ["word", { src: microsoftWordSvg, label: "Word", tile: "light" }],
  ["powerpoint", { src: microsoftPowerpointSvg, label: "PowerPoint", tile: "light" }],
  ["github", { src: githubSvg, label: "GitHub", tile: "dark" }],
  ["linear", { src: linearSvg, label: "Linear", tile: "light" }],
  ["jira", { src: jiraSvg, label: "Jira", tile: "light" }],
  ["confluence", { src: confluenceSvg, label: "Confluence", tile: "light" }],
  ["figma", { src: figmaSvg, label: "Figma", tile: "light" }],
  ["salesforce", { src: salesforceSvg, label: "Salesforce", tile: "light" }],
  ["hubspot", { src: hubspotSvg, label: "HubSpot", tile: "light" }],
  ["snowflake", { src: snowflakeSvg, label: "Snowflake", tile: "light" }],
  ["databricks", { src: databricksSvg, label: "Databricks", tile: "light" }],
  ["postgresql", { src: postgresqlSvg, label: "PostgreSQL", tile: "light" }],
  ["airtable", { src: airtableSvg, label: "Airtable", tile: "light" }],
  ["dropbox", { src: dropboxSvg, label: "Dropbox", tile: "light" }],
  ["box", { src: boxSvg, label: "Box", tile: "light" }],
  ["python", { src: pythonSvg, label: "Python", tile: "light" }],
  ["reddit", { src: redditSvg, label: "Reddit", tile: "light" }],
  ["youtube", { src: youtubeSvg, label: "YouTube", tile: "light" }],
  ["linkedin", { src: linkedinSvg, label: "LinkedIn", tile: "light" }],
  ["stripe", { src: stripeSvg, label: "Stripe", tile: "light" }],
  ["pdf", { src: pdfSvg, label: "PDF", tile: "light" }],
]);

/** Normalized alias keys (lowercase, words separated by single hyphen). */
const PROVIDER_ALIASES = new Map<string, KnownSourceProvider>([
  ["slack", "slack"],
  ["x", "x"],
  ["twitter", "x"],
  ["notion", "notion"],
  ["wikipedia", "wikipedia"],
  ["wiki", "wikipedia"],
  ["google", "google"],
  ["google-search", "google"],
  ["google-drive", "google-drive"],
  ["gdrive", "google-drive"],
  ["drive", "google-drive"],
  ["gmail", "gmail"],
  ["google-mail", "gmail"],
  ["google-calendar", "google-calendar"],
  ["gcal", "google-calendar"],
  ["calendar", "google-calendar"],
  ["google-docs", "google-docs"],
  ["gdocs", "google-docs"],
  ["google-sheets", "google-sheets"],
  ["gsheets", "google-sheets"],
  ["microsoft", "microsoft"],
  ["m365", "microsoft"],
  ["teams", "teams"],
  ["microsoft-teams", "teams"],
  ["onedrive", "onedrive"],
  ["microsoft-onedrive", "onedrive"],
  ["sharepoint", "sharepoint"],
  ["microsoft-sharepoint", "sharepoint"],
  ["outlook", "outlook"],
  ["microsoft-outlook", "outlook"],
  ["outlook-calendar", "outlook"],
  ["excel", "excel"],
  ["microsoft-excel", "excel"],
  ["xlsx", "excel"],
  ["xls", "excel"],
  ["word", "word"],
  ["microsoft-word", "word"],
  ["docx", "word"],
  ["doc", "word"],
  ["powerpoint", "powerpoint"],
  ["microsoft-powerpoint", "powerpoint"],
  ["pptx", "powerpoint"],
  ["ppt", "powerpoint"],
  ["github", "github"],
  ["gh", "github"],
  ["linear", "linear"],
  ["jira", "jira"],
  ["confluence", "confluence"],
  ["figma", "figma"],
  ["salesforce", "salesforce"],
  ["sfdc", "salesforce"],
  ["hubspot", "hubspot"],
  ["snowflake", "snowflake"],
  ["databricks", "databricks"],
  ["postgres", "postgresql"],
  ["postgresql", "postgresql"],
  ["pg", "postgresql"],
  ["sql", "postgresql"],
  ["airtable", "airtable"],
  ["dropbox", "dropbox"],
  ["box", "box"],
  ["python", "python"],
  ["py", "python"],
  ["reddit", "reddit"],
  ["youtube", "youtube"],
  ["linkedin", "linkedin"],
  ["stripe", "stripe"],
  ["pdf", "pdf"],
  ["bloomberg", "bloomberg"],
  ["bloomberg-mcp", "bloomberg"],
  ["sec", "sec"],
  ["edgar", "sec"],
  ["store1", "store1"],
  ["warehouse", "store1"],
  ["docs", "docs"],
  ["research", "docs"],
  ["crm", "crm"],
  ["client-notes", "crm"],
  ["room-files", "room_files"],
  ["room-file", "room_files"],
  ["memory", "memory"],
  ["grids", "grids"],
  ["conclave", "conclave"],
  ["grid", "grids"],
  ["artifacts", "artifacts"],
  ["artifact", "artifacts"],
  ["sandbox", "sandbox"],
  ["diagrams", "diagrams"],
  ["diagram", "diagrams"],
  ["actions", "actions"],
  ["email", "email"],
  ["folder", "folder"],
  ["csv", "csv"],
  ["web", "web"],
]);

/** Providers so broad that a specific URL/domain or filename match should win over them. */
const GENERIC_PROVIDERS = new Set<KnownSourceProvider>(["web", "google"]);

/** Single-token words that are too ambiguous to match inside compound identifiers (e.g. "linear_regression"). */
const AMBIGUOUS_IN_COMPOUND = new Set<string>(["linear", "word", "box", "drive", "wiki", "calendar", "grid", "docs", "doc", "sql", "pg", "py", "gh", "x"]);

/** Valid public Google search / root hostnames (prevents spoofing like google.evil.com or google.com.attacker.io). */
const GOOGLE_HOST_RE =
  /^(?:(?:www|news|scholar|cloud|search|maps|books|patents)\.)?google\.(?:com|co\.(?:uk|jp|in|kr|za|nz|id|il|th)|com\.(?:au|br|mx|ar|tr|sg|hk|tw|my|ph|vn|ua|co|pe|eg|sa|ng|pk|bd)|ca|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|pl|pt|ie|cz|gr|hu|ro|sk|bg|hr|si|lt|lv|ee|is|lu|ae|cl|ru)$/i;

const DOMAIN_RULES: Array<[RegExp, KnownSourceProvider]> = [
  [/(^|\.)slack\.com$/i, "slack"],
  [/(^|\.)(x|twitter)\.com$/i, "x"],
  [/(^|\.)notion\.(so|site)$/i, "notion"],
  [/(^|\.)wikipedia\.org$/i, "wikipedia"],
  [/(^|\.)drive\.google\.com$/i, "google-drive"],
  [/(^|\.)mail\.google\.com$/i, "gmail"],
  [/(^|\.)calendar\.google\.com$/i, "google-calendar"],
  [/(^|\.)docs\.google\.com$/i, "google-docs"],
  [/(^|\.)sheets\.google\.com$/i, "google-sheets"],
  [GOOGLE_HOST_RE, "google"],
  [/(^|\.)teams\.microsoft\.com$/i, "teams"],
  [/(^|\.)sharepoint\.com$/i, "sharepoint"],
  [/(^|\.)onedrive\.(live\.com|com)$/i, "onedrive"],
  [/(^|\.)outlook\.(office|office365|live)\.com$/i, "outlook"],
  [/(^|\.)microsoft\.com$/i, "microsoft"],
  [/(^|\.)github\.com$/i, "github"],
  [/(^|\.)linear\.app$/i, "linear"],
  [/(^|\.)atlassian\.net$/i, "jira"],
  [/(^|\.)figma\.com$/i, "figma"],
  [/(^|\.)(salesforce|force)\.com$/i, "salesforce"],
  [/(^|\.)hubspot\.com$/i, "hubspot"],
  [/(^|\.)snowflake(computing)?\.com$/i, "snowflake"],
  [/(^|\.)databricks\.com$/i, "databricks"],
  [/(^|\.)airtable\.com$/i, "airtable"],
  [/(^|\.)dropbox\.com$/i, "dropbox"],
  [/(^|\.)box\.com$/i, "box"],
  [/(^|\.)reddit\.com$/i, "reddit"],
  [/(^|\.)(youtube\.com|youtu\.be)$/i, "youtube"],
  [/(^|\.)linkedin\.com$/i, "linkedin"],
  [/(^|\.)stripe\.com$/i, "stripe"],
  [/(^|\.)bloomberg\.com$/i, "bloomberg"],
  [/(^|\.)sec\.gov$/i, "sec"],
];

const EXT_MAP = new Map<string, KnownSourceProvider>([
  ["pdf", "pdf"],
  ["xlsx", "excel"],
  ["xls", "excel"],
  ["xlsm", "excel"],
  ["docx", "word"],
  ["doc", "word"],
  ["pptx", "powerpoint"],
  ["ppt", "powerpoint"],
  ["csv", "csv"],
  ["tsv", "csv"],
  ["py", "python"],
  ["sql", "postgresql"],
]);

export type ResolveSourceInput = {
  provider?: SourceProviderId;
  url?: string;
  domain?: string;
  filename?: string;
  mimeType?: string;
};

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

  // Normalize separators to hyphens for exact match first (e.g. "google_docs" -> "google-docs")
  const normalized = trimmed.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const exact = PROVIDER_ALIASES.get(normalized);
  if (exact) return exact;

  // Handle Conclave tool prefixes like "store1.search" or "bloomberg_mcp.quote"
  const headRaw = trimmed.split(/[.:/]/)[0] ?? "";
  const headNorm = headRaw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const headMatch = PROVIDER_ALIASES.get(headNorm);
  if (headMatch) return headMatch;

  // Whole-token matching on contiguous token spans, preferring the longest/most specific alias
  const tokens = headNorm.split("-").filter(Boolean);
  if (tokens.length === 0) return null;

  // 1) Multi-token phrases first (longest span wins, e.g. "acme-microsoft-excel-mcp" -> "microsoft-excel")
  for (let len = Math.min(tokens.length, 3); len >= 2; len--) {
    for (let i = 0; i <= tokens.length - len; i++) {
      const span = tokens.slice(i, i + len).join("-");
      const hit = PROVIDER_ALIASES.get(span);
      if (hit) return hit;
    }
  }

  // 2) Single non-ambiguous whole token (e.g. "onedrive_business" -> "onedrive", "confluence_wiki" -> "confluence")
  let bestHit: { provider: KnownSourceProvider; score: number } | null = null;
  for (const tok of tokens) {
    if (tokens.length > 1 && AMBIGUOUS_IN_COMPOUND.has(tok)) continue;
    const hit = PROVIDER_ALIASES.get(tok);
    if (!hit) continue;
    // Specific brand tokens outrank broad parent vendors (e.g. "microsoft")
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
    // Disambiguate Atlassian Jira vs Confluence strictly from URL pathname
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

  // Fallback to file extension in URL pathname (e.g. https://example.org/reports/q4.pdf)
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

/**
 * Resolves a canonical provider id from an explicit provider/server key, URL/domain,
 * filename extension, or MIME type so any view on the platform gets a rich badge automatically.
 */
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

/** Human-readable provider display name (aligned with Conclave platform naming). */
export function sourceProviderLabel(provider: KnownSourceProvider): string {
  const brand = BRAND_ASSETS.get(provider);
  if (brand) return brand.label;
  switch (provider) {
    case "bloomberg": return "Bloomberg";
    case "sec": return "SEC EDGAR";
    case "store1": return "Warehouse";
    case "docs": return "Research";
    case "crm": return "Client Notes";
    case "room_files": return "Room File";
    case "memory": return "Pinned Memory";
    case "grids": return "Review Grid";
    case "conclave": return "Conclave";
    case "artifacts": return "Artifact";
    case "sandbox": return "Sandbox";
    case "diagrams": return "Diagram";
    case "actions": return "Actions";
    case "email": return "Email";
    case "folder": return "Folder";
    case "csv": return "CSV";
    default: return "Web";
  }
}

/**
 * Restricts custom `imageUrl` values to safe, air-gap/CSP-compliant image sources.
 * Blocks remote URLs and authenticated same-origin API paths (e.g. `/api/...`).
 */
export function safeImageUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml)(?:;[^,]*)?,/i.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  if (/^\/assets\/[^\s?#]+(?:\?[^\s#]*)?$/i.test(trimmed)) return trimmed;
  return undefined;
}

export type SourceBadgeSize = "xs" | "sm" | "md";

const BADGE_BOX: Record<SourceBadgeSize, string> = {
  xs: "h-[16px] w-[16px] rounded-[4px] p-[2.5px]",
  sm: "h-[18px] w-[18px] rounded-[4.5px] p-[3px]",
  md: "h-[22px] w-[22px] rounded-[5.5px] p-[3.5px]",
};

const FALLBACK_ICON_PX: Record<SourceBadgeSize, number> = {
  xs: 10,
  sm: 11.5,
  md: 13.5,
};

function renderNativeGlyph(provider: KnownSourceProvider, size: SourceBadgeSize): {
  node: ReactNode;
  tileClass: string;
} {
  const px = FALLBACK_ICON_PX[size];
  switch (provider) {
    case "bloomberg":
      return {
        node: <BarChart3 size={px} strokeWidth={2.2} />,
        tileClass: "bg-[#111114] text-amber-400 ring-1 ring-inset ring-white/15",
      };
    case "sec":
      return {
        node: <Landmark size={px} strokeWidth={2.1} />,
        tileClass: "bg-[#172554] text-sky-200 ring-1 ring-inset ring-sky-400/25",
      };
    case "store1":
      return {
        node: <Database size={px} strokeWidth={2.1} />,
        tileClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400 ring-1 ring-inset ring-blue-500/25",
      };
    case "docs":
      return {
        node: <BookOpen size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "crm":
      return {
        node: <Users size={px} strokeWidth={2.1} />,
        tileClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
      };
    case "room_files":
      return {
        node: <FileText size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "memory":
      return {
        node: <Sparkles size={px} strokeWidth={2.1} />,
        tileClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 ring-1 ring-inset ring-violet-500/25",
      };
    case "conclave":
      return {
        node: <Search size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "grids":
      return {
        node: <Table2 size={px} strokeWidth={2.1} />,
        tileClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 ring-1 ring-inset ring-indigo-500/25",
      };
    case "artifacts":
      return {
        node: <FileCode2 size={px} strokeWidth={2.1} />,
        tileClass: "bg-blue-500/15 text-blue-700 dark:text-blue-300 ring-1 ring-inset ring-blue-500/25",
      };
    case "sandbox":
      return {
        node: <Terminal size={px} strokeWidth={2.1} />,
        tileClass: "bg-teal-500/15 text-teal-700 dark:text-teal-300 ring-1 ring-inset ring-teal-500/25",
      };
    case "diagrams":
      return {
        node: <Shapes size={px} strokeWidth={2.1} />,
        tileClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 ring-1 ring-inset ring-cyan-500/25",
      };
    case "actions":
      return {
        node: <Zap size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "email":
      return {
        node: <Mail size={px} strokeWidth={2.1} />,
        tileClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/25",
      };
    case "folder":
      return {
        node: <Folder size={px} strokeWidth={2.1} />,
        tileClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25",
      };
    case "csv":
      return {
        node: <FileSpreadsheet size={px} strokeWidth={2.1} />,
        tileClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25",
      };
    default:
      return {
        node: <Globe size={px} strokeWidth={2} />,
        tileClass: "bg-muted text-muted-foreground ring-1 ring-inset ring-border",
      };
  }
}

export type SourceBadgeProps = ResolveSourceInput & {
  /** Custom CSP-safe image URL (`data:image/...`, `blob:`, or `/assets/...`). Falls back cleanly if rejected or unavailable. */
  imageUrl?: string;
  /** Custom React icon node; overrides automatic lookup. */
  icon?: ReactNode;
  size?: SourceBadgeSize;
  className?: string;
};

/**
 * Rich, self-hosted square icon badge for any web, enterprise connector, file type, or Conclave source.
 * 100% air-gapped & compatible with Conclave's strict `img-src 'self' data: blob:` CSP.
 */
export function SourceBadge({
  provider,
  url,
  domain,
  filename,
  mimeType,
  imageUrl,
  icon,
  size = "sm",
  className,
}: SourceBadgeProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolved = resolveSourceProvider({ provider, url, domain, filename, mimeType });
  const asset = BRAND_ASSETS.get(resolved);
  const validImageUrl = safeImageUrl(imageUrl);

  if (icon) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-muted text-foreground ring-1 ring-inset ring-border select-none",
          BADGE_BOX[size],
          className,
        )}
      >
        {icon}
      </span>
    );
  }

  if (validImageUrl && failedUrl !== validImageUrl) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-inset ring-black/10 dark:ring-white/12 select-none",
          BADGE_BOX[size],
          "p-0",
          className,
        )}
      >
        <img
          src={validImageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(validImageUrl)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  if (asset) {
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden select-none",
          BADGE_BOX[size],
          asset.tile === "dark"
            ? "bg-[#111114] ring-1 ring-inset ring-black/20 dark:ring-white/15"
            : "bg-white ring-1 ring-inset ring-black/8 dark:ring-white/10",
          className,
        )}
      >
        <img
          src={asset.src}
          alt=""
          draggable={false}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  const native = renderNativeGlyph(resolved, size);
  return (
    <span
      aria-hidden="true"
      data-source-provider={resolved}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden select-none",
        BADGE_BOX[size],
        native.tileClass,
        className,
      )}
    >
      {native.node}
    </span>
  );
}

/** Single-colour marks: drawn in the surrounding text colour, so they read on any surface, light or dark. */
const MONOCHROME_MARKS = new Set<KnownSourceProvider>(["github", "x", "notion", "wikipedia", "linear"]);

function nativeGlyphIcon(provider: KnownSourceProvider, px: number): ReactNode {
  const props = { size: px, strokeWidth: 1.9, "aria-hidden": true as const };
  switch (provider) {
    case "bloomberg": return <BarChart3 {...props} />;
    case "sec": return <Landmark {...props} />;
    case "store1": return <Database {...props} />;
    case "docs": return <BookOpen {...props} />;
    case "crm": return <Users {...props} />;
    case "room_files": return <FileText {...props} />;
    case "memory": return <Sparkles {...props} />;
    case "grids": return <Table2 {...props} />;
    case "conclave": return <Search {...props} />;
    case "artifacts": return <FileCode2 {...props} />;
    case "sandbox": return <Terminal {...props} />;
    case "diagrams": return <Shapes {...props} />;
    case "actions": return <ShieldCheck {...props} />;
    case "email": return <Mail {...props} />;
    case "folder": return <Folder {...props} />;
    case "csv": return <FileSpreadsheet {...props} />;
    default: return <Globe {...props} />;
  }
}

export type SourceGlyphProps = ResolveSourceInput & {
  /** Edge of the glyph in px. Defaults to 14. */
  size?: number;
  /** Upcoming or inactive: greyed out. */
  muted?: boolean;
  className?: string;
};

/**
 * Borderless inline mark for a source, for places that already are a surface of their own (a pill, a menu row):
 * the brand mark by itself, or a stroke icon in the surrounding text colour. No tile, no ring.
 */
export function SourceGlyph({ provider, url, domain, filename, mimeType, size = 14, muted = false, className }: SourceGlyphProps) {
  const resolved = resolveSourceProvider({ provider, url, domain, filename, mimeType });
  const asset = BRAND_ASSETS.get(resolved);
  const box = { width: size, height: size };

  if (asset && MONOCHROME_MARKS.has(resolved)) {
    const mask = `url("${asset.src}") center / contain no-repeat`;
    return (
      <span
        aria-hidden="true"
        data-source-provider={resolved}
        data-source-glyph="mark"
        className={cn("inline-block shrink-0 select-none", className)}
        style={{ ...box, backgroundColor: "currentColor", WebkitMask: mask, mask, opacity: muted ? 0.6 : 1 }}
      />
    );
  }
  if (asset) {
    return (
      <img
        src={asset.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        data-source-provider={resolved}
        data-source-glyph="brand"
        className={cn("inline-block shrink-0 select-none object-contain", className)}
        style={{ ...box, ...(muted ? { filter: "grayscale(1)", opacity: 0.5 } : null) }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-source-provider={resolved}
      data-source-glyph="icon"
      className={cn("inline-flex shrink-0 items-center justify-center select-none", className)}
      style={{ ...box, opacity: muted ? 0.6 : 1 }}
    >
      {nativeGlyphIcon(resolved, size)}
    </span>
  );
}

export type SourceChipItem = ResolveSourceInput & {
  id: string;
  /** Primary title or target, e.g. "#team-offsite", "@lisbonguide", "Q4_Report.pdf". */
  title: string;
  /** Optional provider prefix shown before an en-dash, e.g. "Slack" -> "Slack – #team-offsite". */
  providerName?: string;
  /** Optional custom image URL (CSP-safe: `data:image/...`, `blob:`, or `/assets/...`). */
  imageUrl?: string;
  /** Optional custom icon node. */
  icon?: ReactNode;
  /** Optional secondary metadata shown in tooltip (e.g. page, snippet, URL). */
  meta?: string;
};

export type SourceChipProps = {
  source: SourceChipItem;
  onClick?: (source: SourceChipItem) => void;
  size?: "sm" | "md";
  className?: string;
};

function safeHref(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined;
}

/**
 * Minimal, rich source pill (`[BrandBadge] Provider – Title`) reusable across
 * ThinkingState, citations, search previews, and drawers.
 */
export function SourceChip({ source, onClick, size = "sm", className }: SourceChipProps) {
  const resolved = resolveSourceProvider(source);
  const fullLabel = source.providerName ? `${source.providerName} – ${source.title}` : source.title;
  const tooltip = source.meta ? `${fullLabel} · ${source.meta}` : fullLabel;
  const href = !onClick ? safeHref(source.url) : undefined;
  const interactive = Boolean(onClick || href);

  const chipClasses = cn(
    "inline-flex max-w-full min-w-0 items-center rounded-[8px] border border-border bg-card/90 text-foreground/90 transition-[background-color,border-color,color,box-shadow] duration-150",
    "dark:border-white/[0.085] dark:bg-white/[0.032] dark:text-foreground/90",
    size === "sm"
      ? "h-[30px] gap-[7px] pl-[6px] pr-[10px] text-[12.5px] leading-none"
      : "h-[34px] gap-2 pl-[7px] pr-3 text-[13px] leading-none",
    interactive &&
      "cursor-pointer hover:border-foreground/20 hover:bg-accent/70 hover:text-foreground dark:hover:border-white/[0.16] dark:hover:bg-white/[0.065] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
    className,
  );

  const inner = (
    <>
      <SourceBadge
        provider={source.provider}
        url={source.url}
        domain={source.domain}
        filename={source.filename}
        mimeType={source.mimeType}
        imageUrl={source.imageUrl}
        icon={source.icon}
        size={size === "sm" ? "sm" : "md"}
      />
      <span className="min-w-0 max-w-[240px] truncate font-[450] tracking-[-0.006em]">
        {source.providerName ? (
          <>
            <span>{source.providerName}</span>
            <span aria-hidden="true" className="mx-[4px] opacity-45">–</span>
            <span>{source.title}</span>
          </>
        ) : (
          <>
            <span className="sr-only">{sourceProviderLabel(resolved)} — </span>
            {source.title}
          </>
        )}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button type="button" className={chipClasses} title={tooltip} onClick={() => onClick(source)}>
        {inner}
      </button>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(chipClasses, "no-underline")}
        title={tooltip}
      >
        {inner}
      </a>
    );
  }

  return (
    <span className={chipClasses} title={tooltip}>
      {inner}
    </span>
  );
}

export type SourceStackProps = {
  sources: SourceChipItem[];
  max?: number;
  size?: SourceBadgeSize;
  className?: string;
};

/** Compact strip of unique-provider source badges for collapsed headers and summaries. */
export function SourceStack({ sources, max = 4, size = "xs", className }: SourceStackProps) {
  if (!sources.length) return null;
  const limit = Number.isFinite(max) && max >= 1 ? Math.floor(max) : 4;
  // Deduplicate by resolved provider so the compact stack highlights visual diversity first
  const unique: Array<{ source: SourceChipItem; provider: KnownSourceProvider }> = [];
  const seen = new Set<KnownSourceProvider>();
  for (const s of sources) {
    const provider = resolveSourceProvider(s);
    if (!seen.has(provider)) {
      seen.add(provider);
      unique.push({ source: s, provider });
    }
    if (unique.length >= limit) break;
  }

  const extra = Math.max(0, sources.length - unique.length);
  const providerNames = unique.map(({ provider }) => sourceProviderLabel(provider)).join(", ");
  const srSummary =
    extra > 0
      ? `Sources: ${providerNames} and ${extra} more`
      : `Sources: ${providerNames}`;

  return (
    <span className={cn("inline-flex items-center", className)}>
      <span className="sr-only">{srSummary}</span>
      <span aria-hidden="true" className="inline-flex items-center gap-[3.5px]">
        {unique.map(({ source, provider }) => (
          <SourceBadge
            key={provider}
            provider={source.provider}
            url={source.url}
            domain={source.domain}
            filename={source.filename}
            mimeType={source.mimeType}
            imageUrl={source.imageUrl}
            icon={source.icon}
            size={size}
          />
        ))}
      </span>
      {extra > 0 && (
        <span aria-hidden="true" className="ml-1.5 text-[11.5px] font-medium tabular-nums text-muted-foreground">
          +{extra}
        </span>
      )}
    </span>
  );
}
