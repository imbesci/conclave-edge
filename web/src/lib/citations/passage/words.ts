import { STOPWORDS } from "@/lib/citations/passage/word-lists";

export function stemWord(w: string): string {
  if (w.length >= 6 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length >= 6 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length >= 5 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length >= 5 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length >= 5 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
type WordGroup = {
  compound: string;
  parts: string[];
};

export function tokenizeWords(text: string): { exact: Set<string>; stemmed: Set<string> } {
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
const SHORT_FOR: Record<string, string[]> = Object.fromEntries(
  Object.entries({
    capex: "capital expenditures",
    opex: "operating expenses",
    eps: "earnings share",
    fcf: "free cash flow",
  }).map(([short, long]) => [short, long.split(" ").map(stemWord)]),
);

export function extractClaimWordGroups(claim: string): WordGroup[] {
  const groups: WordGroup[] = [];
  const seen = new Set<string>();
  for (const m of claim.matchAll(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/gi)) {
    const tok = m[0].toLowerCase();
    const measure = /^[A-Z]{3}$/.test(m[0]) && !/^(?:USD|EUR|GBP|THE|AND|FOR)$/.test(m[0]);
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
