import type { QuestionForm } from "@/lib/questions/question-form";

const PREFIX = "conclave:question:";
const KEEP_MS = 4 * 24 * 60 * 60 * 1000;
const keyOf = (me: string, questionId: string) => `${PREFIX}${me}:${questionId}`;
const stored = () => {
  try {
    return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) =>
      k.startsWith(PREFIX),
    );
  } catch {
    return [];
  }
};

export function readQuestionForm(me: string, questionId: string): QuestionForm {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keyOf(me, questionId)) ?? "null") as {
      at: number;
      form: QuestionForm;
    } | null;
    return kept?.form && Date.now() - kept.at < KEEP_MS ? kept.form : {};
  } catch {
    return {};
  }
}

export function saveQuestionForm(me: string, questionId: string, form: QuestionForm): void {
  try {
    sessionStorage.setItem(keyOf(me, questionId), JSON.stringify({ at: Date.now(), form }));
    for (const key of stored()) {
      const { at } = JSON.parse(sessionStorage.getItem(key) ?? "{}") as { at?: number };
      if (!at || Date.now() - at > KEEP_MS) sessionStorage.removeItem(key);
    }
  } catch {}
}

export function dropQuestionForm(me: string, questionId: string): void {
  try {
    sessionStorage.removeItem(keyOf(me, questionId));
  } catch {}
}

export function clearQuestionForms(): void {
  for (const key of stored()) sessionStorage.removeItem(key);
}
