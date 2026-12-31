import type { QuestionAnswer } from "@/lib/questions/question-types";

export const MAX_OTHER = 1000;

export type QuestionForm = {
  decide?: boolean;
  yes?: boolean;
  option?: string;
  options?: string[];
  none?: boolean;
  otherOn?: boolean;
  other?: string;
  order?: string[];
  text?: string;
  number?: string;
  items?: Record<string, { keep?: boolean; correction?: string }>;
  answers?: Record<string, QuestionForm>;
};

export function formOf(answer: QuestionAnswer): QuestionForm {
  if ("you_decide" in answer) return { decide: true };
  if ("yes" in answer) return { yes: answer.yes };
  if ("option" in answer) return { option: answer.option };
  if ("options" in answer) {
    const none = !answer.options.length && answer.other === undefined;
    return {
      options: answer.options,
      ...(none && { none }),
      ...(answer.other !== undefined && { otherOn: true, other: answer.other }),
    };
  }
  if ("other" in answer) return { otherOn: true, other: answer.other };
  if ("order" in answer) return { order: answer.order };
  if ("text" in answer) return { text: answer.text };
  if ("number" in answer) return { number: answer.number };
  if ("items" in answer) {
    return {
      items: Object.fromEntries(
        answer.items.map((i) => [
          i.id,
          "keep" in i ? { keep: true } : { keep: false, correction: i.correction },
        ]),
      ),
    };
  }
  return { answers: Object.fromEntries(Object.entries(answer.answers).map(([id, a]) => [id, formOf(a)])) };
}
