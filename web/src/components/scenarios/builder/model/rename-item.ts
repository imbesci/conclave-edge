import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { renameInFormula } from "../formula-text";
import type { Draft } from "./model-types";

const renameKeys = <T>(record: Record<string, T>, from: string, to: string): Record<string, T> =>
  from in record
    ? Object.fromEntries(Object.entries(record).map(([k, v]) => [k === from ? to : k, v]))
    : record;

export function renameItem({ doc, tests }: Draft, from: string, to: string): Draft {
  if (from === to) return { doc, tests };
  const swap = (n: string) => (n === from ? to : n);
  const named = <T extends { name: string }>(items: T[]): T[] =>
    items.map((x) => (x.name === from ? { ...x, name: to } : x));
  const next: ScenarioDocument = {
    ...doc,
    inputs: named(doc.inputs),
    formulas: named(doc.formulas).map((f) => ({ ...f, formula: renameInFormula(f.formula, from, to) })),
    outputs: named(doc.outputs),
  };
  if (doc.tables) next.tables = named(doc.tables);
  if (doc.charts) next.charts = doc.charts.map((c) => ({ ...c, over: swap(c.over), show: c.show.map(swap) }));
  if (doc.cases) next.cases = doc.cases.map((c) => ({ ...c, values: renameKeys(c.values, from, to) }));
  if (doc.sensitivity) {
    const s = doc.sensitivity;
    next.sensitivity = {
      output: swap(s.output),
      rows: { ...s.rows, input: swap(s.rows.input) },
      columns: { ...s.columns, input: swap(s.columns.input) },
    };
  }
  return {
    doc: next,
    tests: tests.map((t) => ({
      ...t,
      inputs: renameKeys(t.inputs, from, to),
      expect: renameKeys(t.expect, from, to),
    })),
  };
}
