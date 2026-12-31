import type { ScenarioDocument, ScenarioInputDoc } from "@/lib/calculators/scenario-types";

export function setPeriodCount(doc: ScenarioDocument, count: number): ScenarioDocument {
  if (count <= 0) {
    const next = { ...doc, inputs: doc.inputs.map((i) => (i.per_period ? flatInput(i) : i)) };
    delete next.periods;
    return next;
  }
  const n = Math.max(1, Math.min(60, Math.round(count)));
  const labels = doc.periods?.labels ?? [];
  return {
    ...doc,
    periods: { count: n, labels: Array.from({ length: n }, (_, k) => labels[k] || `Year ${k + 1}`) },
    inputs: doc.inputs.map((i) => {
      if (!i.per_period || !Array.isArray(i.default)) return i;
      const values = i.default;
      const fill = values.length ? values[values.length - 1]! : 0;
      return { ...i, default: Array.from({ length: n }, (_, k) => values[k] ?? fill) };
    }),
  };
}
function flatInput(input: ScenarioInputDoc): ScenarioInputDoc {
  const next = { ...input, default: Array.isArray(input.default) ? (input.default[0] ?? 0) : input.default };
  delete next.per_period;
  return next;
}

export function setPerPeriod(input: ScenarioInputDoc, on: boolean, periods: number): ScenarioInputDoc {
  if (!on || periods <= 0) return flatInput(input);
  const base = Array.isArray(input.default) ? (input.default[0] ?? 0) : (input.default as number | string);
  return { ...input, per_period: true, default: Array(periods).fill(base) };
}
