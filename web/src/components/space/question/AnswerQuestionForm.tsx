import { Button } from "@/components/ui/Button";
import { recommendedWords, hasRecommendation } from "@/lib/questions/question-words";
import type { QuestionSpec, AgentQuestion, QuestionAnswer } from "@/lib/questions/question-types";
import { dateTime } from "@/lib/format/times";
import { Check, Clock } from "lucide-react";
import type { JSX } from "react";
import { Field } from "./Field";
import { Recommended } from "./RecommendedTag";
import { useQuestionAnswer } from "./useQuestionAnswer";

type AnswerQuestionFormProps = {
  spec: QuestionSpec;
  shown: AgentQuestion;
  questionAnswer: ReturnType<typeof useQuestionAnswer>;
  whole: string | undefined;
  blocked: boolean;
  corrected: boolean;
  yes: boolean | undefined;
  sendButton: (label: string) => JSX.Element;
};
type AnswerQuestionButtonsProps = {
  spec: QuestionSpec;
  blocked: boolean;
  corrected: boolean;
  yes: boolean | undefined;
  sendButton: (label: string) => JSX.Element;
  send: (answer: QuestionAnswer) => Promise<void>;
};

function AnswerQuestionButtons({
  spec,
  blocked,
  corrected,
  yes,
  sendButton,
  send,
}: AnswerQuestionButtonsProps) {
  return (
    <div className="q-buttons">
      {spec.kind === "yes_no" &&
        [true, false].map((v) => (
          <Button
            key={String(v)}
            size="sm"
            variant="outline"
            disabled={blocked}
            onClick={() => void send({ yes: v })}
          >
            {v ? spec.yes_label : spec.no_label} {yes === v && <Recommended />}
          </Button>
        ))}
      {spec.kind === "assumptions" && !corrected && (
        <Button
          size="sm"
          variant="accent"
          disabled={blocked}
          onClick={() =>
            void send({ items: (spec.assumptions ?? []).map((a) => ({ id: a.id, keep: true })) })
          }
        >
          <Check size={13} /> All correct
        </Button>
      )}
      {spec.kind === "assumptions"
        ? corrected && sendButton("Send corrections")
        : spec.kind !== "yes_no" &&
          sendButton(
            spec.kind === "questionnaire"
              ? "Send answers"
              : spec.kind === "rank"
                ? "Send this order"
                : "Send answer",
          )}
      <Button size="sm" variant="ghost" disabled={blocked} onClick={() => void send({ you_decide: true })}>
        {spec.kind === "questionnaire" ? "You decide all of it" : "You decide"}
      </Button>
    </div>
  );
}

export function AnswerQuestionForm({
  spec,
  shown,
  questionAnswer,
  whole,
  blocked,
  corrected,
  yes,
  sendButton,
}: AnswerQuestionFormProps) {
  const { form, problems, change, send, submit } = questionAnswer;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (spec.kind === "questionnaire" && e.key === "Enter" && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}
    >
      {spec.kind === "questionnaire" ? (
        <div className="q-parts">
          <p className="q-title">{spec.question}</p>
          {spec.why && <p className="q-why">{spec.why}</p>}
          {spec.questions?.map((q) => (
            <Field
              key={q.id}
              spec={q}
              inside={q}
              form={form.answers?.[q.id] ?? {}}
              problem={problems.find((p) => p.question === q.id)?.reason}
              onChange={(part) =>
                change({ answers: { ...form.answers, [q.id]: { ...form.answers?.[q.id], ...part } } })
              }
            />
          ))}
          {whole && (
            <p className="q-problem" role="alert">
              {whole}
            </p>
          )}
        </div>
      ) : spec.kind === "yes_no" ? (
        <fieldset className="q-field">
          <legend>{spec.question}</legend>
          {spec.why && <p className="q-why">{spec.why}</p>}
          {yes !== undefined && (
            <p className="q-recommended">
              Recommended: {recommendedWords(spec)}
              {spec.recommended_reason && ` — ${spec.recommended_reason}`}
            </p>
          )}
          {whole && (
            <p className="q-problem" role="alert">
              {whole}
            </p>
          )}
        </fieldset>
      ) : (
        <Field spec={spec} form={form} onChange={change} problem={whole} />
      )}

      <AnswerQuestionButtons
        spec={spec}
        blocked={blocked}
        corrected={corrected}
        yes={yes}
        sendButton={sendButton}
        send={send}
      />
      {shown.expires_at && (
        <p className="q-note">
          <Clock size={11} aria-hidden="true" style={{ display: "inline", verticalAlign: "-1px" }} />{" "}
          {hasRecommendation(spec)
            ? `Without an answer by ${dateTime(shown.expires_at)}, the agent goes on with its recommendation.`
            : `Without an answer by ${dateTime(shown.expires_at)}, the run ends.`}
        </p>
      )}
    </form>
  );
}
