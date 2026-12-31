import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { findItem, listOf, itemKey } from "./item-lookup";
import { type Issues, WHERE, type ItemRef, KIND } from "./model-types";

export function placeIssues(problems: string[], doc: ScenarioDocument): Issues {
  const byItem = new Map<string, string[]>();
  const general: string[] = [];
  for (const problem of problems) {
    const m = WHERE.exec(problem);
    let ref: ItemRef | null = null;
    if (m) {
      const kind = KIND[m[1]!]!;
      if (m[3]) ref = findItem(doc, m[3]);
      else if (m[1] === "outputs") ref = findItem(doc, doc.outputs[Number(m[2])]?.name ?? "");
      else if (listOf(doc, kind)[Number(m[2])]) ref = { kind, index: Number(m[2]) };
    }
    if (!ref || !m) {
      general.push(problem);
      continue;
    }
    const said = m[4] && !["formula", "label"].includes(m[4]) ? `${m[4].replace(/_/g, " ")}: ${m[5]}` : m[5]!;
    byItem.set(itemKey(ref), [...(byItem.get(itemKey(ref)) ?? []), said.replace(/`/g, "")]);
  }
  return { byItem, general };
}
