import { fieldLabel } from "../format/field-values";
import type { WidgetSpec } from "@/lib/widgets/widget-types";

export type Column = { key: string; label: string; kind: "text" | "number" | "percent" };

export function columnsOf(spec: WidgetSpec): Column[] {
  const q = spec.query;
  if (!q) return [];
  const label = (key: string) => spec.labels?.[key] ?? fieldLabel(key);
  const amount = (key: string): Column => ({
    key,
    label: label(key),
    kind: spec.percent?.includes(key) ? "percent" : "number",
  });
  return [
    ...(q.series_by
      ? [
          {
            key: "period",
            label: { day: "Day", month: "Month", quarter: "Quarter" }[q.series_by],
            kind: "text" as const,
          },
        ]
      : []),
    ...(q.group_by ?? []).map((key): Column => ({ key, label: label(key), kind: "text" })),
    ...q.measures.flatMap((m): Column[] => [
      amount(m.name),
      ...(q.compare_days
        ? [
            {
              key: `${m.name}_change`,
              label: `Change, ${q.compare_days === 1 ? "1 day" : `${q.compare_days} days`}`,
              kind: "number" as const,
            },
          ]
        : []),
    ]),
    ...(q.ratios ?? []).map((r) => amount(r.name)),
    ...(q.share_of_total ?? []).map((m): Column => ({
      key: `${m}_share`,
      label: `${label(m)}, share`,
      kind: "percent",
    })),
  ];
}
