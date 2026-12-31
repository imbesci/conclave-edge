import { itemAt } from "./item-lookup";
import type { Draft, ItemRef } from "./model-types";
import { removeItem } from "./remove-item";

export function lostWith(draft: Draft, ref: ItemRef): string[] {
  const name = itemAt(draft.doc, ref)?.name ?? "";
  const after = removeItem(draft, ref);
  const count = (n: number, one: string, many = `${one}s`) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  const whole = draft.tests.length - after.tests.length;
  return [
    ...count(whole, "test that checks only this", "tests that check only this"),
    ...count(draft.tests.filter((t) => name in t.expect).length - whole, "test check"),
    ...count(
      after.tests.length ? draft.tests.filter((t) => name in t.inputs).length : 0,
      "value set in a test",
      "values set in tests",
    ),
    ...count((draft.doc.charts?.length ?? 0) - (after.doc.charts?.length ?? 0), "chart"),
    ...(draft.doc.sensitivity && !after.doc.sensitivity ? ["the two-way table"] : []),
  ];
}
