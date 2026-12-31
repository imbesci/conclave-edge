import type { AnswerType, FlagRuleWhen } from "@/lib/grids/grid-types";

const NOT_STATED = { value: "not_stated" as const, label: "Not stated", needsValue: false };
const CONTAINS = { value: "contains" as const, label: "Contains", needsValue: true };
export const RULES_BY_TYPE: Record<
  AnswerType,
  { value: FlagRuleWhen; label: string; needsValue: boolean }[]
> = {
  number: [
    { value: "above", label: "Above", needsValue: true },
    { value: "below", label: "Below", needsValue: true },
    NOT_STATED,
  ],
  date: [
    { value: "before", label: "Before", needsValue: true },
    { value: "after", label: "After", needsValue: true },
    NOT_STATED,
  ],
  yes_no: [{ value: "is", label: "Answer is", needsValue: true }, NOT_STATED],
  choice: [
    { value: "is", label: "Answer is", needsValue: true },
    { value: "is_not", label: "Answer is not", needsValue: true },
    NOT_STATED,
  ],
  text: [CONTAINS, NOT_STATED],
  list: [CONTAINS, NOT_STATED],
};
export const ANSWER_TYPE_LABELS: Record<AnswerType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  yes_no: "Yes / No",
  choice: "Choice",
  list: "List",
};
