/** Finds the exact place a citation stands for: which passage, which words in it, and where that is in the file. */

import { api, type CitationEvidence, type SourceCitation } from "./api";
import { onClearClientCaches } from "./http";
import { cellAt, matchPassage } from "./passage-match";
import { findQuote } from "./quote";
import type { ReviewAnchor } from "./review";

export type CitationTarget = {
  source: SourceCitation;
  allSources?: SourceCitation[];
  label?: string;
  artifactId?: string;
  messageId?: string | null;
  taskId?: string | null;
  /** The exact words cited; marked instead of the closest sentence. */
  quote?: string | null;
  /** The citing sentence/bullet from the answer, used to locate & highlight the supporting sentence in the passage. */
  claimContext?: string | null;
  /** False when the agent named only the document, or a passage it didn't open on its own. */
  exact?: boolean;
};

export type Located = {
  source: SourceCitation;
  citation: CitationEvidence;
  /** The words to mark in the passage. Empty when nothing in it clearly carries the statement. */
  ranges: [number, number][];
  /** The strongest of those words, where the file opens. */
  best: [number, number] | null;
  /** The same words, short enough to look for in the file. */
  quote: string | null;
  page: number | null;
  ord: number | null;
  /** The cell or rows of a sheet. */
  anchor: ReviewAnchor | null;
};

const KEEP_MS = 120_000;
const QUOTE_CHARS = 320;
const MAX_PASSAGES = 14;

const kept = new Map<string, { at: number; got: Promise<CitationEvidence> }>();
onClearClientCaches(() => kept.clear());

/** What the source said, as the answer's run read it. Kept briefly, so pointing at a number makes the click on it instant. */
export function citationEvidence(target: CitationTarget, source: SourceCitation = target.source): Promise<CitationEvidence> {
  const key = [target.messageId, target.taskId, source.server, source.object_ref].join("|");
  const now = Date.now();
  const hit = kept.get(key);
  if (hit && now - hit.at < KEEP_MS) return hit.got;
  if (kept.size > 200) for (const [k, v] of kept) if (now - v.at >= KEEP_MS) kept.delete(k);
  const got = api.citation({
    server: source.server,
    object_ref: source.object_ref,
    message_id: target.messageId ?? undefined,
    task_id: target.taskId ?? undefined,
  });
  kept.set(key, { at: now, got });
  got.catch(() => kept.get(key)?.got === got && kept.delete(key));
  return got;
}

export const passageOrd = (ref: string): number | null => {
  const n = /#(\d+)$/.exec(ref)?.[1];
  return n === undefined ? null : Number(n);
};

const colLetter = (i: number): string => (i < 26 ? "" : colLetter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/**
 * The cell a statement rests on. Sheets are read as one line per row, under a heading such as `Sheet: Debt · rows 4-40`,
 * so the line says which row and the number says which column.
 */
export function cellAnchor(heading: unknown, text: string, best: [number, number] | null, claim?: string | null): ReviewAnchor | null {
  const m = /^(?:Sheet: (.+)|CSV Table) · rows (\d+)(?:-(\d+))?$/.exec(String(heading ?? ""));
  if (!m) return null;
  const sheet = m[1] ? { sheet: m[1] } : {};
  if (!best) return m[1] ? { kind: "cell", ...sheet, range: "" } : null;
  const row = Number(m[2]) + text.slice(0, best[0]).split("\n").length - 1;
  const { col, cells } = cellAt(text, best[0], claim);
  const range = col >= 0 ? `${colLetter(col)}${row}` : `A${row}:${colLetter(Math.min(25, cells - 1))}${row}`;
  return { kind: "cell", ...sheet, range };
}

function cut(words: string): string | null {
  const s = words.trim().replace(/\s+/g, " ");
  if (s.length <= QUOTE_CHARS) return s || null;
  return s.slice(0, QUOTE_CHARS).replace(/\s+\S*$/, "");
}

type Hit = { source: SourceCitation; citation: CitationEvidence; ranges: [number, number][]; best: [number, number] | null; score: number; weak?: boolean };

function read(target: CitationTarget, source: SourceCitation, citation: CitationEvidence): Hit {
  const text = String(citation.evidence["text"] ?? "");
  const said = findQuote(text, target.quote);
  if (said) return { source, citation, ranges: [said], best: said, score: Infinity };
  const m = matchPassage(text, target.claimContext);
  return { source, citation, ranges: m?.ranges ?? [], best: m?.best ?? null, score: m?.score ?? 0, weak: m?.weak };
}

/**
 * The passage and words behind a citation. The agent sometimes names the document but not the passage, or a neighbour of the
 * right one, so when the passage it named doesn't hold the statement or its figures, the others it read from the same document are searched.
 */
export async function locateCitation(target: CitationTarget): Promise<Located> {
  let hit = read(target, target.source, await citationEvidence(target));
  const others = (target.allSources ?? []).filter((s) => s.object_ref !== target.source.object_ref && s.server !== "artifacts");
  if (others.length && target.claimContext && (!hit.best || hit.weak || target.exact === false)) {
    const at = passageOrd(target.source.object_ref) ?? 0;
    const near = others
      .sort((a, b) => Math.abs((passageOrd(a.object_ref) ?? 1e6) - at) - Math.abs((passageOrd(b.object_ref) ?? 1e6) - at))
      .slice(0, MAX_PASSAGES);
    const found = await Promise.all(near.map((s) => citationEvidence(target, s).then((c) => read(target, s, c), () => null)));
    // A passage says which page it is on; the whole document doesn't, so it is only used when no passage has the words.
    const value = (h: Hit) => h.score - (passageOrd(h.source.object_ref) === null ? 0.5 : 0);
    for (const h of found) if (h?.best && value(h) > value(hit)) hit = h;
  }
  const { source, citation, best } = hit;
  const text = String(citation.evidence["text"] ?? "");
  const ord = passageOrd(source.object_ref);
  const page = Number(citation.evidence["page"]);
  const wholeFile = ord === null && Number(citation.evidence["pages"] ?? 2) > 1;
  return {
    source,
    citation,
    ranges: hit.ranges,
    best,
    quote: best ? cut(text.slice(...best)) : cut(target.quote ?? ""),
    page: Number.isInteger(page) && page >= 1 && !wholeFile ? page : null,
    ord,
    anchor: cellAnchor(citation.evidence["heading"], text, best, target.claimContext ?? target.quote),
  };
}

/** Where in the source a citation is, in words: "Page 4", "Loans · row 7". */
export function placeOf(at: Located): string {
  const { evidence } = at.citation;
  if (at.anchor?.kind === "cell") {
    const row = /\d+/.exec(at.anchor.range)?.[0];
    return [at.anchor.sheet, row && `row ${row}`].filter(Boolean).join(" · ");
  }
  const heading = String(evidence["heading"] ?? "").trim().replace(/^Document$/, "");
  if (/^Slide \d/.test(heading)) return heading.slice(0, 80);
  // Plain text and Word files are read as one page, so page 1 says nothing about them.
  const paged = at.page && (at.page > 1 || at.source.server === "docs" || /\.pdf$/i.test(at.citation.title || at.source.title || ""));
  return [paged && `Page ${at.page}`, heading.slice(0, 60)].filter(Boolean).join(" · ");
}
