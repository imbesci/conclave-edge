import type { Artifact, SourceCitation } from "@/lib/api";
import { BRACKETED } from "./bracketed";

import { findCitation, groupCitations, type GroupedCitation } from "../format/grouped-citations";

export type CitationIndex = {
  resolve: (
    id: string,
  ) => { n: number; group: GroupedCitation; source: SourceCitation; exact: boolean } | null;
  cited: GroupedCitation[];
  others: GroupedCitation[];
};
const PASSAGES = /^([^#\s]*)#(\d+(?:\s*(?:[,;&]|and|[-–]|to)\s*#?\d+)*)$/;
const SERVER_PREFIX = /^(?:store1|docs|crm|room_files|memory|sandbox|artifacts|grids|conclave):/;
export function idReader(
  isSource: (id: string) => boolean,
  isPassage = isSource,
): (written: string, prose?: boolean) => string[] | null {
  let doc = "";
  const one = (id: string): string | null => {
    for (const known of [id, id.replace(SERVER_PREFIX, "")]) if (known && isSource(known)) return known;
    return null;
  };
  return (written, prose = false) => {
    const m = PASSAGES.exec(written.trim());
    const ids: string[] = [];
    if (m) {
      const base = m[1] || doc;
      if (!base) return null;
      for (const part of m[2]!
        .replace(/\s*(?:-|–|to)\s*#?/g, "-")
        .split(/[^\d-]+/)
        .filter(Boolean)) {
        const [a, b = a] = part.split("-").map(Number) as [number, number?];
        for (let n = a; n <= Math.min(b!, a + 11); n++) ids.push(`${base}#${n}`);
      }
    } else {
      ids.push(written.trim());
    }
    if (prose && m && !m[1] && !ids.every(isPassage)) return null;
    const known = ids.map(one).filter((id): id is string => id !== null);
    if (known.length === 0) return null;
    const base = known[known.length - 1]!.split("#")[0]!;
    if (isSource(`${base}#0`)) doc = base;
    return known;
  };
}
export function idsIn(
  inside: string,
  read: (written: string, prose?: boolean) => string[] | null,
): string[] | null {
  const parts = inside
    .split(/\s*[,;]\s*|\s+and\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length || !parts.every((id) => /[-_#\d]/.test(id) && !/\s/.test(id))) return null;
  const out: string[] = [];
  for (const part of parts) {
    const ids = read(part, out.length === 0);
    if (!ids) return null;
    out.push(...ids);
  }
  return out;
}

export function indexCitations(
  text: string,
  sources: SourceCitation[],
  files: Artifact[] = [],
): CitationIndex {
  const groups = groupCitations(sources, files);
  const cited: GroupedCitation[] = [];
  const read = idReader(
    (id) => findCitation(groups, id) >= 0,
    (id) => sources.some((s) => s.object_ref === id),
  );
  const prose = text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, (block) =>
    block.replace(/[^\n]/g, " "),
  );
  const named = [
    ...[...prose.matchAll(/`([^`\n]+)`/g)].map((m) => ({ at: m.index, inside: m[1]!, code: true })),
    ...[...prose.matchAll(BRACKETED)].map((m) => ({ at: m.index, inside: m[1]!, code: false })),
  ].sort((a, b) => a.at - b.at);
  for (const { inside, code } of named) {
    for (const id of (code ? read(inside) : idsIn(inside, read)) ?? []) {
      const group = groups[findCitation(groups, id)];
      if (group && !cited.includes(group)) cited.push(group);
    }
  }
  return {
    resolve: (id) => {
      const group = groups[findCitation(groups, id)];
      const n = group ? cited.indexOf(group) + 1 : 0;
      if (!group || n === 0) return null;
      const exact = group.items.find((s) => s.object_ref === id);
      const source = exact ?? group.items.find((s) => s.object_ref === group.baseRef) ?? group.items[0]!;
      return { n, group, source, exact: Boolean(exact) && (id.includes("#") || group.items.length === 1) };
    },
    cited,
    others: groups.filter((g) => !cited.includes(g) && g.server !== "sandbox"),
  };
}
