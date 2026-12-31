import type {
  ScenarioDocument,
  ScenarioInputDoc,
  ScenarioTableDoc,
  ScenarioFormulaDoc,
} from "@/lib/calculators/scenario-types";
import { allNames } from "./item-lookup";
import { uniqueName } from "./item-names";
import type { ItemRef } from "./model-types";

export function addInput(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const n = doc.inputs.length + 1;
  const name = uniqueName(`input_${n}`, allNames(doc));
  const input: ScenarioInputDoc = {
    name,
    label: `Input ${n}`,
    type: "number",
    default: 10,
    min: 0,
    max: 100,
    step: 1,
    suggested: { min: 0, max: 100 },
  };
  return {
    doc: { ...doc, inputs: [...doc.inputs, input] },
    ref: { kind: "input", index: doc.inputs.length },
  };
}

export function addTable(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const tables = doc.tables ?? [];
  const n = tables.length + 1;
  const table: ScenarioTableDoc = {
    name: uniqueName(`table_${n}`, allNames(doc)),
    label: `Table ${n}`,
    type: "percent",
    key_label: "From",
    keys: [0, 100, 500],
    values: [2, 1.75, 1.5],
  };
  return { doc: { ...doc, tables: [...tables, table] }, ref: { kind: "table", index: tables.length } };
}

export function addStep(doc: ScenarioDocument): { doc: ScenarioDocument; ref: ItemRef } {
  const n = doc.formulas.length + 1;
  const step: ScenarioFormulaDoc = {
    name: uniqueName(`step_${n}`, allNames(doc)),
    label: `Step ${n}`,
    formula: "",
    format: "number",
  };
  return {
    doc: { ...doc, formulas: [...doc.formulas, step] },
    ref: { kind: "step", index: doc.formulas.length },
  };
}
