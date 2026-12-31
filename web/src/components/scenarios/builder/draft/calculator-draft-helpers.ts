import type { LibraryCalculatorDetail } from "@/lib/calculators/library-types";
import { toSlug } from "../model/item-names";
import type { Draft } from "../model/model-types";
import type { Details } from "./calculator-draft-types";

export const signature = (draft: Draft, details: Details) =>
  JSON.stringify([draft.doc, draft.tests, details]);
export const detailsOf = (calc: LibraryCalculatorDetail, own: boolean): Details => ({
  slug: own ? calc.slug : toSlug(`${calc.title} custom`),
  category: calc.category || "Custom",
  tags: (calc.tags || []).join(", "),
  whenToUse: calc.when_to_use || "",
  agentDiscoverable: own ? calc.agent_discoverable : false,
});
