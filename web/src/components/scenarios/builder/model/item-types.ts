import type { InputType } from "@/lib/calculators/engine/engine-types";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { INPUT_TYPES, FORMATS, NUMERIC } from "./model-types";

export const typeLabel = (type: string): string =>
  INPUT_TYPES.find((t) => t.value === type)?.label ?? FORMATS.find((t) => t.value === type)?.label ?? type;

export const isNumeric = (type: string): boolean => NUMERIC.has(type);
export const takesUnit = (type: string): boolean => type === "currency" || type === "number";
export function inputOfType(input: ScenarioInputDoc, type: InputType, periods: number): ScenarioInputDoc {
  const base =
    type === "switch" ? false : type === "choice" ? "Option A" : type === "date" ? "2026-12-31" : 0;
  const perPeriod = Boolean(input.per_period) && periods > 0 && (isNumeric(type) || type === "date");
  const next: ScenarioInputDoc = { ...input, type, default: perPeriod ? Array(periods).fill(base) : base };
  delete next.options;
  delete next.per_period;
  if (perPeriod) next.per_period = true;
  if (type === "choice") next.options = ["Option A", "Option B"];
  if (!isNumeric(type)) for (const k of ["min", "max", "step", "suggested"] as const) delete next[k];
  else if (next.min === undefined || next.max === undefined)
    Object.assign(next, { min: 0, max: 100, step: 1, suggested: { min: 0, max: 100 } });
  if (!takesUnit(type)) delete next.unit;
  return next;
}
