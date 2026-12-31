import { enc, qs, req, type Message, type Space } from "./api";
import { parseRoute, type AppRoute } from "./router";

export type SearchKind =
  | "room"
  | "person"
  | "file"
  | "grid"
  | "monitor"
  | "scenario"
  | "diagram"
  | "answer"
  | "message"
  | "note"
  | "skill"
  | (string & {});
export type SearchSpace = {
  space_id: string;
  name: string;
  kind: "personal" | "private" | "division" | string;
  archived: boolean;
};
export type SearchAuthor = { id: string; name: string | null; agent: boolean };
export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  title_ranges: [number, number][];
  snippet: string;
  ranges: [number, number][];
  link: string;
  mark: string;
  space: SearchSpace | null;
  author: SearchAuthor | null;
  created_at: string | null;
  reply?: boolean;
  to_agent?: boolean;
  series_id?: string;
  version?: number;
  file_kind?: string;
  page?: number | null;
  heading?: string;
  pages?: number[];
  older_version?: boolean;
  slug?: string;
  scope?: string;
};
export type SearchGroup = {
  kind: SearchKind;
  label: string;
  items: SearchHit[];
  next: string | null;
  more_by_date?: boolean;
};
export type SearchFilterApplied = { op: string; value: string; label: string };
export type SearchResponse = {
  groups: SearchGroup[];
  filters: SearchFilterApplied[];
  problems: string[];
  incomplete: boolean;
};
export type SearchRequest = {
  q?: string;
  kinds?: string[];
  space_id?: string | null;
  person_id?: string | null;
  after?: string | null;
  before?: string | null;
  sort?: "best" | "newest";
  limit?: number;
  cursor?: string | null;
  tz?: string | null;
};
export type SearchPersonSuggestion = { principal_id: string; display_name: string };
export type MessagePage = {
  messages: Message[];
  older: string | null;
  newer: string | null;
  focus_id: string | null;
  thread_root_id: string | null;
};

export const SEARCH_KIND_OPTIONS: { kind: string; label: string; token: string }[] = [
  { kind: "file", label: "Files", token: "file" },
  { kind: "grid", label: "Data rooms", token: "grid" },
  { kind: "monitor", label: "Monitors", token: "monitor" },
  { kind: "scenario", label: "Calculators", token: "scenario" },
  { kind: "diagram", label: "Diagrams", token: "diagram" },
  { kind: "answer", label: "Agent answers", token: "answer" },
  { kind: "message", label: "Messages", token: "message" },
  { kind: "note", label: "Pinned notes", token: "note" },
  { kind: "skill", label: "Skills", token: "skill" },
  { kind: "room", label: "Spaces", token: "room" },
  { kind: "person", label: "People", token: "person" },
];

export function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export const searchApi = {
  search(body: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
    const payload: Record<string, unknown> = {
      q: body.q ?? "",
      sort: body.sort ?? "best",
      limit: body.limit ?? 6,
      tz: body.tz ?? localTimeZone(),
      ...(body.kinds?.length ? { kinds: body.kinds } : {}),
      ...(body.space_id ? { space_id: body.space_id } : {}),
      ...(body.person_id ? { person_id: body.person_id } : {}),
      ...(body.after ? { after: body.after } : {}),
      ...(body.before ? { before: body.before } : {}),
      ...(body.cursor ? { cursor: body.cursor } : {}),
    };
    return req<SearchResponse>("POST", "/api/search", payload, signal);
  },
  suggestPeople: (q = "", limit = 8, signal?: AbortSignal) =>
    req<SearchPersonSuggestion[]>("POST", "/api/search/people", { q: q.slice(0, 80), limit }, signal),
  messagesPage: (
    spaceId: string,
    params: {
      before?: string | null;
      after?: string | null;
      around?: string | null;
      threadRootId?: string | null;
      limit?: number;
    } = {},
    signal?: AbortSignal,
  ) =>
    req<MessagePage>(
      "GET",
      `/api/spaces/${enc(spaceId)}/messages/page${qs({
        before: params.before,
        after: params.after,
        around: params.around,
        thread_root_id: params.threadRootId,
        limit: params.limit || undefined,
      })}`,
      undefined,
      signal,
    ),
};

const RECENT_PREFIX = "conclave.recentSpaces.";

export function loadRecentSpaceIds(principalId: string): string[] {
  if (!principalId) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(`${RECENT_PREFIX}${principalId}`) || "null");
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

export function recordRecentSpace(principalId: string, spaceId: string): string[] {
  if (!principalId || !spaceId) return [];
  const next = [spaceId, ...loadRecentSpaceIds(principalId).filter((id) => id !== spaceId)].slice(0, 8);
  try {
    localStorage.setItem(`${RECENT_PREFIX}${principalId}`, JSON.stringify(next));
  } catch {}
  return next;
}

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

export type FilterOp = "in" | "from" | "type" | "before" | "after" | "on";
export type ActiveFilterToken = { op: FilterOp; prefix: string; start: number; end: number };
export type FilterSuggestion = {
  key: string;
  op: FilterOp;
  label: string;
  detail?: string;
  insertValue: string;
};

const FILTER_RE = /(?:^|\s)(in|from|type|before|after|on):(?:"([^"]*)|([^\s"]*))$/i;

export function detectFilterToken(input: string): ActiveFilterToken | null {
  const m = FILTER_RE.exec(input);
  if (!m) return null;
  const leadSpace = m[0]!.startsWith(" ") || m[0]!.startsWith("\t") ? 1 : 0;
  return {
    op: m[1]!.toLowerCase() as FilterOp,
    prefix: (m[2] ?? m[3] ?? "").trim(),
    start: m.index + leadSpace,
    end: input.length,
  };
}

export function applyFilterSuggestion(input: string, token: ActiveFilterToken, insertValue: string): string {
  const formatted = /\s/.test(insertValue)
    ? `${token.op}:"${insertValue.replace(/"/g, "")}" `
    : `${token.op}:${insertValue} `;
  return `${input.slice(0, token.start)}${formatted}`;
}

export function buildLocalFilterSuggestions(
  token: ActiveFilterToken,
  spaces: Space[],
  people: SearchPersonSuggestion[],
): FilterSuggestion[] {
  const q = token.prefix.toLowerCase();
  if (token.op === "in") {
    return spaces
      .filter((s) => s.member && (!q || s.name.toLowerCase().includes(q)))
      .slice(0, 7)
      .map((s) => ({
        key: `in:${s.space_id}`,
        op: "in",
        label: s.name,
        insertValue: s.name,
        detail: s.archived_at
          ? "Archived"
          : s.kind === "personal"
            ? "Personal"
            : s.kind === "division"
              ? "Division"
              : "Shared space",
      }));
  }
  if (token.op === "type") {
    return [...SEARCH_KIND_OPTIONS, { kind: "artifact", label: "Agent artifacts", token: "artifact" }]
      .filter((t) => !q || t.token.startsWith(q) || t.label.toLowerCase().includes(q))
      .map((t) => ({
        key: `type:${t.token}`,
        op: "type",
        label: t.label,
        detail: `type:${t.token}`,
        insertValue: t.token,
      }));
  }
  if (token.op === "from") {
    const builtins: FilterSuggestion[] = (
      [
        { key: "from:agent", op: "from", label: "Agents", detail: "from:agent", insertValue: "agent" },
        { key: "from:me", op: "from", label: "You", detail: "from:me", insertValue: "me" },
      ] satisfies FilterSuggestion[]
    ).filter((b) => !q || b.label.toLowerCase().includes(q) || b.insertValue.startsWith(q));
    return [
      ...builtins,
      ...people.slice(0, 6).map((p) => ({
        key: `from:${p.principal_id}`,
        op: "from" as const,
        label: p.display_name,
        detail: p.principal_id,
        insertValue: p.display_name,
      })),
    ];
  }
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const dates: [string, string][] = [
    ["today", "Today"],
    ["yesterday", "Yesterday"],
    ["7d", "7 days ago"],
    ["30d", "30 days ago"],
    [ym, `This month (${ym})`],
  ];
  return dates
    .filter(([v, label]) => !q || v.startsWith(q) || label.toLowerCase().includes(q))
    .map(([v, label]) => ({
      key: `${token.op}:${v}`,
      op: token.op,
      label,
      detail: `${token.op}:${v}`,
      insertValue: v,
    }));
}

export const stripFilterTokens = (q: string): string =>
  q
    .replace(/(?:^|\s)-?(?:in|from|type|before|after|on):(?:"[^"]*"|\S+)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
