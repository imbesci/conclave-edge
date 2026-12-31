export const SCALE_MULT: Record<string, number> = {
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
export function normalizeNum(raw: string): string {
  const cleaned = raw.replace(/,/g, "");
  if (!cleaned.includes(".")) return cleaned;
  return cleaned.replace(/\.?0+$/, "");
}
export const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAYS = [
  new RegExp(
    `(\\b${MONTH}\\s+)(\\d{1,2}(?:st|nd|rd|th)?)(?![\\d%]|[.,]\\d|\\s*(?:x|bps|million|billion|thousand|percent)\\b)`,
    "gi",
  ),
  new RegExp(`()\\b(\\d{1,2}(?:st|nd|rd|th)?)(?=\\s+${MONTH}(?:\\s|,|$))`, "gi"),
  /(\b(?:19|20)\d\d)(-\d\d-\d\d)\b/g,
  /()\b(\d{1,2}\/\d{1,2}\/)(?=\d{2}(?:\d{2})?\b)/g,
];
export const withoutDays = (text: string) =>
  DAYS.reduce(
    (s, re) => s.replace(re, (_, lead: string, day: string) => lead + " ".repeat(day.length)),
    text,
  );
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function daysIn(text: string): Set<string> {
  const out = new Set<string>();
  const add = (month: string, day: string) =>
    out.add(
      `day:${/\d/.test(month) ? Number(month) : MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1}-${parseInt(day, 10)}`,
    );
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
function addTypedNum(strong: Set<string>, rawVal: string, rawUnit: string): void {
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
export function extractNumericSignals(written: string): NumericSignals {
  const text = withoutDays(written);
  const strong = new Set<string>();
  const years = new Set<string>();
  const consumed: Array<[number, number]> = [];
  const isConsumed = (start: number, end: number) => consumed.some(([s, e]) => start >= s && end <= e);

  const rangeRe =
    /\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(?:[-–—]|to)\s*\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(rangeRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    addTypedNum(strong, m[1]!, m[3]!);
    addTypedNum(strong, m[2]!, m[3]!);
    consumed.push([start, end]);
  }

  const typedRe =
    /\$?\s*(\d[\d,]{0,24}(?:\.\d+)?)\s*(%|percent\b|pct\b|bps\b|bp\b|basis\s+points?\b|x\b|trillion\b|billion\b|million\b|thousand\b|bn\b|mm\b|mn\b|[tmbk]\b)/gi;
  for (const m of text.matchAll(typedRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isConsumed(start, end)) continue;
    addTypedNum(strong, m[1]!, m[2]!);
    consumed.push([start, end]);
  }

  for (const m of text.matchAll(
    /(?:[$€£]\s*)?(?<![A-Za-z]'?|[A-Za-z][\d,]{0,24})(\d[\d,]{0,24}(?:\.\d+)?)/g,
  )) {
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
  for (const m of text
    .toLowerCase()
    .matchAll(/\b(first|second|third|fourth)[\s-]+(?:fiscal\s+)?(quarter|half)\b/g)) {
    years.add(`${m[2]![0]}:${ORDINALS.indexOf(m[1]!) + 1}`);
  }

  return { strong, years };
}
