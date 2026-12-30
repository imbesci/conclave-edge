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

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAYS = [
  new RegExp(`(\\b${MONTH}\\s+)(\\d{1,2}(?:st|nd|rd|th)?)(?![\\d%]|[.,]\\d|\\s*(?:x|bps|million|billion|thousand|percent)\\b)`, "gi"),
  new RegExp(`()\\b(\\d{1,2}(?:st|nd|rd|th)?)(?=\\s+${MONTH}(?:\\s|,|$))`, "gi"),
  /(\b(?:19|20)\d\d)(-\d\d-\d\d)\b/g,
  /()\b(\d{1,2}\/\d{1,2}\/)(?=\d{2}(?:\d{2})?\b)/g,
];

/** The text with the day of each date blanked, so that the 31 of "December 31, 2025" is not taken for a figure. */
const withoutDays = (text: string) => DAYS.reduce((s, re) => s.replace(re, (_, lead: string, day: string) => lead + " ".repeat(day.length)), text);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The days a text names, such as `day:12-17`, however they are written. */
function daysIn(text: string): Set<string> {
  const out = new Set<string>();
  const add = (month: string, day: string) => out.add(`day:${/\d/.test(month) ? Number(month) : MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1}-${parseInt(day, 10)}`);
  for (const m of text.matchAll(DAYS[0]!)) add(m[1]!.trim(), m[2]!);
  for (const m of text.matchAll(DAYS[1]!)) add(text.slice(m.index + m[0].length).trim(), m[2]!);
  for (const m of text.matchAll(DAYS[2]!)) add(m[2]!.slice(1, 3), m[2]!.slice(4));
  return out;
}

const ORDINALS = ["first", "second", "third", "fourth"];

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

function extractNumericSignals(written: string): NumericSignals {
  const text = withoutDays(written);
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
  for (const m of text.matchAll(/(?:[$€£]\s*)?(?<![A-Za-z]'?|[A-Za-z][\d,]{0,24})(\d[\d,]{0,24}(?:\.\d+)?)/g)) {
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
  for (const m of text.matchAll(/\b(?:fy|cy)\s?['’]?(?:20)?(\d\d)(?!\d)/gi)) years.add(`yr:20${m[1]}`);
  for (const m of text.matchAll(/\b(?:h([12])|([12])h)(?=\b|\d)/gi)) years.add(`h:${m[1] ?? m[2]}`);
  for (const m of text.toLowerCase().matchAll(/\b(first|second|third|fourth)[\s-]+(?:fiscal\s+)?(quarter|half)\b/g)) {
    years.add(`${m[2]![0]}:${ORDINALS.indexOf(m[1]!) + 1}`);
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

/** What people write in short and filings write out. */
const SHORT_FOR: Record<string, string[]> = Object.fromEntries(
  Object.entries({ capex: "capital expenditures", opex: "operating expenses", eps: "earnings share", fcf: "free cash flow" })
    .map(([short, long]) => [short, long.split(" ").map(stemWord)]),
);

function extractClaimWordGroups(claim: string): WordGroup[] {
  const groups: WordGroup[] = [];
  const seen = new Set<string>();
  for (const m of claim.matchAll(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/gi)) {
    const tok = m[0].toLowerCase();
    const measure = /^[A-Z]{3}$/.test(m[0]) && !/^(?:USD|EUR|GBP|THE|AND|FOR)$/.test(m[0]); // EPS, LTV
    if ((tok.length < 4 && !measure) || STOPWORDS.has(tok)) continue;
    const stem = stemWord(tok);
    if (seen.has(stem)) continue;
    seen.add(stem);
    const parts = tok.includes("-")
      ? tok
          .split("-")
          .filter((p) => p.length >= 4 && !STOPWORDS.has(p))
          .map(stemWord)
      : [];
    groups.push({ compound: stem, parts: SHORT_FOR[tok] ?? parts });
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

const FIGURE = /^(?:[$€£¥([+–−-]*\d[\d.,]*(?:%|x|bps|[kmb]n?)?[)\]%x*†‡]*|[$€£¥]?[-–—−]+|n\/?[am]\.?|nmf?|nil|[a-z]{1,7}\+\d+)$/i;
const PERIOD = new RegExp(`^(?:(?:fy|cy|q[1-4]|h[12]|[1-4]q|[12]h)['’]?(?:\\d\\d){0,2}[aefbp]?|(?:19|20)\\d\\d[aefbp]?|ltm|ttm|ytd|ntm|${MONTH})$`, "i");
const PERIOD_START = /^(?:q[1-4]|h[12]|fy|cy)$/i;
const SIGN = /^[$€£¥(]+$/;
const CLOSE = /^(?:[)%x*]+|bps)$/i;
/** What a sentence can end a line with before a figure on the next, but a row's label can't. */
const OPEN_ENDED = /(?:^|\s)(?:was|were|is|are|of|to|from|at|in|by|and|or|the|a|an|than|about|approximately|with|on|for|over|under|between|reached|totaled|totalled|versus|vs\.?)$/; // small letters only: "Term Loan A" is a name

type FigureRow = { cells: string[]; sure: boolean };

/**
 * The cells of a line that a PDF table gives, where only spaces stand between them: a name and then figures, such as
 * `Net income 142.2 118.9`. Not `sure` with a single figure, as a line of a sentence can end in one.
 */
function figureRow(line: string): FigureRow | null {
  const text = line.trim();
  if (!text || text.length > 400 || !/\d/.test(text) || /[;:]$|[a-z)]\.$/i.test(text)) return null;
  const cells: { text: string; figure: boolean }[] = [];
  const words = [...text.matchAll(/\S+/g)];
  let sign = "";
  let end = 0;
  for (const m of words) {
    const w = m[0];
    const gap = m.index - end;
    end = m.index + w.length;
    const last = cells[cells.length - 1];
    if (SIGN.test(w)) sign += w;
    else if (CLOSE.test(w) && last?.figure) last.text += w;
    else if (sign || FIGURE.test(w) || PERIOD.test(w)) {
      // "June 30, 2031" is one cell.
      if (last?.figure && gap < 2 && !sign && PERIOD_START.test(last.text) && /^(?:19|20)\d\d[aefbp]?$/i.test(w) && !PERIOD_START.test(cells[cells.length - 2]?.text ?? "")) last.text += ` ${w}`; // "Q4 2026"
      else if (last?.figure && gap < 2 && !sign && /[a-z]\.?(?: \d{1,2},?)?$/i.test(last.text) && new RegExp(`^${MONTH}`, "i").test(last.text)) last.text += ` ${w}`;
      else cells.push({ text: sign + w, figure: true });
      sign = "";
    } else if (last && !last.figure && gap < 2) last.text += ` ${w}`;
    else cells.push({ text: w, figure: false });
  }
  let trailing = 0;
  while (trailing < cells.length && cells[cells.length - 1 - trailing]!.figure) trailing++;
  if (!trailing) return null;
  const label = cells.slice(0, cells.length - trailing).map((c) => c.text).join(" ");
  if (label.split(" ").length > 14 || /[a-z)][.;!?] |[A-Za-z]{4,}[.;!?] [A-Z]/.test(label) || OPEN_ENDED.test(label)) return null;
  const wide = /\S\s{2,}[^a-z\s]/i.test(text);
  if (trailing < 2 && !wide && (!/^[A-Z(]/.test(label) || new RegExp(`^(?:${PERIOD.source.slice(1, -1)})`, "i").test(cells[cells.length - 1]!.text))) return null;
  return { cells: cells.map((c) => c.text), sure: trailing >= 2 || wide };
}

/** The table rows of a text, by where their lines start, each with its cells. */
function tableRows(raw: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const loose: { at: number; row: FigureRow | null }[] = [];
  let at = 0;
  for (const line of raw.slice(0, MAX_PASSAGE_SCAN_CHARS).split("\n")) {
    if (isTableRow(line)) out.set(at, rowCells(line));
    else if (line.trim()) loose.push({ at, row: figureRow(line) });
    at += line.length + 1;
  }
  // One figure after a name is a row when the line above or below is one too.
  loose.forEach(({ at: from, row }, i) => {
    if (row && (row.sure || loose[i - 1]?.row || loose[i + 1]?.row)) out.set(from, row.cells);
  });
  return out;
}

/** `"ltv": 0.65,` as one line of a JSON file, with its value. */
const JSON_FIELD = /^"[^"]+"\s*:\s*"?([^",{}[\]]+)"?,?$/;

/** Collect paragraph blocks preserving exact offsets while unwrapping soft PDF line breaks. A table row stands alone. */
function collectLogicalBlocks(raw: string, rows: Map<number, string[]>): Array<[number, number]> {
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
        rows.has(lineStart) ||
        prevIsRow ||
        (prevEndsSentence && rows.has(nl + 1)) || // the headings above a table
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
      prevIsRow = rows.has(lineStart);
    }

    if (nl >= limit) break;
    lineStart = nl + 1;
  }

  if (curStart >= 0) blocks.push([curStart, curEnd]);
  return blocks;
}

/** The rows of a table that has each cell on a line of its own, as slides give it: a name and the figures under it. */
function stackedRows(raw: string, [from, to]: [number, number]): { at: [number, number]; cells: string[] }[] {
  const lines = [...raw.slice(from, to).matchAll(/[^\n]+/g)].map((m) => ({ at: from + m.index, text: m[0].trim(), end: from + m.index + m[0].length }));
  const out: { at: [number, number]; cells: string[] }[] = [];
  for (let i = 1; i < lines.length; i++) {
    let end = i;
    while (end < lines.length && FIGURE.test(lines[end]!.text)) end++;
    if (end - i > 1) out.push({ at: [lines[i - 1]!.at, lines[end - 1]!.end], cells: lines.slice(i - 1, end).map((l) => l.text) });
    if (end > i) i = end;
  }
  return out;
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
  for (const m of withoutDays(claim).matchAll(re)) {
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
  return cellOf(claim, rowCells(line), headings);
}

function cellOf(claim: string, cells: string[], headings: string[]): number {
  const nums = claimNumbers(claim);
  const hits = cells.flatMap((c, i) => (nums.some((n) => sameNumber(n, c)) ? [{ i, score: headingScore(claim, headings[i] ?? "") }] : []));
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

/** The heading over the cell that holds the claim's number. Without bars a blank cell leaves no trace, so columns are counted from the right. */
function headingOf(claim: string, cells: string[], columns: string[]): string {
  const shift = columns.length - cells.length;
  return columns[cellOf(claim, cells, cells.map((_, i) => columns[i + shift] ?? "")) + shift] ?? "";
}

const GRAMMAR = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "by", "is", "was", "are", "be", "as", "it", "its", "and", "or", "for", "has", "had", "our", "we", "up", "per"]);
const NEGATIVE = /(?:^|[\s$€£(])[-−]\s?[$€£]?\d|[$€£]\s?\(\d|\(\s?(?!(?:19|20)\d\d\))[$€£]?\d[\d,.]*\)|\b(?:loss|negative|deficit|outflow)\b/i;

/** The small words that tell similar rows apart, such as the `B` of "Term Loan B" or the `net` of "net income". */
function smallWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w.,$€£])(?:[A-Za-z]\w*|\d[\d,]{0,24}(?:\.\d+)?%?)(?![\w%]|[.,]\d)/g)) {
    const word = /^\d/.test(m[0]) ? normalizeNum(m[0].replace("%", "")) + (m[0].endsWith("%") ? "%" : "") : m[0].toLowerCase();
    // "a loan" says nothing, "Loan A" does.
    if (GRAMMAR.has(word) && !(m[0] === "A" && m.index > 0)) continue;
    out.add(stemWord(word));
  }
  return out;
}

/** Tells apart lines that carry the same numbers and words: above zero for each small thing that agrees, below for what doesn't. */
function finePoints(claim: string, line: string, cells: string[] | null): number {
  const said = smallWords(claim);
  // "Adj." stands for "adjusted".
  const has = (all: Set<string>, w: string) => all.has(w) || (/^[a-z]{3,}$/.test(w) && [...all].some((o) => o.length >= 3 && (o.startsWith(w) || w.startsWith(o))));
  const own = smallWords(line);
  let points = [...said].filter((w) => has(own, w)).length;
  if (cells) {
    const label = cells.find((c) => /[A-Za-z]/.test(c)) ?? "";
    points -= [...smallWords(label)].filter((w) => !has(said, w)).length;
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
  /** The statement has figures and these words have none of them, so another passage may well fit better. */
  weak: boolean;
};

/** The one or two sentences or table rows of a passage that a cited statement rests on, or null when none clearly does. */
export function matchPassage(passage: string, claimContext?: string | null): PassageMatch | null {
  const raw = passage || "";
  const claim = (claimContext || "").trim();
  if (!raw || claim.length < 6) return null;

  const claimNums = extractNumericSignals(claim);
  const numbers = claimNumbers(claim);
  const wordGroups = extractClaimWordGroups(claim);
  // A date is what a statement is about only when it has no figure: tables have dates over all their columns.
  const days = claimNums.strong.size ? new Set<string>() : daysIn(claim);
  if (claimNums.strong.size === 0 && claimNums.years.size === 0 && wordGroups.length === 0) return null;

  const spans: { start: number; end: number; score: number; row: boolean; numbers: Set<string>; which: string }[] = [];
  const rows = tableRows(raw);
  let columns: string[] | null = null; // the headings of the table being read
  const blocks = collectLogicalBlocks(raw, rows).flatMap((at): { at: [number, number]; cells: string[] | null; stacked?: boolean }[] => {
    const field = JSON_FIELD.exec(raw.slice(...at));
    const own = field ? [field[1]!] : (rows.get(raw.lastIndexOf("\n", at[0] - 1) + 1) ?? null);
    const stacked = own ? [] : stackedRows(raw, at);
    return stacked.length ? stacked.map((r) => ({ ...r, stacked: true })) : [{ at, cells: own }];
  });
  for (const { at: [bStart, bEnd], cells, stacked } of blocks) {
    const field = stacked || JSON_FIELD.test(raw.slice(bStart, bEnd));
    const row = cells !== null;
    const heads = row && !field && !columns; // the first row of a table names its columns
    if (!row) columns = null;
    else if (heads) columns = cells;
    // The years over the columns are not amounts, though 2024 is close to $2.0 billion in millions.
    const amounts = cells?.filter((c) => !(heads && /^(?:19|20)\d\d$/.test(c))) ?? [];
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
        const held = numbers.flatMap((n, i) => (amounts.some((c) => sameNumber(n, c)) ? [`cell:${i}`] : []));
        if (held.length >= found.size) found = new Set(held);
      }
      if (days.size) for (const d of daysIn(slice)) if (days.has(d)) found.add(d);
      const strongNumHits = found.size;
      let yearHits = 0;
      for (const y of claimNums.years) {
        if (spanNums.years.has(y)) yearHits++;
      }

      // In a table, the heading of the column says what the number is.
      const column = row && columns && strongNumHits > 0 ? headingOf(claim, cells, columns) : "";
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
      spans.push({ start, end, score, row, numbers: found, which: [...spanNums.years, ...slice.match(/\b[A-Z0-9]\b/g) ?? []].sort().join() });
    }
  }

  if (!spans.length) return null;
  const top = spans.reduce((a, b) => (b.score > a.score ? b : a));
  if (top.score < 3.45) return null;
  const weak = claimNums.strong.size > 0 && top.numbers.size === 0;
  // Another place fits as well: a row with the same number, or a sentence about another period or another of a kind.
  const same = (s: (typeof spans)[number]) => raw.slice(s.start, s.end) === raw.slice(top.start, top.end); // passages overlap
  const rival = (s: (typeof spans)[number]) =>
    s !== top && !same(s) && s.row === top.row && top.score - s.score < 0.005 && [...s.numbers].every((n) => top.numbers.has(n)) && (s.row || s.which !== top.which);
  if (spans.some(rival)) return { ranges: [], best: null, score: top.score, weak };
  // A second place is marked only for a number of the statement that the first one doesn't have.
  const second = spans
    .filter((s) => s !== top && s.row === top.row && s.score >= top.score * 0.72 && [...s.numbers].some((n) => !top.numbers.has(n)))
    .reduce<(typeof spans)[number] | null>((a, b) => (a && a.score >= b.score ? a : b), null);
  const picked = (second ? [top, second] : [top]).sort((a, b) => a.start - b.start);
  return { ranges: picked.map((s) => [s.start, s.end]), best: [top.start, top.end], score: top.score, weak };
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
