import type {
  ScenarioDocument,
  ScenarioFormulaDoc,
  ScenarioOutputDoc,
} from "@/lib/calculators/scenario-types";
import { namesUsed } from "../formula-text";

export const usedBy = (doc: ScenarioDocument, name: string): ScenarioFormulaDoc[] =>
  doc.formulas.filter((f) => f.name !== name && namesUsed(f.formula).includes(name));

export const resultOf = (doc: ScenarioDocument, stepName: string): ScenarioOutputDoc | undefined =>
  doc.outputs.find((o) => o.name === stepName);

export function setResult(doc: ScenarioDocument, step: ScenarioFormulaDoc, on: boolean): ScenarioDocument {
  if (!on) return { ...doc, outputs: doc.outputs.filter((o) => o.name !== step.name) };
  if (resultOf(doc, step.name)) return doc;
  const out: ScenarioOutputDoc = { name: step.name, label: step.label, format: step.format };
  if (step.unit) out.unit = step.unit;
  if (step.decimals !== undefined) out.decimals = step.decimals;
  if (!doc.outputs.some((o) => o.headline)) out.headline = true;
  return { ...doc, outputs: [...doc.outputs, out] };
}

export const patchResult = (
  doc: ScenarioDocument,
  stepName: string,
  patch: Partial<ScenarioOutputDoc>,
): ScenarioDocument => ({
  ...doc,
  outputs: doc.outputs.map((o) => {
    if (o.name !== stepName) return o;
    const next = { ...o, ...patch };
    for (const k of Object.keys(patch) as (keyof ScenarioOutputDoc)[])
      if (patch[k] === undefined) delete next[k];
    return next;
  }),
});
