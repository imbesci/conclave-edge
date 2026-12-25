import type { Artifact, SourceCitation } from "./api";
import { findCitation, groupCitations, type GroupedCitation } from "./utils";

export type CitationIndex = {
  /** The source an id written in the answer stands for: its number, its group, and the exact passage if named. */
  resolve: (id: string) => { n: number; group: GroupedCitation; source: SourceCitation } | null;
  /** Sources the answer points to, in the order they first appear. A source's number is its position plus one. */
  cited: GroupedCitation[];
  /** Sources the agent opened but never pointed to. */
  others: GroupedCitation[];
};

/** Ids an agent left in plain brackets, such as `(exp-northwind, doc-review#1)`. They count when every one is a source. */
const BRACKETED = /[([]([^()[\]`\n]{3,240})[)\]]/g;

function idsIn(inside: string, isSource: (id: string) => boolean): string[] | null {
  const ids = inside.split(/\s*[,;]\s*|\s+and\s+/).map((s) => s.trim()).filter(Boolean);
  return ids.length > 0 && ids.every((id) => /[-_#\d]/.test(id) && !/\s/.test(id) && isSource(id)) ? ids : null;
}

/** Numbers an answer's sources by where the agent cited them: ids in backticks, such as `doc-review#1`, or in brackets. */
export function indexCitations(text: string, sources: SourceCitation[], files: Artifact[] = []): CitationIndex {
  const groups = groupCitations(sources, files);
  const cited: GroupedCitation[] = [];
  const known = (id: string) => findCitation(groups, id) >= 0;
  const named = [
    ...[...text.matchAll(/`([^`\n]+)`/g)].map((m) => ({ at: m.index, ids: [m[1]!.trim()] })),
    ...[...text.matchAll(BRACKETED)].map((m) => ({ at: m.index, ids: idsIn(m[1]!, known) ?? [] })),
  ].sort((a, b) => a.at - b.at);
  for (const id of named.flatMap((n) => n.ids)) {
    const group = groups[findCitation(groups, id)];
    if (group && !cited.includes(group)) cited.push(group);
  }
  return {
    resolve: (id) => {
      const group = groups[findCitation(groups, id)];
      const n = group ? cited.indexOf(group) + 1 : 0;
      if (!group || n === 0) return null;
      return { n, group, source: group.items.find((s) => s.object_ref === id) ?? group.items[0]! };
    },
    cited,
    others: groups.filter((g) => !cited.includes(g)),
  };
}

type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] };

/** Splits a text at the bracketed ids in it, with a marker in place of each bracket. */
function markBracketed(node: Node, isSource: (id: string) => boolean): Node[] {
  if (node.type !== "text" || !node.value) return [node];
  const out: Node[] = [];
  let from = 0;
  for (const m of node.value.matchAll(BRACKETED)) {
    const ids = idsIn(m[1]!, isSource);
    if (!ids) continue;
    const before = node.value.slice(from, m.index).replace(/\s+$/, "");
    if (before) out.push({ type: "text", value: before });
    out.push({ type: "element", tagName: "cite-ref", properties: { dataRefs: ids }, children: [] });
    from = m.index + m[0].length;
  }
  if (!out.length) return [node];
  if (from < node.value.length) out.push({ type: "text", value: node.value.slice(from) });
  return out;
}

const SEPARATOR = /^\s*[,;]?\s*$/;

/**
 * Turns cited ids into `<cite-ref>` markers and drops the brackets and commas that held them. Runs last, because the
 * other marks count characters in the text as written.
 */
export function rehypeCitations({ isSource }: { isSource?: (id: string) => boolean }) {
  const isCite = (k?: Node) => k?.tagName === "cite-ref";
  const walk = (node: Node) => {
    if (!node.children || node.tagName === "pre") return;
    if (isSource && node.tagName !== "code") node.children = node.children.flatMap((k) => markBracketed(k, isSource));
    const kids = node.children;
    for (const [i, kid] of kids.entries()) {
      const only = kid.children?.length === 1 ? kid.children[0] : undefined;
      const id = kid.tagName === "code" && only?.type === "text" ? only.value!.trim() : "";
      if (id && isSource?.(id)) {
        kids[i] = { type: "element", tagName: "cite-ref", properties: { dataRefs: [id] }, children: [] };
      } else {
        walk(kid);
      }
    }
    for (let i = 0; i < kids.length; i++) {
      if (!isCite(kids[i])) continue;
      let end = i;
      while (isCite(kids[end + 2]) && kids[end + 1]?.type === "text" && SEPARATOR.test(kids[end + 1]!.value ?? "")) end += 2;
      // One marker for the whole run, so two passages of one source show its number once.
      const refs = kids.slice(i, end + 1).filter(isCite).flatMap((k) => k.properties!.dataRefs as string[]);
      kids[i]!.properties = { dataRefs: refs };
      kids.splice(i + 1, end - i);
      const before = kids[i - 1];
      const after = kids[i + 1];
      if (before?.type === "text" && after?.type === "text" && /\(\s*$/.test(before.value!) && /^\s*\)/.test(after.value!)) {
        before.value = before.value!.replace(/\s*\(\s*$/, "");
        after.value = after.value!.replace(/^\s*\)/, "");
      }
    }
  };
  return (tree: Node) => walk(tree);
}

const UNITS = /(?<![A-Za-z])(?:bps?|bn|mm|tn|yr|yoy|qoq|sofr|oas|[mbktx])(?![A-Za-z])/gi;

/** `$337.0M` or `+45 bps` in backticks is a number, not code. */
export function isFigure(raw: string): boolean {
  return /\d/.test(raw) && !/[A-Za-z_#{}[\]]/.test(raw.replace(UNITS, "")) && !/^\d{4}-\d\d/.test(raw);
}
