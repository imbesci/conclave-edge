import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { itemAt, allNames } from "./item-lookup";
import { uniqueName, toIdentifier } from "./item-names";
import type { Draft, ItemRef } from "./model-types";
import { renameItem } from "./rename-item";

export function nameFromLabel(draft: Draft, ref: ItemRef): Draft {
  const item = itemAt(draft.doc, ref);
  if (!item || !item.label.trim()) return draft;
  const others = allNames(draft.doc).filter((n) => n !== item.name);
  return renameItem(draft, item.name, uniqueName(toIdentifier(item.label, item.name), others));
}

export function cleanName(doc: ScenarioDocument, ref: ItemRef, typed: string): string {
  const current = itemAt(doc, ref)?.name ?? "";
  const wanted = toIdentifier(typed, "");
  return wanted
    ? uniqueName(
        wanted,
        allNames(doc).filter((n) => n !== current),
      )
    : "";
}
