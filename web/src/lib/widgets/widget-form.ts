import { fieldLabel } from "../format/field-values";
import type {
  Block,
  SourceField,
  WidgetSpec,
  WidgetFilter,
  WidgetQuery,
  MeasureOp,
} from "@/lib/widgets/widget-types";

export type Metric = { op: "sum" | "avg" | "max" | "min" | "count" | "used"; field: string };
export type FormFilter = { field: string; op: "eq" | "neq" | "contains" | "gt" | "lt"; value: string };
export type WidgetForm = {
  block: Block;
  kind: string;
  metrics: Metric[];
  main: string;
  split: string;
  every: "day" | "month" | "quarter";
  lastDays: number;
  compareDays: number;
  filters: FormFilter[];
  limit: number;
};

export const EMPTY_FORM: WidgetForm = {
  block: "bar",
  kind: "exposure",
  metrics: [{ op: "sum", field: "exposure" }],
  main: "",
  split: "sector",
  every: "month",
  lastDays: 365,
  compareDays: 0,
  filters: [],
  limit: 10,
};

export const OPS: { op: Metric["op"]; label: string; prefix: string }[] = [
  { op: "sum", label: "Total", prefix: "total" },
  { op: "avg", label: "Average", prefix: "average" },
  { op: "max", label: "Highest", prefix: "highest" },
  { op: "min", label: "Lowest", prefix: "lowest" },
  { op: "count", label: "Number of records", prefix: "" },
  { op: "used", label: "Share of the limit used", prefix: "" },
];

export const metricKey = (m: Metric): string =>
  m.op === "count"
    ? "records"
    : m.op === "used"
      ? "used"
      : `${OPS.find((o) => o.op === m.op)!.prefix}_${m.field}`;

export function metricLabel(m: Metric, fields: SourceField[]): string {
  if (m.op === "count") return "Records";
  if (m.op === "used") return "Limit used";
  const name = fields.find((f) => f.field === m.field)?.label ?? fieldLabel(m.field);
  return m.op === "sum"
    ? name
    : `${OPS.find((o) => o.op === m.op)!.label} ${/^P&L/.test(name) ? name : name.toLowerCase()}`;
}

export function specFromForm(form: WidgetForm, fields: SourceField[]): WidgetSpec {
  const metrics = form.block === "table" ? form.metrics : form.metrics.slice(0, 1);
  const wanted = metrics.flatMap((m): Metric[] =>
    m.op === "used"
      ? [
          { op: "sum", field: "exposure" },
          { op: "sum", field: "limit" },
        ]
      : [m],
  );
  const seen = new Map(wanted.map((m) => [metricKey(m), m]));
  const used = metrics.some((m) => m.op === "used");
  const keys = metrics.map(metricKey);
  const main = keys.includes(form.main) ? form.main : keys[0]!;
  const labels: Record<string, string> = Object.fromEntries(
    [...seen].map(([key, m]) => [key, metricLabel(m, fields)]),
  );
  if (used) labels.used = "Limit used";
  const split = form.block === "number" ? "" : form.split;
  const filters = form.filters
    .filter((f) => f.value.trim())
    .map((f): WidgetFilter => {
      const number =
        fields.find((x) => x.field === f.field)?.type === "number"
          ? Number(f.value.replace(/[,\s]/g, ""))
          : NaN;
      return { field: f.field, op: f.op, value: Number.isNaN(number) ? f.value.trim() : number };
    });
  const query: WidgetQuery = {
    kind: form.kind,
    measures: [...seen].map(([name, m]) => ({
      name,
      op: m.op as MeasureOp,
      ...(m.op === "count" ? {} : { field: m.field }),
    })),
    ...(filters.length ? { filters } : {}),
    ...(split ? { group_by: [split] } : {}),
    ...(used ? { ratios: [{ name: "used", numerator: "total_exposure", denominator: "total_limit" }] } : {}),
    ...(form.block === "line"
      ? { series_by: form.every, last_days: form.lastDays, limit: 100 }
      : split
        ? { sort_by: [{ field: main }], ...(form.limit === 10 ? {} : { limit: form.limit }) }
        : {}),
    ...(form.block === "number" && form.compareDays ? { compare_days: form.compareDays } : {}),
  };
  return {
    type: "data",
    block: form.block,
    query,
    value: main,
    labels,
    ...(used ? { percent: ["used"] } : {}),
  };
}
