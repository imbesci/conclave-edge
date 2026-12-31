import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import type { Named } from "../formula-text";
import { listOf } from "./item-lookup";
import { toIdentifier } from "./item-names";

export const namedItems = (doc: ScenarioDocument, valueOf: (name: string) => string | undefined): Named[] => [
  ...doc.inputs.map((i): Named => ({ name: i.name, label: i.label, kind: "input", value: valueOf(i.name) })),
  ...(doc.tables ?? []).map((t): Named => ({ name: t.name, label: t.label, kind: "table" })),
  ...doc.formulas.map((f): Named => ({ name: f.name, label: f.label, kind: "step", value: valueOf(f.name) })),
];
export const followingNames = (doc: ScenarioDocument): Set<string> =>
  new Set(
    (["input", "table", "step"] as const).flatMap((kind) =>
      listOf(doc, kind)
        .filter((x) => x.name === toIdentifier(x.label, ""))
        .map((x) => x.name),
    ),
  );
