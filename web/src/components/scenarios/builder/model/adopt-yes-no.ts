import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import type { Draft } from "./model-types";
import { patchItem } from "./patch-item";

export function adoptYesNo(draft: Draft, checked: ScenarioDocument): Draft {
  const yesNo = new Set(checked.formulas.filter((f) => f.format === "yes_no").map((f) => f.name));
  return draft.doc.formulas.reduce(
    (d, f, index) =>
      yesNo.has(f.name) && f.format !== "yes_no"
        ? patchItem(d, { kind: "step", index }, { format: "yes_no" })
        : d,
    draft,
  );
}
