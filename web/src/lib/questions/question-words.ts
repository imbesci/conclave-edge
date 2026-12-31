import type { QuestionSpec, AgentQuestion } from "@/lib/questions/question-types";

export function recommendedWords(spec: QuestionSpec): string | null {
  const answer = spec.recommended;
  if (!answer) return null;
  const label = (id: string) => spec.options?.find((o) => o.id === id)?.label ?? id;
  if ("yes" in answer) return (answer.yes ? spec.yes_label : spec.no_label) ?? null;
  if ("option" in answer) return label(answer.option);
  if ("options" in answer)
    return (
      [...answer.options.map(label), ...(answer.other ? [answer.other] : [])].join(", ") || "None of them"
    );
  if ("order" in answer) return answer.order.map((id, i) => `${i + 1}. ${label(id)}`).join(", ");
  if ("text" in answer) return answer.text;
  if ("number" in answer) return [answer.number, spec.unit].filter(Boolean).join(" ");
  if ("items" in answer) return "All correct";
  if ("other" in answer) return answer.other;
  return null;
}

export const hasRecommendation = (spec: QuestionSpec): boolean =>
  spec.kind === "questionnaire"
    ? (spec.questions ?? []).every((q) => !q.required || q.recommended) &&
      (spec.questions ?? []).some((q) => q.recommended)
    : Boolean(spec.recommended);

export function settledWords(q: AgentQuestion): string {
  if (q.status === "answered") {
    const who = q.answered_by_name || q.answered_by || "Someone";
    return q.via === "message" ? `${who} answered in the conversation` : `${who} answered`;
  }
  if (q.status === "expired") {
    return q.answer_text
      ? "Nobody answered in time, so the agent went on with its recommendation"
      : "Nobody answered in time, so the run ended";
  }
  if (q.status === "withdrawn") return "Questions were turned off, so the agent went on without an answer";
  return "The run ended before anyone answered";
}
