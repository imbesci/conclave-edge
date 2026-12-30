import type { Artifact, SourceCitation } from "./api";
import { findCitation, groupCitations, type GroupedCitation } from "./utils";

export type CitationIndex = {
  /** The source an id written in the answer stands for: its number, its group, and the passage. `exact` when the agent named that very passage. */
  resolve: (id: string) => { n: number; group: GroupedCitation; source: SourceCitation; exact: boolean } | null;
  /** Sources the answer points to, in the order they first appear. A source's number is its position plus one. */
  cited: GroupedCitation[];
  /** Sources the agent opened but never pointed to. */
  others: GroupedCitation[];
};

/** Ids an agent left in plain brackets, such as `(exp-northwind, doc-review#1)`. They count when every one is a source. */
const BRACKETED = /[([]([^()[\]`\n]{3,240})[)\]]/g;

/** `doc#1`, and the short ways agents write several passages of one document: `doc#1,#3`, `doc#2-4`, or `#3` after `doc#1`. */
const PASSAGES = /^([^#\s]*)#(\d+(?:\s*(?:[,;&]|and|[-–]|to)\s*#?\d+)*)$/;
const SERVER_PREFIX = /^(?:store1|docs|crm|room_files|memory|sandbox|artifacts|grids|conclave):/;

/**
 * Reads the ids an agent wrote as full source ids. It remembers the document last cited, so a bare `#3` means passage 3 of
 * that one. Give it the ids in the order they stand in the answer.
 */
function idReader(isSource: (id: string) => boolean, isPassage = isSource): (written: string, prose?: boolean) => string[] | null {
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
      for (const part of m[2]!.replace(/\s*(?:-|–|to)\s*#?/g, "-").split(/[^\d-]+/).filter(Boolean)) {
        const [a, b = a] = part.split("-").map(Number) as [number, number?];
        for (let n = a; n <= Math.min(b!, a + 11); n++) ids.push(`${base}#${n}`);
      }
    } else {
      ids.push(written.trim());
    }
    // "(#12)" in a sentence can be a rank or a ticket, so there it counts only for a passage that was read.
    if (prose && m && !m[1] && !ids.every(isPassage)) return null;
    const known = ids.map(one).filter((id): id is string => id !== null);
    if (known.length === 0) return null;
    const base = known[known.length - 1]!.split("#")[0]!;
    if (isSource(`${base}#0`)) doc = base;
    return known;
  };
}

function idsIn(inside: string, read: (written: string, prose?: boolean) => string[] | null): string[] | null {
  const parts = inside.split(/\s*[,;]\s*|\s+and\s+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length || !parts.every((id) => /[-_#\d]/.test(id) && !/\s/.test(id))) return null;
  const out: string[] = [];
  for (const part of parts) {
    const ids = read(part, out.length === 0); // after a full id, "#3" can only be a passage
    if (!ids) return null;
    out.push(...ids);
  }
  return out;
}

/** Numbers an answer's sources by where the agent cited them: ids in backticks, such as `doc-review#1`, or in brackets. */
export function indexCitations(text: string, sources: SourceCitation[], files: Artifact[] = []): CitationIndex {
  const groups = groupCitations(sources, files);
  const cited: GroupedCitation[] = [];
  const read = idReader((id) => findCitation(groups, id) >= 0, (id) => sources.some((s) => s.object_ref === id));
  // Code blocks are shown as they are, so nothing in them is a citation.
  const prose = text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, (block) => block.replace(/[^\n]/g, " "));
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
      // A passage the run never opened on its own is still in the whole document, if it read that.
      const source = exact ?? group.items.find((s) => s.object_ref === group.baseRef) ?? group.items[0]!;
      return { n, group, source, exact: Boolean(exact) && (id.includes("#") || group.items.length === 1) };
    },
    cited,
    // A step the agent ran is not something it read.
    others: groups.filter((g) => !cited.includes(g) && g.server !== "sandbox"),
  };
}

type Node = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] };

/** Ids that name a step the agent took. They mean nothing to a reader, so they are left out when nothing can be opened. */
const STEP_ID = /^(?:calc_|cell-|chk_)[\w-]{6,}$/;
/** Ids the system made up, and passages. Left out where they stand alone in brackets and nothing can be opened. */
const MADE_ID = /^(?:[a-z]{1,4}_[0-9a-f]{8,}(?:#[\d,;#\s–-]+)?|[\w:.-]*#\d[\d,;#\s–-]*)$/;
/** What a source id looks like, for an answer still being written. */
const LIKE_ID = /^[a-z][a-z0-9_]*[-_:#][\w:#.,-]*$/;

type CiteOptions = {
  isSource?: (id: string) => boolean;
  /** Whether that very passage was read, not only its document. */
  isPassage?: (id: string) => boolean;
  /** While an answer is written its sources aren't known yet: leave out what will become a number. */
  hideUnknown?: boolean;
};

/** Splits a text at the bracketed ids in it, with a marker in place of each bracket. */
function markBracketed(node: Node, read: (written: string) => string[] | null): Node[] {
  if (node.type !== "text" || !node.value) return [node];
  const out: Node[] = [];
  let from = 0;
  for (const m of node.value.matchAll(BRACKETED)) {
    const ids = idsIn(m[1]!, read);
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

const SEPARATOR = /^\s*(?:[,;&]|and)?\s*$/;
const isCite = (k?: Node) => k?.tagName === "cite-ref";
const codeText = (k?: Node) => {
  const only = k?.tagName === "code" && k.children?.length === 1 ? k.children[0] : undefined;
  return only?.type === "text" ? only.value!.trim() : "";
};

/** Whether the code at `i` stands in brackets with nothing but other ids: `(`a`, `b`)`. */
function aloneInBrackets(kids: Node[], i: number, isId: RegExp): boolean {
  const edge = (step: 1 | -1, bracket: RegExp) => {
    for (let j = i + step; kids[j]; j += step) {
      const kid = kids[j]!;
      if (kid.type === "text") {
        if (bracket.test(kid.value!)) return true;
        if (!SEPARATOR.test(kid.value!)) return false;
      } else if (!isCite(kid) && !isId.test(codeText(kid))) return false;
    }
    return false;
  };
  return edge(-1, /\(\s*$/) && edge(1, /^\s*\)/);
}

/**
 * Turns cited ids into `<cite-ref>` markers and drops the brackets and commas that held them. Runs last, because the
 * other marks count characters in the text as written.
 */
export function rehypeCitations({ isSource = () => false, isPassage = isSource, hideUnknown = false }: CiteOptions) {
  return (tree: Node) => {
    const read = idReader(isSource, isPassage);
    const walk = (node: Node) => {
      if (!node.children || node.tagName === "pre") return;
      const kids: Node[] = [];
      for (const kid of node.children) {
        const written = codeText(kid);
        const ids = written ? read(written) : null;
        if (ids) kids.push({ type: "element", tagName: "cite-ref", properties: { dataRefs: ids }, children: [] });
        else if (kid.type === "text" && node.tagName !== "code") kids.push(...markBracketed(kid, read));
        else {
          walk(kid);
          kids.push(kid);
        }
      }
      for (const [i, kid] of kids.entries()) {
        const id = codeText(kid);
        // Beside a source that is known, a name nobody can open is another one the agent wrote down wrongly.
        const beside = kids.some((k, j) => isCite(k) && Math.abs(j - i) <= 2);
        const isId = hideUnknown || beside ? LIKE_ID : MADE_ID;
        if (id && (STEP_ID.test(id) || (isId.test(id) && aloneInBrackets(kids, i, isId)))) kids[i] = { type: "element", tagName: "cite-ref", properties: { dataRefs: [] }, children: [] };
      }
      node.children = kids;
      for (let i = 0; i < kids.length; i++) {
        if (!isCite(kids[i])) continue;
        let end = i;
        for (;;) {
          if (isCite(kids[end + 1])) end += 1;
          else if (isCite(kids[end + 2]) && kids[end + 1]?.type === "text" && SEPARATOR.test(kids[end + 1]!.value ?? "")) end += 2;
          else break;
        }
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
        // The number stands right behind the words, and a full stop after it never starts a line of its own.
        if (before?.type === "text") before.value = before.value!.replace(/\s+$/, "");
        const tail = after?.type === "text" ? /^[.,;:!?]+/.exec(after.value!)?.[0] : undefined;
        if (tail && refs.length) {
          after!.value = after!.value!.slice(tail.length);
          kids[i]!.properties!.dataTail = tail;
        }
      }
    };
    walk(tree);
  };
}

/** The answer as it can be pasted elsewhere: `[1]` in place of each cited id, and the sources by name at the end. */
export function withSourceList(text: string, index: CitationIndex, showSources: boolean): string {
  const read = idReader((id) => index.resolve(id) !== null, (id) => index.resolve(id)?.exact === true);
  const numbers = (written: string[]): string | null => {
    const all: number[] = [];
    for (const w of written) {
      const ids = read(w);
      if (!ids) return null;
      for (const id of ids) all.push(index.resolve(id)!.n);
    }
    return showSources ? [...new Set(all)].map((n) => `[${n}]`).join("") : "";
  };
  const swap = (whole: string, written: string[]) => {
    const n = numbers(written);
    return n === null ? whole : n && ` ${n}`;
  };
  const body = text
    .split(/(^(?:`{3,}|~{3,})[\s\S]*?^(?:`{3,}|~{3,})[^\n]*$)/m)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/[ \t]*\(((?:`[^`\n]+`(?:\s*[,;]\s*|\s+and\s+)?)+)\)|[ \t]*`([^`\n]+)`/g, (whole, run: string | undefined, one) =>
            swap(whole, run ? [...run.matchAll(/`([^`]+)`/g)].map((m) => m[1]!) : [one]),
          ),
    )
    .join("");
  if (!showSources || !index.cited.length) return body;
  return `${body.trimEnd()}\n\nSources\n${index.cited.map((g, i) => `[${i + 1}] ${g.label}`).join("\n")}`;
}

/** The start of a long answer, never cut inside an id or a bracket. */
export function startOf(text: string, length: number): string {
  if (text.length <= length) return text;
  let start = text.slice(0, length);
  if ((start.match(/`/g)?.length ?? 0) % 2) start = start.slice(0, start.lastIndexOf("`"));
  return `${start.replace(/[([][^()[\]\n]*$/, "").trimEnd()}…`;
}

const UNITS = /(?<![A-Za-z])(?:bps?|bn|mm|tn|yr|yoy|qoq|sofr|oas|[mbktx])(?![A-Za-z])/gi;

/** `$337.0M` or `+45 bps` in backticks is a number, not code. */
export function isFigure(raw: string): boolean {
  return /\d/.test(raw) && !/[A-Za-z_#{}[\]]/.test(raw.replace(UNITS, "")) && !/^\d{4}-\d\d/.test(raw);
}
