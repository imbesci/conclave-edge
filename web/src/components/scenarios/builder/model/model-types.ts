import type { Format, InputType, Rule } from "@/lib/calculators/engine/engine-types";
import type { CalculatorTestCase } from "@/lib/calculators/library-types";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import type { NamedKind } from "../formula-text";

export type ItemKind = NamedKind;
export type ItemRef = { kind: ItemKind; index: number };
export type Draft = { doc: ScenarioDocument; tests: CalculatorTestCase[] };
export const INPUT_TYPES: { value: InputType; label: string }[] = [
  { value: "percent", label: "Percent" },
  { value: "currency", label: "Money" },
  { value: "number", label: "Number" },
  { value: "multiple", label: "Multiple (x)" },
  { value: "bps", label: "Basis points" },
  { value: "date", label: "Date" },
  { value: "choice", label: "Choice" },
  { value: "switch", label: "On / off" },
];
export const FORMATS: { value: Format; label: string }[] = [
  { value: "percent", label: "Percent" },
  { value: "currency", label: "Money" },
  { value: "number", label: "Number" },
  { value: "multiple", label: "Multiple (x)" },
  { value: "bps", label: "Basis points" },
  { value: "date", label: "Date" },
  { value: "yes_no", label: "Yes / no" },
];
export const TABLE_TYPES = INPUT_TYPES.filter((t) =>
  ["number", "percent", "bps", "multiple", "currency"].includes(t.value),
);
export const RULE_WORDS: { op: Rule["op"]; label: string }[] = [
  { op: ">=", label: "at least" },
  { op: ">", label: "above" },
  { op: "<=", label: "at most" },
  { op: "<", label: "below" },
  { op: "=", label: "exactly" },
  { op: "!=", label: "anything but" },
];
export const NUMERIC = new Set<string>(["number", "percent", "bps", "multiple", "currency"]);
export type Issues = { byItem: Map<string, string[]>; general: string[] };
export const WHERE =
  /^(inputs|tables|formulas|outputs)(?:\[(\d+)\]|\.([a-z][a-z0-9_]*))(?:\.([a-z_]+))?(?:\[\d+\])?: (.*)$/s;
export const KIND: Record<string, ItemKind> = {
  inputs: "input",
  tables: "table",
  formulas: "step",
  outputs: "step",
};
