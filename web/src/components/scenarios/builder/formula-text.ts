/** A calculator formula as text: the names it reads, renaming one of them, and what to offer while someone types. */

/** `name`: something the calculator may define. `fn`: a function or a word of the language. `fixed`: quoted text or a number. */
export type FormulaPiece = { text: string; name?: string; fn?: boolean; fixed?: boolean };
export type NamedKind = "input" | "table" | "step";
export type Named = { name: string; label: string; kind: NamedKind; value?: string };
export type Suggestion = { insert: string; label: string; hint: string; kind: NamedKind | "function" };

/** Every function of the language, with the words shown beside it in the list. */
export const FUNCTIONS: Record<string, string> = {
  if: "if(test, then, otherwise)",
  min: "lowest of",
  max: "highest of",
  sum: "total of",
  avg: "average of",
  abs: "size of, ignoring the sign",
  round: "round(x, places)",
  floor: "rounded down",
  ceil: "rounded up",
  sqrt: "square root of",
  pow: "pow(x, power)",
  exp: "e to the power of",
  ln: "natural log of",
  lookup: "lookup(table, key)",
  prev: "prev(step, start): last period's value",
  first: "first period's value",
  last: "last period's value",
  at: "at(step, period)",
  npv: "npv(rate, cash flows)",
  irr: "return of the cash flows",
  xirr: "xirr(cash flows, dates)",
  pmt: "pmt(rate, payments, borrowed)",
  pv: "pv(rate, payments, each payment)",
  fv: "fv(rate, payments, each payment)",
  and: "all are true",
  or: "any is true",
  not: "is not true",
  date: "date(year, month, day)",
  year: "year of",
  month: "month of",
  day: "day of the month of",
  edate: "edate(date, months)",
  yearfrac: "yearfrac(from, to)",
};
// The words nothing can be called. Any other function name is only a function when a bracket follows it, so a
// calculator can have an input called `year` beside the function `year(…)`.
const KEYWORDS = new Set(["and", "or", "not", "true", "false", "if", "prev", "period", "periods"]);
/** A word a new name should stay clear of: a keyword, or a function it would be confused with. */
export const isReserved = (word: string): boolean => KEYWORDS.has(word.toLowerCase()) || word.toLowerCase() in FUNCTIONS;

// Text in quotes, a number with its unit, or a word. Everything between them is copied as it is.
const PIECE = /"[^"]*"|'[^']*'|“[^”]*”|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*%|\s?bps\b)?|[A-Za-z_][A-Za-z0-9_]*/g;
const WORD = /^[A-Za-z_]/;

/** The formula cut into pieces. A piece with `name` is something the calculator may define. */
export function formulaPieces(formula: string): FormulaPiece[] {
  const out: FormulaPiece[] = [];
  let at = 0;
  for (const m of formula.matchAll(PIECE)) {
    if (m.index > at) out.push({ text: formula.slice(at, m.index) });
    at = m.index + m[0].length;
    const low = m[0].toLowerCase();
    if (!WORD.test(m[0])) out.push({ text: m[0], fixed: true });
    else if (KEYWORDS.has(low) || (low in FUNCTIONS && /^\s*\(/.test(formula.slice(at)))) out.push({ text: m[0], fn: true });
    else out.push({ text: m[0], name: low });
  }
  if (at < formula.length) out.push({ text: formula.slice(at) });
  return out;
}

/** The names a formula reads, each once, in the order they appear. */
export const namesUsed = (formula: string): string[] => [
  ...new Set(formulaPieces(formula).flatMap((p) => (p.name ? [p.name] : []))),
];

export const renameInFormula = (formula: string, from: string, to: string): string =>
  formulaPieces(formula).map((p) => (p.name === from ? to : p.text)).join("");

const SIGNS: [RegExp, string][] = [[/<=/g, "≤"], [/>=/g, "≥"], [/!=|<>/g, "≠"], [/\*\*/g, "^"], [/\*/g, "×"], [/\//g, "÷"], [/-/g, "−"]];

/** Operators the way people write them by hand. */
export const prettySigns = (text: string): string => SIGNS.reduce((t, [from, to]) => t.replace(from, to), text);

/** The word the caret sits at the end of, if any. */
export function wordAt(text: string, caret: number): { start: number; word: string } | null {
  const m = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, caret));
  if (!m || /[A-Za-z0-9_]/.test(text[caret] ?? "")) return null;
  // Part of a number, such as the "bp" of 25bp or the "e" of 1e5.
  if (/[\d.]/.test(text[m.index - 1] ?? "")) return null;
  // Inside quotes that are still open, it is text.
  let quote = "";
  for (const ch of text.slice(0, m.index)) {
    if (quote) quote = ch === quote ? "" : quote;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "“") quote = "”";
  }
  return quote ? null : { start: m.index, word: m[0] };
}

/** What could be meant by the letters typed so far: the calculator's own names first, then functions. */
export function suggest(word: string, names: Named[], limit = 7): Suggestion[] {
  const w = word.toLowerCase();
  const rank = (n: Named) => {
    const label = n.label.toLowerCase();
    if (n.name.startsWith(w) || label.startsWith(w)) return 0;
    if (label.split(/\s+/).some((part) => part.startsWith(w))) return 1;
    return n.name.includes(w) || label.includes(w) ? 2 : -1;
  };
  const own = names
    .map((n) => ({ n, r: rank(n) }))
    .filter((x) => x.r >= 0 && x.n.name !== w)
    .sort((a, b) => a.r - b.r)
    .map(({ n }): Suggestion => ({ insert: n.name, label: n.label, hint: n.value ? `${n.kind} · ${n.value}` : n.kind, kind: n.kind }));
  const fns = Object.entries(FUNCTIONS)
    .filter(([name]) => name.startsWith(w))
    .map(([name, hint]): Suggestion => ({ insert: `${name}(`, label: name, hint, kind: "function" }));
  return [...own, ...fns].slice(0, limit);
}
