import type { Values } from "@/lib/calculators/engine/engine-types";
import type { ScenarioDetail, ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, useMemo } from "react";
import { valuesEqual } from "../scenario-helpers";

export function useScenarioInputs(
  detail: ScenarioDetail | null,
  values: Values,
  setValues: Dispatch<SetStateAction<Values>>,
  setActiveCaseName: Dispatch<SetStateAction<string>>,
) {
  const changedInputs = useMemo(() => {
    const out = new Set<string>();
    for (const inp of detail?.document.inputs ?? []) {
      if (!valuesEqual(values[inp.name], inp.default)) out.add(inp.name);
    }
    return out;
  }, [detail, values]);
  const hasChanges = changedInputs.size > 0;
  const groupedInputs = useMemo(() => {
    const groups: { name: string; items: ScenarioInputDoc[] }[] = [];
    for (const inp of detail?.document.inputs ?? []) {
      const g = inp.group || "Inputs";
      const last = groups[groups.length - 1];
      if (last && last.name === g) last.items.push(inp);
      else groups.push({ name: g, items: [inp] });
    }
    return groups;
  }, [detail]);
  const applyCase = (name: string, overrides: Values) => {
    if (!detail) return;
    const next: Values = {};
    for (const inp of detail.document.inputs)
      next[inp.name] = inp.name in overrides ? overrides[inp.name]! : inp.default;
    setValues(next);
    setActiveCaseName(name);
  };
  return { changedInputs, hasChanges, groupedInputs, applyCase };
}
