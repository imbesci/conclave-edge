import { Check, Shield } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, type CitationEvidence, type SourceCitation } from "@/lib/api";
import { isTitleDerivedFromBody } from "@/lib/memories";
import { findQuote } from "@/lib/quote";
import { useSpace } from "@/lib/space-context";
import { dateTime, exactNumber, sourceLabel } from "@/lib/utils";
import { schedulePrefetchDocument } from "@/lib/viewer-preload";
import { ReportCitationAction } from "../verification/ReportCitationAction";
import "../verification/verification.css";

export type CitationTarget = {
  source: SourceCitation;
  allSources?: SourceCitation[];
  label?: string;
  artifactId?: string;
  messageId?: string | null;
  taskId?: string | null;
  /** The exact words cited; marked instead of the search terms. */
  quote?: string | null;
  /** The citing sentence/bullet from the answer, used to locate & highlight the supporting sentence in the passage. */
  claimContext?: string | null;
};

type TotalsColumn = { key: string; label: string; unit?: string };

/**
 * A warehouse total by the unit its column has. Results from before columns had one are told by their label and SQL, the
 * way core's `column_unit` does. A figure whose unit is unknown is shown as it is.
 */
function aggFigure(value: number, col: TotalsColumn, sql: unknown): string {
  const isShare = () =>
    /^\w+$/.test(col.key) && new RegExp(` over \\([^()]*\\), 0\\)\\) as "${col.key}"`).test(String(sql ?? ""));
  const isFraction = col.unit ? col.unit === "fraction" : String(col.label ?? "").endsWith(" % change") || isShare();
  if (isFraction) return `${exactNumber(Number((value * 100).toFixed(4)))}%`;
  return col.unit === "percent" ? `${exactNumber(value)}%` : exactNumber(value);
}

type HighlightSeg = { text: string; hit: boolean };

const STOPWORDS = new Set([
  "that", "this", "with", "from", "have", "been", "were", "will", "into", "over", "under",
  "about", "after", "before", "their", "there", "these", "those", "which", "where", "while",
  "would", "could", "should", "against", "between", "through", "during", "gives", "applies",
  "other", "also", "more", "most", "than", "then", "they", "them", "when", "what", "your",
  "ours", "management", "company", "quarter", "total", "year", "according", "latest",
]);

const PASSAGE_ABBREVS = new Set([
  "u.s", "u.k", "e.u", "u.s.a", "inc", "corp", "ltd", "llc", "co", "vs", "v",
  "e.g", "i.e", "etc", "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "no", "nos",
  "fig", "figs", "est", "approx", "jan", "feb", "mar", "apr", "jun", "jul", "aug",
  "sep", "sept", "oct", "nov", "dec", "st", "ave", "dept", "rev", "fy", "q1",
  "q2", "q3", "q4", "pp", "p", "al", "vol", "sec", "ch",
]);

const SCALE_MULT: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  t: 1e12,
  trillion: 1e12,
};

const MAX_PASSAGE_SCAN_CHARS = 100_000;

function normalizeNum(raw: string): string {
  const cleaned = raw.replace(/,/g, "");
  if (!cleaned.includes(".")) return cleaned;
  return cleaned.replace(/\.?0+$/, "");
}

function stemWord(w: string): string {
  if (w.length >= 6 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length >= 6 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length >= 5 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length >= 5 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length >= 5 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

type NumericSignals = {
  strong: Set<string>;
  years: Set<string>;
};

function addTypedNum(
  strong: Set<string>,
  rawVal: string,
  rawUnit: string,
): void {
  const norm = normalizeNum(rawVal);
  const num = Number(norm);
  if (!Number.isFinite(num)) return;
  const u = rawUnit.toLowerCase().replace(/\s+/g, " ").trim();
  if (u === "%" || u === "percent" || u === "pct") {
    strong.add(`pct:${norm}`);
    return;
  }
  if (u === "bps" || u === "bp" || u.startsWith("basis point")) {
    strong.add(`bps:${norm}`);
    return;
  }
  if (u === "x") {
    strong.add(`mul:${norm}`);
    return;
  }
  const mult = SCALE_MULT[u];
  if (mult) {
    strong.add(`mag:${Math.round(num * mult)}`);
  }
}

function extractNumericSignals(text: string): NumericSignals {
  const strong = new Set<string>();
  const years = new Set<string>();
  const consumed: Array<[number, number]> = [];
  const isConsumed = (start: number, end: number) =>
    consumed.some(([s, e]) => start >= s && end <= e);

  // Ranges with a shared trailing unit/scale, e.g. "3.5–4.5%", "18.0 to 18.5%", "$9.5–15M"
  const rangeRe =
    /\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:[-–—]|to)\s*\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(rangeRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    addTypedNum(strong, m[1]!, m[3]!);
    addTypedNum(strong, m[2]!, m[3]!);
    consumed.push([start, end]);
  }

  // Individual typed numbers: percentages, bps, multiples, scaled currency/amounts ("$1.2B", "$1,200 million")
  const typedRe =
    /\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(typedRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isConsumed(start, end)) continue;
    addTypedNum(strong, m[1]!, m[2]!);
    consumed.push([start, end]);
  }

  // Remaining numbers: classify bare calendar years separately from strong standalone figures
  for (const m of text.matchAll(/(?:[$€£]\s*)?(\d[\d,]*(?:\.\d+)?)/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isConsumed(start, end)) continue;
    const rawNum = m[1]!;
    const hasCurrency = /^[$€£]/.test(m[0]);
    const norm = normalizeNum(rawNum);
    if (!hasCurrency && /^(?:19|20)\d{2}$/.test(norm)) {
      years.add(`yr:${norm}`);
      continue;
    }
    if (hasCurrency || rawNum.includes(".") || norm.length >= 2) {
      strong.add(`num:${norm}`);
    }
  }

  return { strong, years };
}

type WordGroup = {
  compound: string;
  parts: string[];
};

function tokenizeWords(text: string): { exact: Set<string>; stemmed: Set<string> } {
  const exact = new Set<string>();
  const stemmed = new Set<string>();
  for (const m of text.toLowerCase().matchAll(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g)) {
    const tok = m[0];
    exact.add(tok);
    stemmed.add(stemWord(tok));
    if (tok.includes("-")) {
      for (const p of tok.split("-")) {
        if (p.length >= 3) {
          exact.add(p);
          stemmed.add(stemWord(p));
        }
      }
    }
  }
  return { exact, stemmed };
}

function extractClaimWordGroups(claim: string): WordGroup[] {
  const groups: WordGroup[] = [];
  const seen = new Set<string>();
  for (const m of claim.toLowerCase().matchAll(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g)) {
    const tok = m[0];
    if (tok.length < 4 || STOPWORDS.has(tok)) continue;
    const stem = stemWord(tok);
    if (seen.has(stem)) continue;
    seen.add(stem);
    const parts = tok.includes("-")
      ? tok
          .split("-")
          .filter((p) => p.length >= 4 && !STOPWORDS.has(p))
          .map(stemWord)
      : [];
    groups.push({ compound: stem, parts });
  }
  return groups;
}

function isPassageAbbrev(text: string, dotIdx: number): boolean {
  let start = dotIdx;
  while (start > 0 && /[A-Za-z0-9.]/.test(text[start - 1]!)) start--;
  const token = text.slice(start, dotIdx).toLowerCase();
  if (!token) return false;
  if (PASSAGE_ABBREVS.has(token)) return true;
  if (/^[a-z]$/.test(token)) return true;
  if (/^[a-z](?:\.[a-z])+$/.test(token)) return true;
  return false;
}

function isBlockStarterLine(trimmed: string): boolean {
  if (/^(?:[-*•◦▪‣–—]|\d+[.)]|\([a-z0-9]+\))\s+/i.test(trimmed)) return true;
  if (/^[A-Z][A-Za-z0-9\s.,'&()-]{1,42}:\s/.test(trimmed)) return true;
  if (!/[a-z]/.test(trimmed) && /[A-Z]{3,}/.test(trimmed)) return true;
  return false;
}

function isShortHeadingOrLabel(trimmed: string): boolean {
  if (trimmed.length >= 64) return false;
  if (!/[a-z]/.test(trimmed) && /[A-Z]{3,}/.test(trimmed)) return true;
  if (/^(?:date|time|participants|subject|from|to|re|title|section)\s*:/i.test(trimmed)) return true;
  if (/^[A-Z][A-Za-z0-9\s.,'&()-]{1,36}:\s/.test(trimmed) && !/[.!?]$/.test(trimmed)) return true;
  return false;
}

/** Collect paragraph blocks preserving exact offsets while unwrapping soft PDF line breaks. */
function collectLogicalBlocks(raw: string): Array<[number, number]> {
  const blocks: Array<[number, number]> = [];
  const limit = Math.min(raw.length, MAX_PASSAGE_SCAN_CHARS);
  let curStart = -1;
  let curEnd = -1;
  let prevTrimmed = "";
  let lineStart = 0;

  while (lineStart <= limit) {
    let nl = raw.indexOf("\n", lineStart);
    if (nl === -1 || nl > limit) nl = limit;
    const line = raw.slice(lineStart, nl);
    const trimmed = line.trim();
    const isDivider = !trimmed || /^[=\-_─═*]{4,}$/.test(trimmed);

    if (isDivider) {
      if (curStart >= 0) {
        blocks.push([curStart, curEnd]);
        curStart = -1;
        curEnd = -1;
      }
      prevTrimmed = "";
    } else {
      const leadWs = line.length - line.trimStart().length;
      const absStart = lineStart + leadWs;
      const absEnd = absStart + trimmed.length;
      const prevEndsSentence =
        /[.!?:"')\]]$/.test(prevTrimmed) &&
        !(prevTrimmed.endsWith(".") && isPassageAbbrev(prevTrimmed, prevTrimmed.length - 1));
      const continuesWrapped = /^[a-z]/.test(trimmed);
      const startsNew =
        curStart < 0 ||
        isBlockStarterLine(trimmed) ||
        isShortHeadingOrLabel(prevTrimmed) ||
        (!continuesWrapped && prevTrimmed.length < 52 && prevEndsSentence);

      if (startsNew) {
        if (curStart >= 0) blocks.push([curStart, curEnd]);
        curStart = absStart;
        curEnd = absEnd;
      } else {
        curEnd = absEnd;
      }
      prevTrimmed = trimmed;
    }

    if (nl >= limit) break;
    lineStart = nl + 1;
  }

  if (curStart >= 0) blocks.push([curStart, curEnd]);
  return blocks;
}

/** Split a logical block into sentences in strict O(n) linear time with abbreviation & decimal guards. */
function splitBlockSentences(raw: string, blockStart: number, blockEnd: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let segStart = blockStart;
  let i = blockStart;

  while (i < blockEnd) {
    const ch = raw[i]!;
    if (ch === "." || ch === "!" || ch === "?") {
      const punctStart = i;
      while (i < blockEnd && (raw[i] === "." || raw[i] === "!" || raw[i] === "?")) i++;
      const punctLen = i - punctStart;
      while (
        i < blockEnd &&
        (raw[i] === '"' || raw[i] === "'" || raw[i] === ")" || raw[i] === "]" || raw[i] === "”" || raw[i] === "’")
      ) {
        i++;
      }
      if (i < blockEnd && !/\s/.test(raw[i]!)) continue;
      let nextIdx = i;
      while (nextIdx < blockEnd && /\s/.test(raw[nextIdx]!)) nextIdx++;
      if (ch === "." && punctLen === 1) {
        if (isPassageAbbrev(raw, punctStart)) continue;
        if (nextIdx < blockEnd && /[a-z]/.test(raw[nextIdx]!)) continue;
      }
      out.push([segStart, i]);
      segStart = nextIdx;
      i = nextIdx;
      continue;
    }
    i++;
  }

  if (segStart < blockEnd) out.push([segStart, blockEnd]);
  return out;
}

/** Find the 1–2 best-supporting sentence spans in `passage` for a cited claim sentence. */
export function highlightSupportingSentences(passage: string, claimContext?: string | null): HighlightSeg[] | null {
  const raw = passage || "";
  const claim = (claimContext || "").trim();
  if (!raw || claim.length < 6) return null;

  const claimNums = extractNumericSignals(claim);
  const wordGroups = extractClaimWordGroups(claim);
  if (claimNums.strong.size === 0 && claimNums.years.size === 0 && wordGroups.length === 0) return null;

  const spans: { start: number; end: number; score: number }[] = [];
  const blocks = collectLogicalBlocks(raw);

  for (const [bStart, bEnd] of blocks) {
    const sentRanges = splitBlockSentences(raw, bStart, bEnd);
    for (const [s0, s1] of sentRanges) {
      let start = s0;
      let end = s1;
      while (start < end && /\s/.test(raw[start]!)) start++;
      while (end > start && /\s/.test(raw[end - 1]!)) end--;
      if (end - start < 8) continue;

      const slice = raw.slice(start, end);
      const spanNums = extractNumericSignals(slice);
      let strongNumHits = 0;
      for (const n of claimNums.strong) {
        if (spanNums.strong.has(n)) strongNumHits++;
      }
      let yearHits = 0;
      for (const y of claimNums.years) {
        if (spanNums.years.has(y)) yearHits++;
      }

      const spanWords = tokenizeWords(slice);
      let wordHits = 0;
      for (const g of wordGroups) {
        if (spanWords.stemmed.has(g.compound)) {
          wordHits += 1;
        } else if (g.parts.length >= 2 && g.parts.every((p) => spanWords.stemmed.has(p))) {
          // Matches "cold chain" against "cold-chain" as a single hit, never triple-counting.
          wordHits += 1;
        }
      }

      // Gate out weak matches (e.g., year-only date headers/footers or a single lone term).
      const meetsEvidenceGate =
        (strongNumHits >= 1 && wordHits >= 1) ||
        strongNumHits >= 2 ||
        wordHits >= 3 ||
        (wordHits >= 2 && yearHits >= 1) ||
        (wordGroups.length > 0 && wordGroups.length <= 2 && wordHits === wordGroups.length && strongNumHits + yearHits >= 1);

      if (!meetsEvidenceGate) continue;

      const score = strongNumHits * 4 + wordHits * 1.5 + Math.min(yearHits, 2) * 0.7;
      spans.push({ start, end, score });
    }
  }

  if (!spans.length) return null;
  let maxScore = 0;
  for (const s of spans) {
    if (s.score > maxScore) maxScore = s.score;
  }
  const picked = spans
    .filter((s) => s.score >= Math.max(3.5, maxScore * 0.72))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .sort((a, b) => a.start - b.start);

  const out: HighlightSeg[] = [];
  let cursor = 0;
  for (const s of picked) {
    if (s.start < cursor) continue;
    if (s.start > cursor) out.push({ text: raw.slice(cursor, s.start), hit: false });
    out.push({ text: raw.slice(s.start, s.end), hit: true });
    cursor = s.end;
  }
  if (cursor < raw.length) out.push({ text: raw.slice(cursor), hit: false });
  return out;
}

function highlightSegments(text: string, query?: string): HighlightSeg[] {
  const raw = text || "";
  if (!query || !query.trim()) return [{ text: raw, hit: false }];
  const terms = [
    ...new Set(
      query
        .split(/[^A-Za-z0-9_-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3),
    ),
  ].slice(0, 8);
  if (!terms.length) return [{ text: raw, hit: false }];
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  const out: HighlightSeg[] = [];
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: raw.slice(last, idx), hit: false });
    out.push({ text: m[0], hit: true });
    last = idx + m[0].length;
  }
  if (last < raw.length) out.push({ text: raw.slice(last), hit: false });
  return out.length ? out : [{ text: raw, hit: false }];
}

function kindBadge(kind: string, hasHighlight = false): string {
  const map: Record<string, string> = {
    passage: hasHighlight ? "Highlighted passage" : "Document passage",
    sql_row: "SQL warehouse row",
    sql_aggregate: "SQL aggregate",
    crm_note: "Client note",
    sandbox_cell: "Python sandbox cell",
  };
  return map[kind] ?? kind;
}

function sectionNum(src: SourceCitation, idx: number): number {
  if (src.object_ref.includes("#")) {
    const n = Number(src.object_ref.split("#")[1]);
    if (Number.isFinite(n)) return n + 1;
  }
  return idx + 1;
}

type CitationDrawerProps = {
  target: CitationTarget;
  embedded?: boolean;
  onClose: () => void;
  onOpenLineage?: (messageId: string) => void;
  onOpenArtifact?: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
};

export function CitationDrawer({
  target,
  embedded = false,
  onClose,
  onOpenLineage,
  onOpenArtifact,
}: CitationDrawerProps) {
  const { spaceId } = useSpace();
  const [citation, setCitation] = useState<CitationEvidence | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const reqSeqRef = useRef(0);
  const passageBoxRef = useRef<HTMLDivElement>(null);

  const allSources = useMemo(
    () => (target.allSources && target.allSources.length > 0 ? target.allSources : [target.source]),
    [target],
  );
  const defaultIdx = useMemo(() => {
    const idx = allSources.findIndex((s) => s.object_ref === target.source.object_ref);
    return idx >= 0 ? idx : 0;
  }, [allSources, target.source.object_ref]);
  const [tabOverride, setTabOverride] = useState<{ target: CitationTarget; idx: number } | null>(null);
  const selectedIdx = tabOverride && tabOverride.target === target ? tabOverride.idx : defaultIdx;
  const activeSource = allSources[Math.max(0, Math.min(selectedIdx, allSources.length - 1))] ?? target.source;

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    let cancelled = false;
    setCitation(undefined);
    setError(undefined);
    void api
      .citation({
        server: activeSource.server,
        object_ref: activeSource.object_ref,
        message_id: target.messageId ?? undefined,
        task_id: target.taskId ?? undefined,
      })
      .then((res) => {
        if (!cancelled && seq === reqSeqRef.current) setCitation(res);
      })
      .catch((err) => {
        if (!cancelled && seq === reqSeqRef.current) {
          setError(
            (err as Error).message || "You do not have current entitlements to inspect this source.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeSource.server, activeSource.object_ref, target.messageId, target.taskId]);

  const { passageParts, sentenceMatchSnippet } = useMemo(() => {
    const passage = String(citation?.evidence["text"] ?? "");
    const hit = findQuote(passage, target.quote);
    if (hit) {
      const parts = [
        { text: passage.slice(0, hit[0]), hit: false },
        { text: passage.slice(hit[0], hit[1]), hit: true },
        { text: passage.slice(hit[1]), hit: false },
      ];
      return { passageParts: parts, sentenceMatchSnippet: passage.slice(hit[0], hit[1]).trim() };
    }
    const sentenceHit = highlightSupportingSentences(passage, target.claimContext);
    if (sentenceHit) {
      return {
        passageParts: sentenceHit,
        sentenceMatchSnippet: sentenceHit.find((p) => p.hit)?.text.trim() ?? "",
      };
    }
    return {
      passageParts: citation
        ? highlightSegments(
            passage,
            typeof citation.evidence["query"] === "string" ? citation.evidence["query"] : undefined,
          )
        : [],
      sentenceMatchSnippet: "",
    };
  }, [citation, target.quote, target.claimContext]);

  const hasAnyMark = useMemo(() => passageParts.some((p) => p.hit), [passageParts]);

  // Scroll the drawer and passage box directly to the highlighted sentence so the user sees the match immediately
  // (including when re-clicking the same citation badge).
  useEffect(() => {
    if (!hasAnyMark) return;
    const id = window.requestAnimationFrame(() => {
      const box = passageBoxRef.current;
      const mark = box?.querySelector<HTMLElement>("mark");
      if (!box || !mark) return;
      box.scrollIntoView?.({ block: "nearest" });
      const targetTop = Math.max(0, mark.offsetTop - Math.round(box.clientHeight * 0.3));
      box.scrollTop = targetTop;
    });
    return () => window.cancelAnimationFrame(id);
  }, [citation, hasAnyMark, target]);

  const sqlFields = useMemo(() => {
    const fields = citation?.evidence["fields"];
    if (!fields || typeof fields !== "object") return [];
    return Object.entries(fields as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? ""),
    }));
  }, [citation]);

  const aggRows = useMemo(() => {
    const rows = citation?.evidence["rows"];
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  }, [citation]);

  const sandboxInputs = useMemo(() => {
    const inputs = citation?.evidence["inputs"];
    return Array.isArray(inputs) ? inputs.map((x) => String(x)) : [];
  }, [citation]);

  const cancelOpenFilePrefetchRef = useRef<((abortInflight?: boolean) => void) | null>(null);
  const prefetchingOpenFileIdRef = useRef<string | null>(null);
  useEffect(() => () => cancelOpenFilePrefetchRef.current?.(true), []);

  const startOpenFilePrefetch = () => {
    if (!spaceId || !target.artifactId) return;
    if (prefetchingOpenFileIdRef.current === target.artifactId && cancelOpenFilePrefetchRef.current) return;
    cancelOpenFilePrefetchRef.current?.(true);
    prefetchingOpenFileIdRef.current = target.artifactId;
    cancelOpenFilePrefetchRef.current = schedulePrefetchDocument(spaceId, target.artifactId, {
      name: target.label,
    });
  };
  const cancelOpenFilePrefetch = (abortInflight = true) => {
    cancelOpenFilePrefetchRef.current?.(abortInflight);
    cancelOpenFilePrefetchRef.current = null;
    prefetchingOpenFileIdRef.current = null;
  };

  const openFileButton =
    target.artifactId && onOpenArtifact ? (
      <button
        className="link-btn"
        type="button"
        style={{ fontSize: 12, whiteSpace: "nowrap" }}
        onMouseEnter={startOpenFilePrefetch}
        onMouseLeave={() => cancelOpenFilePrefetch(true)}
        onFocus={startOpenFilePrefetch}
        onBlur={() => cancelOpenFilePrefetch(true)}
        onClick={() => {
          cancelOpenFilePrefetch(false);
          const rawPage = citation?.evidence["page"];
          const page = typeof rawPage === "number" && Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : null;
          const hashIdx = activeSource.object_ref.indexOf("#");
          const rawOrd = hashIdx >= 0 ? Number(activeSource.object_ref.slice(hashIdx + 1)) : NaN;
          const ord = Number.isInteger(rawOrd) && rawOrd >= 0 ? rawOrd : null;
          const passage = typeof citation?.evidence["text"] === "string" ? citation.evidence["text"] : "";
          const highlight =
            target.quote?.trim() ||
            sentenceMatchSnippet.slice(0, 140) ||
            (typeof citation?.evidence["query"] === "string" ? citation.evidence["query"].trim() : "") ||
            passage.trim().slice(0, 140) ||
            null;
          onOpenArtifact(target.artifactId!, { page, highlight, ord });
        }}
      >
        Open file →
      </button>
    ) : null;

  const content = (
    <>
      {!embedded && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, display: "flex", alignItems: "center", gap: 7 }}>
            <Shield size={15} color="var(--ok)" />
            Source proof
          </h2>
          <button className="btn small" type="button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
      )}

      <div
        className="proof-src-bar"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
          minWidth: 0,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", minWidth: 0, overflowWrap: "anywhere" }}>
          {target.label || sourceLabel(activeSource)}
        </span>
        {openFileButton}
      </div>

      {allSources.length > 1 && (
        <div className="chips" role="tablist" aria-label="Cited sections" style={{ gap: 5 }}>
          {allSources.map((s, idx) => (
            <button
              key={s.object_ref}
              className="chip"
              type="button"
              role="tab"
              style={{
                borderColor: selectedIdx === idx ? "var(--brand-accent)" : undefined,
                background: selectedIdx === idx ? "var(--accent-bg)" : undefined,
              }}
              aria-selected={selectedIdx === idx}
              onClick={() => setTabOverride({ target, idx })}
            >
              Section {sectionNum(s, idx)}
            </button>
          ))}
        </div>
      )}

      {error ? (
        <div className="alert-box" role="alert">
          <b>Source unavailable</b>
          <div style={{ marginTop: 4 }}>{error}</div>
        </div>
      ) : citation ? (
        <>
          <div className={embedded ? "proof-src-card" : "card"} style={embedded ? undefined : { padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
                <span className="pill done">
                  {kindBadge(citation.kind, passageParts.some((seg) => seg.hit))}
                </span>
                {citation.evidence["heading"] ? (
                  <span className="lbl" style={{ color: "var(--text)", fontWeight: 500 }}>
                    {String(citation.evidence["heading"])}
                  </span>
                ) : null}
                {citation.evidence["page"] !== undefined ? (
                  <span className="lbl">Page {String(citation.evidence["page"])}</span>
                ) : null}
              </div>
              <span className="lbl" title={`Read at ${dateTime(citation.read_at)} · ${citation.space_name}`}>
                {dateTime(citation.read_at)}
              </span>
            </div>

            {citation.title && citation.title !== (target.label || sourceLabel(activeSource)) && (
              <div style={{ fontSize: 13.5, fontWeight: 600, overflowWrap: "anywhere" }}>{citation.title}</div>
            )}

            {citation.kind === "passage" || citation.kind === "crm_note" ? (
              <>
                {(citation.evidence["client"] || citation.evidence["date"]) && (
                  <div className="lbl">
                    {citation.evidence["client"] ? `Client: ${citation.evidence["client"]}` : ""}
                    {citation.evidence["date"] ? ` · ${citation.evidence["date"]}` : ""}
                  </div>
                )}
                <div
                  ref={passageBoxRef}
                  style={{
                    position: "relative",
                    padding: 11,
                    borderRadius: 9,
                    background: "var(--bg)",
                    border: "1px solid var(--line)",
                    fontSize: 13,
                    lineHeight: 1.6,
                    whiteSpace: "pre-wrap",
                    maxHeight: 360,
                    overflowY: "auto",
                  }}
                >
                  {passageParts.map((seg, i) =>
                    seg.hit ? (
                      <mark
                        key={i}
                        style={{
                          background: "var(--highlight-bg)",
                          color: "var(--highlight-ink, #121216)",
                          padding: "1px 3px",
                          borderRadius: 3,
                        }}
                      >
                        {seg.text}
                      </mark>
                    ) : (
                      <span key={i}>{seg.text}</span>
                    ),
                  )}
                </div>
                {target.claimContext && !sentenceMatchSnippet && allSources.length > 1 && (
                  <div className="lbl" style={{ fontSize: 12 }}>
                    No direct match in this section — try another Section tab above.
                  </div>
                )}
              </>
            ) : citation.kind === "sql_row" ? (
              <>
                {citation.evidence["query"] && (
                  <div className="lbl">
                    Search query: <span className="mono">{citation.evidence["query"]}</span>
                  </div>
                )}
                <dl
                  style={{
                    margin: 0,
                    display: "grid",
                    gridTemplateColumns: "minmax(0, fit-content(42%)) minmax(0, 1fr)",
                    columnGap: 12,
                    fontSize: 13,
                  }}
                >
                  {sqlFields.map((entry, idx) => {
                    const borderBottom = idx < sqlFields.length - 1 ? "1px solid var(--line)" : undefined;
                    return (
                      <div key={entry.key} style={{ display: "contents" }}>
                        <dt
                          className="mono"
                          style={{
                            padding: "6px 0",
                            color: "var(--muted-text)",
                            borderBottom,
                            overflowWrap: "anywhere",
                            wordBreak: "normal",
                          }}
                        >
                          {entry.key}
                        </dt>
                        <dd
                          style={{
                            margin: 0,
                            padding: "6px 0",
                            fontWeight: 500,
                            borderBottom,
                            minWidth: 0,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {entry.value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </>
            ) : citation.kind === "sql_aggregate" ? (
              <>
                {typeof citation.evidence["plain_query"] === "string" && citation.evidence["plain_query"] && (
                  <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text)" }}>
                    {citation.evidence["plain_query"]}
                  </div>
                )}
                {(citation.evidence["as_of"] || citation.evidence["compare_to"] || citation.evidence["series_by"]) && (
                  <div className="lbl" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {citation.evidence["as_of"] ? <span>As of {String(citation.evidence["as_of"])}</span> : null}
                    {citation.evidence["compare_to"] ? (
                      <span>Compared to {String(citation.evidence["compare_to"])}</span>
                    ) : null}
                    {citation.evidence["series_by"] ? (
                      <span>Series by {String(citation.evidence["series_by"])}</span>
                    ) : null}
                  </div>
                )}
                {Array.isArray(citation.evidence["columns"]) && citation.evidence["columns"].length > 0 ? (
                  <div style={{ width: "100%", overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--line)" }}>
                          {(citation.evidence["columns"] as TotalsColumn[]).map((col) => (
                            <th
                              key={col.key}
                              style={{
                                padding: "6px 8px 6px 0",
                                textAlign: "left",
                                color: "var(--muted-text)",
                                fontWeight: 600,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {aggRows.map((row, rIdx) => (
                          <tr key={rIdx} style={{ borderBottom: "1px solid var(--line)" }}>
                            {(citation.evidence["columns"] as TotalsColumn[]).map((col) => {
                              const raw = row[col.key];
                              const formatted =
                                raw === null || raw === undefined
                                  ? "—"
                                  : typeof raw === "number"
                                    ? aggFigure(raw, col, citation.evidence["sql"])
                                    : String(raw);
                              return (
                                <td key={col.key} style={{ padding: "6px 8px 6px 0", whiteSpace: "nowrap" }}>
                                  {formatted}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {aggRows.length === 0 && (
                      <div className="lbl" style={{ padding: "8px 0" }}>
                        No rows matched.
                      </div>
                    )}
                  </div>
                ) : (
                  aggRows.map((row, idx) => (
                    <div key={idx} className="person-row">
                      <b>{String(row["group"] ?? "")}</b>
                      <span className="mono">
                        {String(row["total"] ?? "")} ({String(row["count"] ?? 0)} rows)
                      </span>
                    </div>
                  ))
                )}
                {citation.evidence["sql"] && (
                  <details>
                    <summary className="lbl" style={{ cursor: "pointer" }}>
                      Query SQL
                    </summary>
                    <pre className="email-body" style={{ margin: "6px 0 0", fontSize: 11.5, overflowX: "auto" }}>
                      {citation.evidence["sql"]}
                    </pre>
                  </details>
                )}
              </>
            ) : citation.kind === "sandbox_cell" ? (
              <>
                {sandboxInputs.length > 0 && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Sandbox inputs
                    </div>
                    <div className="chips">
                      {sandboxInputs.map((inp) => (
                        <span key={inp} className="chip" title={inp} style={{ cursor: "default" }}>
                          <span>{inp}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {citation.evidence["code"] && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Python cell {citation.evidence["cell"] || ""}
                      {citation.evidence["exit_code"] !== undefined
                        ? ` · exit ${citation.evidence["exit_code"]}`
                        : ""}
                    </div>
                    <pre className="email-body" style={{ margin: 0, fontSize: 12, maxHeight: 220 }}>
                      {citation.evidence["code"]}
                    </pre>
                  </div>
                )}
                {citation.evidence["stdout"] && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                      Output
                    </div>
                    <pre className="email-body" style={{ margin: 0, fontSize: 12, maxHeight: 140 }}>
                      {citation.evidence["stdout"]}
                    </pre>
                  </div>
                )}
                {citation.evidence["watermark"] && (
                  <div className="lbl" style={{ fontSize: 11 }}>
                    {citation.evidence["watermark"]}
                  </div>
                )}
              </>
            ) : citation.kind === "memory" || citation.server === "memory" ? (() => {
              const memTitle = String(citation.evidence["title"] || "Agent Memory");
              const memText = citation.evidence["text"] ? String(citation.evidence["text"]) : "";
              const derivedMem = Boolean(memText && isTitleDerivedFromBody(memTitle, memText));
              return (
              <div
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "12px 14px",
                  background: "var(--card)",
                  boxShadow: "var(--shadow-card)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {!derivedMem && (
                    <strong style={{ fontSize: 14 }}>
                      {memTitle}
                    </strong>
                  )}
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {citation.evidence["scope"] && (
                      <span className="pill">{String(citation.evidence["scope"])}</span>
                    )}
                    {citation.evidence["authority"] && (
                      <span className="pill">{String(citation.evidence["authority"])}</span>
                    )}
                    {citation.evidence["memory_kind"] && (
                      <span className="pill">{String(citation.evidence["memory_kind"])}</span>
                    )}
                  </div>
                </div>
                {memText && (
                  <div style={{ fontSize: derivedMem ? 13.5 : 13, fontWeight: derivedMem ? 500 : 400, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>
                    {memText}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="lbl">
                    {citation.evidence["created_by"] ? `By ${String(citation.evidence["created_by"])}` : ""}
                    {citation.evidence["memory_id"] ? ` · ${String(citation.evidence["memory_id"])}` : ""}
                  </span>
                  {citation.evidence["memory_id"] && (
                    <a
                      href={`/memories/${encodeURIComponent(String(citation.evidence["memory_id"]))}`}
                      className="link-btn"
                      style={{ fontSize: 12 }}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        const href = `/memories/${encodeURIComponent(String(citation.evidence["memory_id"]))}`;
                        window.history.pushState(null, "", href);
                        window.dispatchEvent(new PopStateEvent("popstate"));
                        onClose();
                      }}
                    >
                      Manage in Memories →
                    </a>
                  )}
                </div>
              </div>
              );
            })() : (
              <pre className="email-body" style={{ margin: 0, fontSize: 12 }}>
                {JSON.stringify(citation.evidence ?? {}, null, 2)}
              </pre>
            )}

            {citation.related_artifacts.length > 0 && (
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
                <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                  Deliverables &amp; exported files
                </div>
                <div className="chips">
                  {citation.related_artifacts.map((art) => (
                    <button
                      key={art.artifact_id}
                      className="chip"
                      title={art.name}
                      type="button"
                      onClick={() => void api.download(art).catch(() => undefined)}
                    >
                      <span>↓ {art.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {target.messageId && (
              <ReportCitationAction
                messageId={target.messageId}
                server={citation.server}
                objectRef={citation.object_ref}
                quote={target.quote}
              />
            )}
            {target.messageId && onOpenLineage && (
              <button
                className="verif-quiet-btn"
                type="button"
                onClick={() => onOpenLineage(target.messageId!)}
              >
                How it was made
              </button>
            )}
            {!embedded && (
              <button className="btn small" type="button" onClick={onClose}>
                Close
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="lbl">Loading source passage…</div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div className="proof-src-embed" data-testid="conclave-citation-drawer">
        {content}
      </div>
    );
  }

  return (
    <aside
      className="drawer wide"
      data-testid="conclave-citation-drawer"
      role="dialog"
      aria-label="Source proof"
    >
      {content}
    </aside>
  );
}
