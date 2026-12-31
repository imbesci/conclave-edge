import { Failure } from "./failure.ts";

export type InputType = "number" | "percent" | "bps" | "multiple" | "currency" | "date" | "choice" | "switch";
export type Format = "number" | "percent" | "bps" | "multiple" | "currency" | "date" | "yes_no";
export type InputValue = number | string | boolean | (number | string)[];
export type Values = Record<string, InputValue>;

export type ScenarioInput = {
  name: string;
  label: string;
  type: InputType;
  default: InputValue;
  min?: number | string;
  max?: number | string;
  step?: number;
  unit?: string;
  options?: string[];
  per_period?: boolean;
};
export type ScenarioTable = {
  name: string;
  label: string;
  type: InputType;
  keys: (string | number)[];
  values: number[];
  unit?: string;
};
export type ScenarioFormula = {
  name: string;
  label: string;
  formula: string;
  format: Format;
  unit?: string;
  decimals?: number;
  per_period?: boolean;
};
export type Rule = { op: "=" | "!=" | "<" | "<=" | ">" | ">="; value: number | boolean };
export type ScenarioOutput = {
  name: string;
  label: string;
  format: Format;
  unit?: string;
  decimals?: number;
  good?: Rule;
  bad?: Rule;
  headline?: boolean;
};
export type EngineDoc = {
  periods?: { count: number; labels: string[] };
  inputs: ScenarioInput[];
  tables?: ScenarioTable[];
  formulas: ScenarioFormula[];
  outputs: ScenarioOutput[];
  sensitivity?: {
    output: string;
    rows: { input: string; values: InputValue[] };
    columns: { input: string; values: InputValue[] };
  };
};
export type Scalar = number | string | boolean;
export type Value = Scalar | Failure;
export type Run = { values: Record<string, Value | Value[]>; steps: number };
export type Result = {
  name: string;
  label: string;
  value: Scalar | null;
  text: string;
  tone: "" | "good" | "bad";
  reason: string;
};
