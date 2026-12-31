import type {
  ScenarioInputDoc,
  ScenarioTableDoc,
  ScenarioFormulaDoc,
} from "@/lib/calculators/scenario-types";
import type { Draft, ItemRef } from "./model-types";

export const patchAt = <T>(items: T[], index: number, patch: Partial<T>): T[] =>
  items.map((x, i) => (i === index ? { ...x, ...patch } : x));
type AnyPatch = Partial<ScenarioInputDoc> | Partial<ScenarioTableDoc> | Partial<ScenarioFormulaDoc>;

export function patchItem(draft: Draft, ref: ItemRef, patch: AnyPatch): Draft {
  const { doc } = draft;
  if (ref.kind === "input")
    return {
      ...draft,
      doc: { ...doc, inputs: patchAt(doc.inputs, ref.index, patch as Partial<ScenarioInputDoc>) },
    };
  if (ref.kind === "table")
    return {
      ...draft,
      doc: { ...doc, tables: patchAt(doc.tables ?? [], ref.index, patch as Partial<ScenarioTableDoc>) },
    };
  const before = doc.formulas[ref.index];
  if (!before) return draft;
  const after = { ...before, ...(patch as Partial<ScenarioFormulaDoc>) };
  const outputs = doc.outputs.map((o) => {
    if (o.name !== before.name) return o;
    const next = { ...o };
    for (const key of ["label", "format", "unit", "decimals"] as const) {
      if (key === "label" && o.label !== before.label) continue;
      if (after[key] === undefined) delete next[key];
      else (next as Record<string, unknown>)[key] = after[key];
    }
    if (next.format !== o.format) {
      delete next.good;
      delete next.bad;
    }
    return next;
  });
  return { ...draft, doc: { ...doc, formulas: patchAt(doc.formulas, ref.index, after), outputs } };
}
