export type FormulaPiece = { text: string; name?: string; fn?: boolean; fixed?: boolean };
export type NamedKind = "input" | "table" | "step";
export type Named = { name: string; label: string; kind: NamedKind; value?: string };
export type Suggestion = { insert: string; label: string; hint: string; kind: NamedKind | "function" };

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
const KEYWORDS = new Set(["and", "or", "not", "true", "false", "if", "prev", "period", "periods"]);
export const isReserved = (word: string): boolean =>
  KEYWORDS.has(word.toLowerCase()) || word.toLowerCase() in FUNCTIONS;

const PIECE =
  /"[^"]*"|'[^']*'|“[^”]*”|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*%|\s?bps\b)?|[A-Za-z_][A-Za-z0-9_]*/g;
const WORD = /^[A-Za-z_]/;

export function formulaPieces(formula: string): FormulaPiece[] {
  const out: FormulaPiece[] = [];
  let at = 0;
  for (const m of formula.matchAll(PIECE)) {
    if (m.index > at) out.push({ text: formula.slice(at, m.index) });
    at = m.index + m[0].length;
    const low = m[0].toLowerCase();
    if (!WORD.test(m[0])) out.push({ text: m[0], fixed: true });
    else if (KEYWORDS.has(low) || (low in FUNCTIONS && /^\s*\(/.test(formula.slice(at))))
      out.push({ text: m[0], fn: true });
    else out.push({ text: m[0], name: low });
  }
  if (at < formula.length) out.push({ text: formula.slice(at) });
  return out;
}

export const namesUsed = (formula: string): string[] => [
  ...new Set(formulaPieces(formula).flatMap((p) => (p.name ? [p.name] : []))),
];

export const renameInFormula = (formula: string, from: string, to: string): string =>
  formulaPieces(formula)
    .map((p) => (p.name === from ? to : p.text))
    .join("");

const SIGNS: [RegExp, string][] = [
  [/<=/g, "≤"],
  [/>=/g, "≥"],
  [/!=|<>/g, "≠"],
  [/\*\*/g, "^"],
  [/\*/g, "×"],
  [/\//g, "÷"],
  [/-/g, "−"],
];

export const prettySigns = (text: string): string =>
  SIGNS.reduce((t, [from, to]) => t.replace(from, to), text);

export function wordAt(text: string, caret: number): { start: number; word: string } | null {
  const m = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, caret));
  if (!m || /[A-Za-z0-9_]/.test(text[caret] ?? "")) return null;
  if (/[\d.]/.test(text[m.index - 1] ?? "")) return null;
  let quote = "";
  for (const ch of text.slice(0, m.index)) {
    if (quote) quote = ch === quote ? "" : quote;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "“") quote = "”";
  }
  return quote ? null : { start: m.index, word: m[0] };
}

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
    .map(({ n }): Suggestion => ({
      insert: n.name,
      label: n.label,
      hint: n.value ? `${n.kind} · ${n.value}` : n.kind,
      kind: n.kind,
    }));
  const fns = Object.entries(FUNCTIONS)
    .filter(([name]) => name.startsWith(w))
    .map(([name, hint]): Suggestion => ({ insert: `${name}(`, label: name, hint, kind: "function" }));
  return [...own, ...fns].slice(0, limit);
}
