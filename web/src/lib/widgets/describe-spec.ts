import { fieldLabel } from "../format/field-values";
import type { MeasureOp, WidgetSpec, WidgetSources } from "@/lib/widgets/widget-types";

const OP_WORDS: Record<string, string> = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  not_in: "is none of",
  between: "is between",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  contains: "contains",
};
const MEASURE_WORDS: Record<MeasureOp, string> = {
  sum: "Total",
  avg: "Average",
  weighted_avg: "Average",
  min: "Lowest",
  max: "Highest",
  median: "Median",
  count: "Number of records",
  count_distinct: "Number of different values in",
};

export function describeSpec(
  spec: WidgetSpec,
  sources: Pick<WidgetSources, "kinds" | "fields">,
): { label: string; value: string }[] {
  const q = spec.query;
  if (!q) return [];
  const fieldName = (key: string) => sources.fields.find((f) => f.field === key)?.label ?? fieldLabel(key);
  const inText = (key: string) =>
    /^P&L/.test(fieldName(key)) ? fieldName(key) : fieldName(key).toLowerCase();
  const words = new Map<string, string>();
  for (const m of q.measures) {
    const by = m.weight_field ? `, weighted by ${inText(m.weight_field)}` : "";
    words.set(
      m.name,
      `${MEASURE_WORDS[m.op]}${m.field && m.op !== "count" ? ` ${inText(m.field)}` : ""}${by}`,
    );
  }
  const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  for (const r of q.ratios ?? [])
    words.set(
      r.name,
      `${words.get(r.numerator) ?? r.numerator} divided by ${lower(words.get(r.denominator) ?? r.denominator)}`,
    );
  for (const m of q.share_of_total ?? [])
    words.set(`${m}_share`, `${words.get(m) ?? m}, as a share of the whole`);
  const word = (key: string) => words.get(key) ?? (key === "period" ? "Date" : fieldName(key));
  const shown = (key: string) => {
    const name = spec.labels?.[key];
    const same =
      !name ||
      [word(key), word(key).replace(/^Total /, "")].some((w) => w.toLowerCase() === name.toLowerCase());
    return same ? word(key) : `${word(key)} (named “${name}”)`;
  };
  const values = (v: unknown, op: string) =>
    Array.isArray(v)
      ? v.join(op === "between" ? " and " : ", ")
      : typeof v === "boolean"
        ? v
          ? "yes"
          : "no"
        : String(v);
  const condition = (name: string, op: string, v: unknown) =>
    op === "is_empty"
      ? `${name} ${v === false ? "is filled in" : "is empty"}`
      : `${name} ${OP_WORDS[op] ?? op} ${values(v, op)}`;
  const only = [
    ...(q.filters ?? []).map((f) => condition(fieldName(f.field), f.op, f.value)),
    ...(q.having ?? []).map((h) => condition(word(h.measure), h.op, h.value)),
  ];
  const rows: [string, string][] = [
    ["Records", sources.kinds.find((k) => k.kind === q.kind)?.label ?? q.kind],
    ["Figures", [...words.keys()].map(shown).join("\n")],
    ["Split by", (q.group_by ?? []).map(shown).join(", ")],
    ["Only include", only.join("\n") || "Everything its reader can see"],
    ["Over time", q.series_by ? `Each ${q.series_by}, over the last ${q.last_days ?? 365} days` : ""],
    [
      "Compared with",
      q.compare_days ? `${q.compare_days} ${q.compare_days === 1 ? "day" : "days"} earlier` : "",
    ],
    [
      "Sorted by",
      (q.sort_by ?? [])
        .map((s) => `${word(s.field)}, ${s.direction === "asc" ? "lowest" : "highest"} first`)
        .join("\n"),
    ],
    ["Shows at most", q.group_by?.length || q.series_by ? `${q.limit ?? 10} rows` : ""],
  ];
  return rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }));
}
