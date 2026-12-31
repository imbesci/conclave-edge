import { extractNumericSignals, daysIn } from "@/lib/citations/passage/numbers";
import { finePoints } from "./fine-points";
import { headingOf } from "./table-cells";
import { claimNumbers, sameNumber } from "./claim-numbers";
import { tableRows, stackedRows } from "./table-rows";
import { splitBlockSentences, collectLogicalBlocks, JSON_FIELD } from "./sentences";
import { extractClaimWordGroups, tokenizeWords } from "./words";

export type PassageMatch = {
  ranges: [number, number][];
  best: [number, number] | null;
  score: number;
  weak: boolean;
};

type FindPassageSpansOptions = {
  raw: string;
  claim: string;
  claimNums: ReturnType<typeof extractNumericSignals>;
  numbers: ReturnType<typeof claimNumbers>;
  wordGroups: ReturnType<typeof extractClaimWordGroups>;
  days: Set<string>;
};

function findPassageSpans({ raw, claim, claimNums, numbers, wordGroups, days }: FindPassageSpansOptions) {
  const spans: {
    start: number;
    end: number;
    score: number;
    row: boolean;
    numbers: Set<string>;
    which: string;
  }[] = [];
  const rows = tableRows(raw);
  let columns: string[] | null = null;
  const blocks = collectLogicalBlocks(raw, rows).flatMap(
    (at): { at: [number, number]; cells: string[] | null; stacked?: boolean }[] => {
      const field = JSON_FIELD.exec(raw.slice(...at));
      const own = field ? [field[1]!] : (rows.get(raw.lastIndexOf("\n", at[0] - 1) + 1) ?? null);
      const stacked = own ? [] : stackedRows(raw, at);
      return stacked.length ? stacked.map((r) => ({ ...r, stacked: true })) : [{ at, cells: own }];
    },
  );
  for (const {
    at: [bStart, bEnd],
    cells,
    stacked,
  } of blocks) {
    const field = stacked || JSON_FIELD.test(raw.slice(bStart, bEnd));
    const row = cells !== null;
    const heads = row && !field && !columns;
    if (!row) columns = null;
    else if (heads) columns = cells;
    const amounts = cells?.filter((c) => !(heads && /^(?:19|20)\d\d$/.test(c))) ?? [];
    for (const [s0, s1] of row
      ? [[bStart, bEnd] as [number, number]]
      : splitBlockSentences(raw, bStart, bEnd)) {
      let start = s0;
      let end = s1;
      while (start < end && /\s/.test(raw[start]!)) start++;
      while (end > start && /\s/.test(raw[end - 1]!)) end--;
      if (end - start < 8) continue;

      const slice = raw.slice(start, end);
      const spanNums = extractNumericSignals(slice);
      let found = new Set([...claimNums.strong].filter((n) => spanNums.strong.has(n)));
      if (cells) {
        const held = numbers.flatMap((n, i) => (amounts.some((c) => sameNumber(n, c)) ? [`cell:${i}`] : []));
        if (held.length >= found.size) found = new Set(held);
      }
      if (days.size) for (const d of daysIn(slice)) if (days.has(d)) found.add(d);
      const strongNumHits = found.size;
      let yearHits = 0;
      for (const y of claimNums.years) {
        if (spanNums.years.has(y)) yearHits++;
      }

      const column = row && columns && strongNumHits > 0 ? headingOf(claim, cells, columns) : "";
      const spanWords = tokenizeWords(column ? `${slice} ${column}` : slice);
      let wordHits = 0;
      for (const g of wordGroups) {
        if (spanWords.stemmed.has(g.compound)) {
          wordHits += 1;
        } else if (g.parts.length >= 2 && g.parts.every((p) => spanWords.stemmed.has(p))) {
          wordHits += 1;
        }
      }

      const meetsEvidenceGate =
        (strongNumHits >= 1 && wordHits >= 1) ||
        strongNumHits >= 2 ||
        wordHits >= 3 ||
        (wordHits >= 2 && yearHits >= 1) ||
        (wordGroups.length > 0 &&
          wordGroups.length <= 2 &&
          wordHits === wordGroups.length &&
          strongNumHits + yearHits >= 1);

      if (!meetsEvidenceGate) continue;

      const score =
        strongNumHits * 4 +
        wordHits * 1.5 +
        Math.min(yearHits, 2) * 0.7 +
        finePoints(claim, slice, cells) * 0.01;
      spans.push({
        start,
        end,
        score,
        row,
        numbers: found,
        which: [...spanNums.years, ...(slice.match(/\b[A-Z0-9]\b/g) ?? [])].sort().join(),
      });
    }
  }
  return spans;
}

export function matchPassage(passage: string, claimContext?: string | null): PassageMatch | null {
  const raw = passage || "";
  const claim = (claimContext || "").trim();
  if (!raw || claim.length < 6) return null;

  const claimNums = extractNumericSignals(claim);
  const numbers = claimNumbers(claim);
  const wordGroups = extractClaimWordGroups(claim);
  const days = claimNums.strong.size ? new Set<string>() : daysIn(claim);
  if (claimNums.strong.size === 0 && claimNums.years.size === 0 && wordGroups.length === 0) return null;

  const spans = findPassageSpans({ raw, claim, claimNums, numbers, wordGroups, days });

  if (!spans.length) return null;
  const top = spans.reduce((a, b) => (b.score > a.score ? b : a));
  if (top.score < 3.45) return null;
  const weak = claimNums.strong.size > 0 && top.numbers.size === 0;
  const same = (s: (typeof spans)[number]) => raw.slice(s.start, s.end) === raw.slice(top.start, top.end);
  const rival = (s: (typeof spans)[number]) =>
    s !== top &&
    !same(s) &&
    s.row === top.row &&
    top.score - s.score < 0.005 &&
    [...s.numbers].every((n) => top.numbers.has(n)) &&
    (s.row || s.which !== top.which);
  if (spans.some(rival)) return { ranges: [], best: null, score: top.score, weak };
  const second = spans
    .filter(
      (s) =>
        s !== top &&
        s.row === top.row &&
        s.score >= top.score * 0.72 &&
        [...s.numbers].some((n) => !top.numbers.has(n)),
    )
    .reduce<(typeof spans)[number] | null>((a, b) => (a && a.score >= b.score ? a : b), null);
  const picked = (second ? [top, second] : [top]).sort((a, b) => a.start - b.start);
  return { ranges: picked.map((s) => [s.start, s.end]), best: [top.start, top.end], score: top.score, weak };
}
