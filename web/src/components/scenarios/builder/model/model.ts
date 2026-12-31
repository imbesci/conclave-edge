import type { ScenarioDocument, ScenarioTableDoc } from "@/lib/calculators/scenario-types";

const isRecord = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === "object" && !Array.isArray(x);
const fromName = (name: string): string => name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function buildDocument(
  raw: Record<string, unknown>,
  items: (key: string) => Record<string, unknown>[],
  named: (x: Record<string, unknown>, k: number, what: string) => { name: string; label: string },
) {
  const doc = {
    ...raw,
    format: 1,
    title: typeof raw.title === "string" ? raw.title : "Untitled calculator",
    description: typeof raw.description === "string" ? raw.description : "",
    inputs: items("inputs").map((x, k) => {
      const type = typeof x.type === "string" ? x.type : "number";
      const options = Array.isArray(x.options) ? x.options.map(String) : undefined;
      const start =
        type === "switch"
          ? false
          : type === "choice"
            ? (options?.[0] ?? "")
            : type === "date"
              ? "2026-12-31"
              : 0;
      return { ...named(x, k, "input"), type, default: x.default ?? start, ...(options ? { options } : {}) };
    }),
    formulas: items("formulas").map((x, k) => ({
      ...named(x, k, "step"),
      formula: typeof x.formula === "string" ? x.formula : "",
      format: typeof x.format === "string" ? x.format : "number",
    })),
    outputs: items("outputs").map((x, k) => {
      const out = named(x, k, "result");
      return { ...out, format: typeof x.format === "string" ? x.format : "number" };
    }),
  } as unknown as ScenarioDocument;
  const tables = items("tables").map((x, k) => {
    const keys = Array.isArray(x.keys)
      ? x.keys.filter((v) => typeof v === "string" || typeof v === "number")
      : [];
    const values = Array.isArray(x.values) ? x.values.map((v) => (typeof v === "number" ? v : 0)) : [];
    return {
      ...named(x, k, "table"),
      type: typeof x.type === "string" ? x.type : "number",
      keys,
      values: keys.map((_, i) => values[i] ?? 0),
    };
  }) as unknown as ScenarioTableDoc[];
  if (tables.length) doc.tables = tables;
  else delete doc.tables;
  doc.outputs = doc.outputs.map((o) => {
    const step = doc.formulas.find((f) => f.name === o.name);
    const given = items("outputs").find((x) => x.name === o.name) ?? {};
    return step
      ? {
          ...o,
          label: typeof given.label === "string" ? o.label : step.label,
          format: typeof given.format === "string" ? o.format : step.format,
        }
      : o;
  });
  const periods = raw.periods;
  const count =
    isRecord(periods) && typeof periods.count === "number"
      ? Math.max(1, Math.min(60, Math.round(periods.count)))
      : 0;
  if (count && isRecord(periods)) {
    const labels = Array.isArray(periods.labels) ? periods.labels : [];
    doc.periods = {
      count,
      labels: Array.from({ length: count }, (_, k) =>
        typeof labels[k] === "string" && labels[k] ? (labels[k] as string) : `Period ${k + 1}`,
      ),
    };
  } else delete doc.periods;
  doc.charts = items("charts").map((x) => ({
    title: typeof x.title === "string" ? x.title : "",
    type: x.type === "bar" ? "bar" : "line",
    over: typeof x.over === "string" ? x.over : "periods",
    show: Array.isArray(x.show) ? x.show.map(String) : [],
  }));
  if (!doc.charts.length) delete doc.charts;
  return doc;
}

export function coerceDocument(raw: unknown): ScenarioDocument | null {
  if (!isRecord(raw)) return null;
  const items = (key: string): Record<string, unknown>[] => {
    const list = raw[key];
    return Array.isArray(list)
      ? list.map((x) => (typeof x === "string" ? { name: x } : x)).filter(isRecord)
      : [];
  };
  const named = (x: Record<string, unknown>, k: number, what: string) => {
    const name = typeof x.name === "string" ? x.name : `${what}_${k + 1}`;
    return { ...x, name, label: typeof x.label === "string" ? x.label : fromName(name) };
  };
  const doc = buildDocument(raw, items, named);
  if (!Array.isArray(raw.cases)) delete doc.cases;
  else
    doc.cases = raw.cases.filter(isRecord).map((c) => ({
      ...c,
      name: typeof c.name === "string" ? c.name : "Case",
      values: isRecord(c.values) ? c.values : {},
    })) as ScenarioDocument["cases"];
  const s = raw.sensitivity;
  const side = (x: unknown) => (isRecord(x) && typeof x.input === "string" ? { ...x, input: x.input } : null);
  if (isRecord(s) && typeof s.output === "string" && side(s.rows) && side(s.columns)) {
    doc.sensitivity = {
      output: s.output,
      rows: side(s.rows),
      columns: side(s.columns),
    } as ScenarioDocument["sensitivity"];
  } else delete doc.sensitivity;
  return doc;
}
