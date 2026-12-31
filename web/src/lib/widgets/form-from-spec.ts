import {
  type WidgetForm,
  type Metric,
  type FormFilter,
  OPS,
  specFromForm,
  metricKey,
} from "@/lib/widgets/widget-form";
import type { WidgetSpec, SourceField } from "@/lib/widgets/widget-types";

export function formFromSpec(spec: WidgetSpec, fields: SourceField[]): WidgetForm | null {
  const q = spec.query;
  if (spec.type !== "data" || !spec.block || !q) return null;
  const used = Boolean(q.ratios?.length);
  const metrics: Metric[] = q.measures.map((m) => ({ op: m.op as Metric["op"], field: m.field ?? "" }));
  const form: WidgetForm = {
    block: spec.block,
    kind: q.kind,
    metrics: used ? [...(spec.block === "table" ? metrics : []), { op: "used", field: "" }] : metrics,
    main: spec.value ?? "",
    split: q.group_by?.[0] ?? "",
    every: q.series_by ?? "month",
    lastDays: q.last_days ?? 365,
    compareDays: q.compare_days ?? 0,
    filters: (q.filters ?? []).map((f) => ({
      field: f.field,
      op: f.op as FormFilter["op"],
      value: String(f.value),
    })),
    limit: q.limit ?? 10,
  };
  if (metrics.some((m) => !OPS.some((o) => o.op === m.op))) return null;
  const own = inFormWords(spec);
  form.main = own.value ?? "";
  return same(specFromForm(form, fields), own) ? form : null;
}
function inFormWords(spec: WidgetSpec): WidgetSpec {
  const q = spec.query!;
  const names = new Map(
    q.measures.map((m) => [m.name, metricKey({ op: m.op as Metric["op"], field: m.field ?? "" })]),
  );
  const ratios = (q.ratios ?? []).map((r) => ({
    numerator: names.get(r.numerator) ?? r.numerator,
    denominator: names.get(r.denominator) ?? r.denominator,
    name: r.name,
  }));
  if (
    ratios.length === 1 &&
    ratios[0]!.numerator === "total_exposure" &&
    ratios[0]!.denominator === "total_limit"
  ) {
    names.set(ratios[0]!.name, "used");
    ratios[0]!.name = "used";
  }
  const word = (name: string) => names.get(name) ?? name;
  const value = word(spec.value ?? q.measures[0]!.name);
  const sorted = q.sort_by?.length
    ? q.sort_by.map((s) => ({ ...s, field: word(s.field) }))
    : q.group_by?.length && !q.series_by
      ? [{ field: word(q.measures[0]!.name) }]
      : [];
  return {
    ...spec,
    value,
    percent: spec.percent?.map(word),
    query: {
      ...q,
      measures: q.measures.map((m) => ({ ...m, name: word(m.name) })),
      ratios,
      sort_by: sorted,
      limit: spec.block === "line" ? 100 : q.limit,
    },
  };
}
function same(a: WidgetSpec, b: WidgetSpec): boolean {
  const plain = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(plain);
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(
      Object.entries(v)
        .sort(([x], [y]) => x.localeCompare(y))
        .filter(
          ([k, x]) =>
            !(Array.isArray(x) && !x.length) &&
            !(k === "direction" && x === "desc") &&
            !(k === "limit" && x === 10) &&
            k !== "labels",
        )
        .map(([k, x]) => [k, plain(x)]),
    );
  };
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}
