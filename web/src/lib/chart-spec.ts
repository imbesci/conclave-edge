import type { ChartSeriesSpec, ChartSpec } from "./api";

const ALLOWED_TYPES = new Set([
  "bar",
  "grouped_bar",
  "stacked_bar",
  "line",
  "area",
  "waterfall",
  "scatter",
  "donut",
]);

export function parseChartSpec(
  raw: string | ChartSpec | null | undefined,
): ChartSpec | null {
  if (!raw) return null;
  let obj: any = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  if (typeof obj.type !== "string" || !ALLOWED_TYPES.has(obj.type)) return null;
  if (!Array.isArray(obj.data) || obj.data.length === 0 || obj.data.length > 500)
    return null;
  if (!Array.isArray(obj.series) || obj.series.length === 0 || obj.series.length > 12)
    return null;
  const series: ChartSeriesSpec[] = [];
  for (const s of obj.series) {
    if (!s || typeof s !== "object" || typeof s.key !== "string" || !s.key.trim())
      return null;
    series.push({
      key: s.key.trim(),
      label: typeof s.label === "string" && s.label.trim() ? s.label.trim() : s.key.trim(),
      color: typeof s.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(s.color.trim())
        ? s.color.trim()
        : undefined,
    });
  }
  for (const row of obj.data) {
    if (!row || typeof row !== "object") return null;
    for (const s of series) {
      const v = row[s.key];
      if (v !== undefined && v !== null && v !== "") {
        const n = Number(v);
        if (!Number.isFinite(n)) return null;
      }
    }
  }
  return {
    type: obj.type,
    title: typeof obj.title === "string" ? obj.title : undefined,
    subtitle: typeof obj.subtitle === "string" ? obj.subtitle : undefined,
    xKey: typeof obj.xKey === "string" && obj.xKey.trim() ? obj.xKey.trim() : undefined,
    yLabel: typeof obj.yLabel === "string" ? obj.yLabel : undefined,
    valuePrefix: typeof obj.valuePrefix === "string" ? obj.valuePrefix : "",
    valueSuffix: typeof obj.valueSuffix === "string" ? obj.valueSuffix : "",
    series,
    data: obj.data,
  };
}

const TOTAL_LABEL = /^(sub-?total|total|ending)|^(net|final|closing|close|end)$/i;
const END_LABEL = /^(net|final|closing|close|end|exit|pro[ -]?forma)\b/i;
const LEVEL_LABEL =
  /\b(ebitda?|profit|income|earnings|revenue|margin|nav|balance|leverage|value|position|adjusted)\b|\b(19|20)\d\d|\b[fc]y ?\d|\b[qh][1-4]\b/i;
const CHANGE_LABEL = /^[+\-−–Δ]|\b(change|growth|increase|decrease|decline|impact|effect|movement)\b/i;

function decimals(v: number): number {
  for (let d = 0; d < 6; d++) if (Math.abs(v - Number(v.toFixed(d))) <= 1e-9 * Math.max(1, Math.abs(v))) return d;
  return 6;
}

/**
 * Which bars of a waterfall are totals, drawn from zero, and not changes. A mark on the row decides. Without one, a bar
 * is a total when it comes last and is called one, or when the bars before it add up to it, but for rounding, and its
 * name fits. With another name, only a figure of three digits or more counts: 5, 3 and 8 may well be three changes.
 * Charts made in Python follow the same rules: `waterfall_totals` in conclave-sandbox's sandbox_helpers.py.
 */
export function waterfallTotals(labels: string[], values: number[], marks: (boolean | undefined)[] = []): boolean[] {
  let running = 0;
  let places = 0;
  return values.map((value, i) => {
    const label = (labels[i] ?? "").trim();
    places = Math.max(places, decimals(value));
    let total = marks[i];
    if (total === undefined) {
      const isEnd = END_LABEL.test(label);
      const rounding = Math.min(0.5 * 10 ** -places * (i + 1), (isEnd ? 0.05 : 0.005) * Math.abs(value));
      const addsUp = i > 1 && value !== 0 && Math.abs(value - running) <= rounding + 1e-9 * Math.abs(value);
      const named = TOTAL_LABEL.test(label);
      const digits = String(Math.round(Math.abs(value) * 10 ** places)).replace(/0+$/, "").length;
      const fits = named || isEnd || (!CHANGE_LABEL.test(label) && (LEVEL_LABEL.test(label) || digits > 2));
      total = (i > 0 && i === values.length - 1 && named) || (addsUp && fits);
    }
    running = total ? value : running + value;
    return total;
  });
}
