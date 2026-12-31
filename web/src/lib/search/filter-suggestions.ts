import type { Space } from "@/lib/api";
import { SEARCH_KIND_OPTIONS } from "@/lib/search/search-api";
import type { SearchPersonSuggestion } from "@/lib/search/search-types";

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
