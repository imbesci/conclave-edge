import { claimNumbers, sameNumber } from "@/lib/citations/passage/claim-numbers";
import { normalizeNum } from "@/lib/citations/passage/numbers";
import { stemWord } from "@/lib/citations/passage/words";

const GRAMMAR = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "by",
  "is",
  "was",
  "are",
  "be",
  "as",
  "it",
  "its",
  "and",
  "or",
  "for",
  "has",
  "had",
  "our",
  "we",
  "up",
  "per",
]);
const NEGATIVE =
  /(?:^|[\s$€£(])[-−]\s?[$€£]?\d|[$€£]\s?\(\d|\(\s?(?!(?:19|20)\d\d\))[$€£]?\d[\d,.]*\)|\b(?:loss|negative|deficit|outflow)\b/i;
function smallWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w.,$€£])(?:[A-Za-z]\w*|\d[\d,]{0,24}(?:\.\d+)?%?)(?![\w%]|[.,]\d)/g)) {
    const word = /^\d/.test(m[0])
      ? normalizeNum(m[0].replace("%", "")) + (m[0].endsWith("%") ? "%" : "")
      : m[0].toLowerCase();
    if (GRAMMAR.has(word) && !(m[0] === "A" && m.index > 0)) continue;
    out.add(stemWord(word));
  }
  return out;
}

export function finePoints(claim: string, line: string, cells: string[] | null): number {
  const said = smallWords(claim);
  const has = (all: Set<string>, w: string) =>
    all.has(w) ||
    (/^[a-z]{3,}$/.test(w) && [...all].some((o) => o.length >= 3 && (o.startsWith(w) || w.startsWith(o))));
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
