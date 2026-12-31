import { api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { dropQuestionForm, readQuestionForm, saveQuestionForm } from "@/lib/questions/saved-forms";
import { settledWords } from "@/lib/questions/question-words";
import { checkAnswer } from "@/lib/questions/check-answer";
import { type QuestionForm } from "@/lib/questions/question-form";
import { type AgentQuestion, type QuestionSpec, type QuestionAnswer } from "@/lib/questions/question-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useRef, useEffect } from "react";

const focusIn = (el: Element | null | undefined) =>
  (
    el?.querySelector<HTMLElement>("input, textarea") ??
    el?.querySelector<HTMLElement>("button:not(.link-btn)")
  )?.focus();
type UseQuestionAnswerOptions = {
  paused: boolean;
  onAnswered: ((settled: AgentQuestion) => void) | undefined;
  me: string;
  id: string;
  spec: QuestionSpec;
  setSettled: Dispatch<SetStateAction<AgentQuestion | null>>;
  shown: AgentQuestion;
  open: boolean;
  wasOpenRef: RefObject<boolean>;
  setNotSent: Dispatch<SetStateAction<boolean>>;
};
export function useQuestionAnswer({
  paused,
  onAnswered,
  me,
  id,
  spec,
  setSettled,
  shown,
  open,
  wasOpenRef,
  setNotSent,
}: UseQuestionAnswerOptions) {
  const [said, setSaid] = useState("");
  const cardRef = useRef<HTMLDivElement>(null);
  const settledRef = useRef<HTMLDivElement>(null);
  const withinRef = useRef(false);
  const touchedRef = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    if (open) return;
    dropQuestionForm(me, id);
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    setSaid(`${settledWords(shown)}.`);
    if (touchedRef.current && !busyRef.current) setNotSent(true);
    const at = document.activeElement;
    if (withinRef.current && (!at || at === document.body || cardRef.current?.contains(at)))
      settledRef.current?.focus({ preventScroll: true });
  }, [open, me, id]);
  const [form, setForm] = useState<QuestionForm>(() => readQuestionForm(me, id));
  const [problems, setProblems] = useState<{ question: string | null; reason: string }[]>([]);
  const change = (part: QuestionForm) => {
    touchedRef.current = true;
    const next = { ...form, ...part };
    setForm(next);
    setProblems([]);
    saveQuestionForm(me, id, next);
  };
  const showProblems = (found: typeof problems) => {
    setProblems(found);
    const first = found[0]?.question;
    focusIn(
      first
        ? cardRef.current?.querySelector(`[data-question="${CSS.escape(first)}"]`)
        : cardRef.current?.querySelector(".q-field"),
    );
  };
  const [busy, setBusy] = useState(false);
  const send = async (answer: QuestionAnswer) => {
    if (busyRef.current || paused) return;
    busyRef.current = true;
    setBusy(true);
    setProblems([]);
    try {
      const now = await api.answerQuestion(id, answer);
      touchedRef.current = false;
      setSettled(now);
      onAnswered?.(now);
    } catch (err) {
      const detail = err instanceof ApiError ? err.detail : undefined;
      if (err instanceof ApiError && err.status === 409 && detail?.card) {
        setNotSent(true);
        setSettled(detail.card as AgentQuestion);
        onAnswered?.(detail.card as AgentQuestion);
      } else if (err instanceof ApiError && err.status === 422) {
        showProblems([{ question: detail?.question ?? null, reason: err.message }]);
      } else if (err instanceof ApiError && err.status === 404) {
        setProblems([{ question: null, reason: "This question is not open to you any more." }]);
      } else {
        setProblems([
          { question: null, reason: `Your answer was not sent. ${(err as Error).message || "Try again."}` },
        ]);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const submit = () => {
    const filled =
      spec.kind === "rank" && !form.order ? { ...form, order: spec.options?.map((o) => o.id) } : form;
    const checked = checkAnswer(spec, { ...filled, decide: false });
    if (checked.answer) void send(checked.answer);
    else showProblems(checked.problems);
  };
  return { said, cardRef, settledRef, withinRef, form, problems, change, busy, send, submit };
}
