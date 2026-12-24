/** The value filter above a review grid: "> £50m", "<= 4.5x", "> 1/6/2028", "Yes", "not stated". */
import type { GridCellBrief, GridColumn } from "./grids";

export type ValueFilter = {
  test: (cell: GridCellBrief | undefined) => boolean;
  /** Set when a comparison was typed that can't be read. Nothing is hidden then: a wrong guess would drop files silently. */
  problem: string;
};

const SIZES: Record<string, number> = {
  k: 1e3, thousand: 1e3, thousands: 1e3, "000": 1e3, "000s": 1e3,
  m: 1e6, mm: 1e6, mn: 1e6, mln: 1e6, million: 1e6, millions: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9,
  t: 1e12, tn: 1e12, trillion: 1e12, trillions: 1e12,
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Split "$m" / "USD millions" / "%" / "bps" / "x" into what kind of figure it is and how big one unit is. */
function unitOf(raw: string): { kind: "amount" | "percent"; size: number } {
  const u = raw.trim().toLowerCase();
  if (/^(%|percent|pct)$/.test(u)) return { kind: "percent", size: 1 };
  if (/^(bps?|basis points?)$/.test(u)) return { kind: "percent", size: 0.01 };
  const word = u.replace(/[$€£¥'’.,]/g, " ").split(/\s+/).find((w) => w in SIZES);
  return { kind: "amount", size: word ? SIZES[word]! : 1 };
}

/** The figure typed after ">" or "<", in the unit of the column. A bare number is already in that unit. */
export function filterNumber(text: string, columnUnit: string): number | null {
  const m = /^\(?\s*(?:[a-z]{3}\s+)?([-+−]?)\s*[$€£¥]?\s*([-+−]?)\s*(\d[\d, ]*(?:\.\d+)?|\.\d+)\s*([a-z%]*(?: points?)?)\s*\)?$/i.exec(text.trim());
  if (!m) return null;
  const n = Number(m[3]!.replace(/[, ]/g, ""));
  if (!Number.isFinite(n)) return null;
  const value = /[-−]/.test(m[1]! + m[2]!) || /^\(.*\)$/.test(text.trim()) ? -n : n;
  const suffix = m[4]!.toLowerCase();
  if (!suffix || suffix === "x") return value;
  const typed = unitOf(suffix);
  const column = unitOf(columnUnit);
  if (typed.kind === "amount" && !(suffix in SIZES)) return null;
  // "> 5%" on a column without a unit: the number as written.
  if (typed.kind !== column.kind) return columnUnit.trim() === "" && typed.kind === "percent" ? value : null;
  return Number(((value * typed.size) / column.size).toPrecision(12));
}

const pad = (n: number) => String(n).padStart(2, "0");

function realDate(y: number, m: number, d: number): string | null {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** A typed date as YYYY-MM-DD, YYYY-MM or YYYY. 1/6/2028 is read the way dates are written where the reader is. */
export function filterDate(text: string, monthFirst: boolean): string | null {
  const t = text.trim().toLowerCase().replace(/,/g, " ").replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/\s+/g, " ");
  let m = /^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$/.exec(t);
  if (m) {
    if (!m[2]) return m[1]!;
    const month = Number(m[2]);
    if (month < 1 || month > 12) return null;
    return m[3] ? realDate(Number(m[1]), month, Number(m[3])) : `${m[1]}-${pad(month)}`;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const first = monthFirst ? realDate(y, a, b) : realDate(y, b, a);
    return first ?? (monthFirst ? realDate(y, b, a) : realDate(y, a, b));
  }
  const month = (w: string) => MONTHS.findIndex((x) => w.startsWith(x)) + 1;
  m = /^(?:(\d{1,2}) )?([a-z]{3,9})\.? (?:(\d{1,2}) )?(\d{4})$/.exec(t);
  if (m && month(m[2]!)) {
    const day = m[1] ?? m[3];
    return day ? realDate(Number(m[4]), month(m[2]!), Number(day)) : `${m[4]}-${pad(month(m[2]!))}`;
  }
  return null;
}

/** First and last day a date can mean: a file may say only "2028" or "June 2028". */
function span(date: string): [string, string] {
  if (date.length === 4) return [`${date}-01-01`, `${date}-12-31`];
  if (date.length === 7) return [`${date}-01`, `${date}-31`];
  return [date.slice(0, 10), date.slice(0, 10)];
}

function dateOrderIsMonthFirst(): boolean {
  const parts = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date());
  return parts.findIndex((p) => p.type === "month") < parts.findIndex((p) => p.type === "day");
}

const everything = () => true;

export function valueFilter(expr: string, col: Pick<GridColumn, "answer_type" | "unit">, monthFirst = dateOrderIsMonthFirst()): ValueFilter {
  const q = expr.trim();
  const low = q.toLowerCase();
  if (!q || /^[<>]=?$/.test(q)) return { test: everything, problem: "" };
  if (low === "not stated" || low === "none") return { test: (c) => c?.stated === false, problem: "" };

  const cmp = /^([<>]=?|=)\s*(.+)$/.exec(q);
  if (cmp && col.answer_type === "number") {
    const rhs = filterNumber(cmp[2]!, col.unit ?? "");
    if (rhs === null) return { test: everything, problem: `“${cmp[2]}” isn't a figure this column can be compared with.` };
    const op = cmp[1]!;
    return {
      problem: "",
      test: (c) => {
        if (!c?.stated || typeof c.value !== "number") return false;
        if (op === ">") return c.value > rhs;
        if (op === ">=") return c.value >= rhs;
        if (op === "<") return c.value < rhs;
        if (op === "<=") return c.value <= rhs;
        return c.value === rhs;
      },
    };
  }
  if (cmp && col.answer_type === "date") {
    const rhs = filterDate(cmp[2]!, monthFirst);
    if (rhs === null) return { test: everything, problem: `“${cmp[2]}” isn't a date. Try 2028-06-01 or 1 June 2028.` };
    const [from, to] = span(rhs);
    const op = cmp[1]!;
    return {
      problem: "",
      test: (c) => {
        if (!c?.stated || typeof c.value !== "string") return false;
        const [start, end] = span(c.value);
        if (op === ">") return start > to;
        if (op === ">=") return start >= from;
        if (op === "<") return end < from;
        if (op === "<=") return end <= to;
        return start <= to && end >= from;
      },
    };
  }
  return { problem: "", test: (c) => Boolean(c) && `${c!.text ?? ""} ${c!.flag_reason ?? ""}`.toLowerCase().includes(low) };
}
