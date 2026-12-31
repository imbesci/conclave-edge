import type { QuestionSpec } from "@/lib/questions/question-types";

export const isRecommended = (spec: QuestionSpec, id: string) =>
  Boolean(spec.recommended && "option" in spec.recommended && spec.recommended.option === id);
