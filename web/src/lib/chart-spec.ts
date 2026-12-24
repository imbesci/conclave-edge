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
