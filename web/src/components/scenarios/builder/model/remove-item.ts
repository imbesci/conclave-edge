import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { itemAt } from "./item-lookup";
import type { Draft, ItemRef } from "./model-types";

export const removeAt = <T>(items: T[], index: number): T[] => items.filter((_, i) => i !== index);
export function removeItem({ doc, tests }: Draft, ref: ItemRef): Draft {
  const name = itemAt(doc, ref)?.name;
  if (name === undefined) return { doc, tests };
  const without = <T>(record: Record<string, T>): Record<string, T> =>
    name in record ? Object.fromEntries(Object.entries(record).filter(([k]) => k !== name)) : record;
  const next: ScenarioDocument = { ...doc };
  if (ref.kind === "input") next.inputs = removeAt(doc.inputs, ref.index);
  else if (ref.kind === "table") next.tables = removeAt(doc.tables ?? [], ref.index);
  else {
    next.formulas = removeAt(doc.formulas, ref.index);
    next.outputs = doc.outputs.filter((o) => o.name !== name);
  }
  if (next.tables && next.tables.length === 0) delete next.tables;
  if (doc.charts) {
    const charts = doc.charts
      .filter((c) => c.over !== name)
      .map((c) => ({ ...c, show: c.show.filter((s) => s !== name) }))
      .filter((c) => c.show.length > 0);
    if (charts.length) next.charts = charts;
    else delete next.charts;
  }
  const s = doc.sensitivity;
  if (s && [s.output, s.rows.input, s.columns.input].includes(name)) delete next.sensitivity;
  if (doc.cases && ref.kind === "input")
    next.cases = doc.cases.map((c) => ({ ...c, values: without(c.values) }));
  return {
    doc: next,
    tests: tests
      .map((t) => ({ ...t, inputs: without(t.inputs), expect: without(t.expect) }))
      .filter((t) => Object.keys(t.expect).length > 0),
  };
}
