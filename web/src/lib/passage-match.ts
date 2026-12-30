/** Finds the words of a passage that a cited statement rests on: which sentence or table row to mark. */

export type HighlightSeg = { text: string; hit: boolean };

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
    /\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(?:[-–—]|to)\s*\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(rangeRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    addTypedNum(strong, m[1]!, m[3]!);
    addTypedNum(strong, m[2]!, m[3]!);
    consumed.push([start, end]);
  }

  // Individual typed numbers: percentages, bps, multiples, scaled currency/amounts ("$1.2B", "$1,200 million")
  const typedRe =
    /\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(typedRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isConsumed(start, end)) continue;
    addTypedNum(strong, m[1]!, m[2]!);
    consumed.push([start, end]);
  }

  // Remaining numbers: classify bare calendar years separately from strong standalone figures
  for (const m of text.matchAll(/(?:[$€£]\s*)?(\d[\d,]{0,24}(?:\.\d+)?)/g)) {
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

  for (const m of text.matchAll(/\b(?:q([1-4])|([1-4])q)(?=\b|\d)/gi)) years.add(`q:${m[1] ?? m[2]}`);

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
  if (/^(?:"[^"]+"\s*:|[{}[\]])/.test(trimmed)) return true; // a line of JSON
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

/** A line of a table as files are read: cells between bars or tabs. */
export const isTableRow = (line: string) => line.includes(" | ") || /^\|.*\|$/.test(line) || line.split("\t").length > 2;

/** `"ltv": 0.65,` as one line of a JSON file, with its value. */
const JSON_FIELD = /^"[^"]+"\s*:\s*"?([^",{}[\]]+)"?,?$/;

/** Collect paragraph blocks preserving exact offsets while unwrapping soft PDF line breaks. A table row stands alone. */
function collectLogicalBlocks(raw: string): Array<[number, number]> {
  const blocks: Array<[number, number]> = [];
  const limit = Math.min(raw.length, MAX_PASSAGE_SCAN_CHARS);
  let curStart = -1;
  let curEnd = -1;
  let prevTrimmed = "";
  let prevIsRow = false;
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
      prevIsRow = false;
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
        isTableRow(line) ||
        prevIsRow ||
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
      prevIsRow = isTableRow(line);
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

/** The numbers a claim states, each with the size it was written to, so `$182M` can be found as `182000000` or `182`. */
type ClaimNumber = { value: number; mult: number; pct: boolean; step: number };

function claimNumbers(claim: string): ClaimNumber[] {
  const out: ClaimNumber[] = [];
  const re = /(?<![\w.])[-−+]?([$€£]\s*)?(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|bps?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)?/gi;
  for (const m of claim.matchAll(re)) {
    const digits = m[2]!.replace(/,/g, "");
    const unit = (m[3] ?? "").toLowerCase();
    if (!m[1] && !unit && (/^(?:19|20)\d{2}$/.test(digits) || digits.length < 2)) continue;
    const decimals = digits.split(".")[1]?.length ?? 0;
    out.push({ value: Number(digits), mult: SCALE_MULT[unit] ?? 1, pct: unit === "%", step: 10 ** -decimals });
  }
  return out;
}

/** Whether a bare number, as a table cell or a record holds it, is the number the claim states, rounded as the claim has it. */
function sameNumber(claim: ClaimNumber, raw: string): boolean {
  const m = /^\(?[-−+]?\s*[$€£]?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|x|[a-z]{0,2})\)?$/i.exec(raw.trim());
  if (!m) return false;
  const cell = Number(m[1]!.replace(/,/g, "")) * (SCALE_MULT[m[2]!.toLowerCase()] ?? 1);
  const near = (want: number, step: number) => Math.abs(cell - want) <= step / 2 + 1e-9 * Math.abs(want);
  return (
    near(claim.value, claim.step) ||
    (claim.mult > 1 && near(claim.value * claim.mult, claim.step * claim.mult)) ||
    (claim.mult >= 1e6 && near((claim.value * claim.mult) / 1e6, (claim.step * claim.mult) / 1e6)) ||
    (claim.pct && m[2] !== "%" && near(claim.value / 100, claim.step / 100))
  );
}

/** Whether a record's value is one of the numbers a claim states. */
export function claimHasNumber(claim: string, value: unknown): boolean {
  if (typeof value !== "number" && typeof value !== "string") return false;
  const raw = String(value).trim();
  return claimNumbers(claim).some((n) => sameNumber(n, raw));
}

/** The whole line around a place in a text. A row's first cells can be empty, so a trimmed line has too few of them. */
function lineAt(raw: string, at: number): string {
  const end = raw.indexOf("\n", at);
  return raw.slice(raw.lastIndexOf("\n", at - 1) + 1, end < 0 ? raw.length : end);
}

/** The cells of a table row. Give it the whole line, so that empty cells at the start are counted. */
export function rowCells(line: string): string[] {
  if (line.includes("\t") && !line.includes(" | ")) return line.split("\t").map((c) => c.trim());
  // Markdown closes a row with a bar at both ends; a row of a sheet has bars only between its cells.
  const inside = /^\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1) : line;
  return inside.split("|").map((c) => c.trim());
}

/** How much of a heading the claim says, such as `FY2025`. */
function headingScore(claim: string, heading: string): number {
  const said = tokenizeWords(claim).stemmed;
  const when = extractNumericSignals(claim).years;
  const own = extractNumericSignals(heading).years;
  return [...tokenizeWords(heading).stemmed].filter((w) => said.has(w)).length + [...own].filter((y) => when.has(y)).length;
}

/** Which cell of a row holds the number the claim states, or -1 when none does or the headings can't tell which of several. */
export function claimCell(claim: string, line: string, headings: string[] = []): number {
  const nums = claimNumbers(claim);
  const hits = rowCells(line).flatMap((c, i) => (nums.some((n) => sameNumber(n, c)) ? [{ i, score: headingScore(claim, headings[i] ?? "") }] : []));
  if (hits.length < 2) return hits[0]?.i ?? -1;
  hits.sort((a, b) => b.score - a.score);
  return hits[0]!.score > hits[1]!.score ? hits[0]!.i : -1;
}

/** The cell of the row at `at` that holds the claim's number, and how many cells the row has. */
export function cellAt(raw: string, at: number, claim?: string | null): { col: number; cells: number } {
  const line = lineAt(raw, at);
  const above = raw.slice(0, raw.lastIndexOf("\n", at - 1) + 1).split("\n").slice(0, -1);
  let headings: string[] = [];
  for (let i = above.length - 1; i >= 0 && isTableRow(above[i]!); i--) headings = rowCells(above[i]!);
  return { col: claim ? claimCell(claim, line, headings) : -1, cells: rowCells(line).length };
}

const GRAMMAR = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "by", "is", "was", "are", "be", "as", "it", "its", "and", "or", "for", "has", "had", "our", "we", "up", "per"]);
const NEGATIVE = /(?:^|[\s$€£(])[-−]\s?[$€£]?\d|[$€£]\s?\(\d|\(\s?(?!(?:19|20)\d\d\))[$€£]?\d[\d,.]*\)|\b(?:loss|negative|deficit|outflow)\b/i;

/** The small words that tell similar rows apart, such as the `B` of "Term Loan B" or the `net` of "net income". */
function smallWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w.,$€£])(?:[A-Za-z]\w*|\d)(?![\w%]|[.,]\d)/g)) {
    const word = m[0].toLowerCase();
    // "a loan" says nothing, "Loan A" does.
    if (GRAMMAR.has(word) && !(m[0] === "A" && m.index > 0)) continue;
    out.add(stemWord(word));
  }
  return out;
}

/** Tells apart lines that carry the same numbers and words: above zero for each small thing that agrees, below for what doesn't. */
function finePoints(claim: string, line: string, cells: string[] | null): number {
  const said = smallWords(claim);
  const own = smallWords(line);
  let points = [...said].filter((w) => own.has(w)).length;
  if (cells) {
    const label = cells.find((c) => /[A-Za-z]/.test(c)) ?? "";
    points -= [...smallWords(label)].filter((w) => !said.has(w)).length;
    const nums = claimNumbers(claim);
    const cell = cells.find((c) => nums.some((n) => sameNumber(n, c)));
    if (cell && NEGATIVE.test(claim) === /^(?:\(|[$€£]?\s*[-−])/.test(cell)) points += 1;
  }
  return points;
}

export type PassageMatch = {
  /** Where the words that carry the claim are, in order. */
  ranges: [number, number][];
  /** The strongest of them, for opening the file at it. Null when several rows fit equally well: no mark is better than a wrong one. */
  best: [number, number] | null;
  score: number;
};

/** The one or two sentences or table rows of a passage that a cited statement rests on, or null when none clearly does. */
export function matchPassage(passage: string, claimContext?: string | null): PassageMatch | null {
  const raw = passage || "";
  const claim = (claimContext || "").trim();
  if (!raw || claim.length < 6) return null;

  const claimNums = extractNumericSignals(claim);
  const numbers = claimNumbers(claim);
  const wordGroups = extractClaimWordGroups(claim);
  if (claimNums.strong.size === 0 && claimNums.years.size === 0 && wordGroups.length === 0) return null;

  const spans: { start: number; end: number; score: number; row: boolean; numbers: Set<string> }[] = [];
  let columns: string[] | null = null; // the headings of the table being read
  for (const [bStart, bEnd] of collectLogicalBlocks(raw)) {
    const field = JSON_FIELD.exec(raw.slice(bStart, bEnd));
    const line = lineAt(raw, bStart);
    const row = Boolean(field) || isTableRow(line);
    const cells = field ? [field[1]!] : row ? rowCells(line) : null;
    if (!row) columns = null;
    else if (!field && !columns) columns = cells;
    for (const [s0, s1] of row ? [[bStart, bEnd] as [number, number]] : splitBlockSentences(raw, bStart, bEnd)) {
      let start = s0;
      let end = s1;
      while (start < end && /\s/.test(raw[start]!)) start++;
      while (end > start && /\s/.test(raw[end - 1]!)) end--;
      if (end - start < 8) continue;

      const slice = raw.slice(start, end);
      const spanNums = extractNumericSignals(slice);
      let found = new Set([...claimNums.strong].filter((n) => spanNums.strong.has(n)));
      if (cells) {
        // A cell holds the bare number: its unit is in the heading above or in the sheet's format.
        const held = numbers.flatMap((n, i) => (cells.some((c) => sameNumber(n, c)) ? [`cell:${i}`] : []));
        if (held.length >= found.size) found = new Set(held);
      }
      const strongNumHits = found.size;
      let yearHits = 0;
      for (const y of claimNums.years) {
        if (spanNums.years.has(y)) yearHits++;
      }

      // In a table, the heading of the column says what the number is.
      const column = row && columns && strongNumHits > 0 ? columns[claimCell(claim, line, columns)] : "";
      const spanWords = tokenizeWords(column ? `${slice} ${column}` : slice);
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

      const score = strongNumHits * 4 + wordHits * 1.5 + Math.min(yearHits, 2) * 0.7 + finePoints(claim, slice, cells) * 0.01;
      spans.push({ start, end, score, row, numbers: found });
    }
  }

  if (!spans.length) return null;
  const top = spans.reduce((a, b) => (b.score > a.score ? b : a));
  if (top.score < 3.45) return null;
  if (top.row && spans.some((s) => s !== top && s.row && top.score - s.score < 0.005)) return { ranges: [], best: null, score: top.score };
  // A second place is marked only for a number of the statement that the first one doesn't have.
  const second = spans
    .filter((s) => s !== top && s.row === top.row && s.score >= top.score * 0.72 && [...s.numbers].some((n) => !top.numbers.has(n)))
    .reduce<(typeof spans)[number] | null>((a, b) => (a && a.score >= b.score ? a : b), null);
  const picked = (second ? [top, second] : [top]).sort((a, b) => a.start - b.start);
  return { ranges: picked.map((s) => [s.start, s.end]), best: [top.start, top.end], score: top.score };
}

/** A text cut at the given ranges, so each piece can be drawn marked or plain. */
export function segmentsOf(raw: string, ranges: [number, number][]): HighlightSeg[] {
  const out: HighlightSeg[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    if (start > cursor) out.push({ text: raw.slice(cursor, start), hit: false });
    out.push({ text: raw.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < raw.length) out.push({ text: raw.slice(cursor), hit: false });
  return out;
}
