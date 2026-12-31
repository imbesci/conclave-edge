import { type ConditionDraftRow } from "./monitor-form-types";

let rowSeq = 1;
export const nextKey = () => `r_${rowSeq++}`;
export const makeCondition = (c?: Partial<Omit<ConditionDraftRow, "key">>): ConditionDraftRow => ({
  key: nextKey(),
  type: c?.type ?? "below",
  subject: c?.subject ?? "",
  figure: c?.figure ?? "",
  limit: c?.limit ?? "",
  margin: c?.margin ?? "",
  by: c?.by ?? "",
  relative: Boolean(c?.relative),
  since: c?.since === "baseline" ? "baseline" : "last",
  direction: c?.direction === "up" || c?.direction === "down" ? c.direction : "either",
  value: c?.value ?? "",
});
