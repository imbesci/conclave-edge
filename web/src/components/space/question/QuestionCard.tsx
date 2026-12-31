import { Check, MessageCircleQuestion } from "lucide-react";
import { type RefObject, useId, useRef, useState } from "react";

import { Spinner } from "@/components/affectui/spinner";
import { settledWords } from "@/lib/questions/question-words";
import type { QuestionSpec, AgentQuestion } from "@/lib/questions/question-types";
import { useSpace } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import "./question-card.css";
import { useQuestionAnswer } from "./useQuestionAnswer";
import { AnswerQuestionForm } from "./AnswerQuestionForm";

type QuestionCardHeadProps = {
  question: AgentQuestion;
  titleId: string;
  shown: AgentQuestion;
  open: boolean;
};

function QuestionCardHead({ question, titleId, shown, open }: QuestionCardHeadProps) {
  return (
    <div className="approval-card-head" style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <MessageCircleQuestion size={15} aria-hidden="true" />
        <strong id={titleId} style={{ fontSize: 13 }}>
          {open ? "The agent has a question" : "Question from the agent"}
        </strong>
        <Badge live={open} variant={open ? "warning" : shown.status === "answered" ? "success" : "outline"}>
          {open ? "Waiting for an answer" : shown.status === "answered" ? "Answered" : "Closed"}
        </Badge>
        {question.space_name && <span className="lbl">in {question.space_name}</span>}
      </div>
    </div>
  );
}

type QuestionSettledNoteProps = {
  spec: QuestionSpec;
  shown: AgentQuestion;
  open: boolean;
  notSent: boolean;
  settledRef: RefObject<HTMLDivElement | null>;
};

function QuestionSettledNote({ spec, shown, open, notSent, settledRef }: QuestionSettledNoteProps) {
  return (
    <div ref={settledRef} className="q-settled" tabIndex={-1}>
      <p className="q-title">{spec.question}</p>
      {spec.kind !== "questionnaire" && spec.why && <p className="q-why">{spec.why}</p>}
      {open ? (
        <p className="q-note">This room is closed, so the question can’t be answered here.</p>
      ) : (
        <>
          {shown.answer_text && <p className="q-answer">{shown.answer_text}</p>}
          <p className="q-note">
            {settledWords(shown)}
            {shown.settled_at && ` · ${dateTime(shown.settled_at)}`}
          </p>
          {notSent && <p className="q-problem">Your answer was not sent.</p>}
        </>
      )}
    </div>
  );
}

export function QuestionCard({
  question,
  compact = false,
  paused = false,
  onAnswered,
}: {
  question: AgentQuestion;
  compact?: boolean;
  paused?: boolean;
  onAnswered?: (settled: AgentQuestion) => void;
}) {
  const { me, closed } = useSpace();
  const { question_id: id, spec } = question;
  const titleId = useId();
  const [settled, setSettled] = useState<AgentQuestion | null>(null);
  const shown = question.status === "pending" && settled ? settled : question;
  const open = shown.status === "pending";
  const wasOpenRef = useRef(open);
  const [notSent, setNotSent] = useState(false);
  const questionAnswer = useQuestionAnswer({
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
  });
  const { said, cardRef, settledRef, withinRef, form, problems, busy } = questionAnswer;
  const whole = problems.find((p) => !p.question)?.reason;
  const blocked = busy || paused;
  const corrected = Object.values(form.items ?? {}).some((i) => i.keep === false);
  const yes = spec.recommended && "yes" in spec.recommended ? spec.recommended.yes : undefined;
  const sendButton = (label: string) => (
    <Button type="submit" size="sm" variant="accent" disabled={blocked}>
      {busy ? <Spinner size={12} /> : <Check size={13} />}
      {busy ? "Sending…" : label}
    </Button>
  );
  return (
    <div
      ref={cardRef}
      role="group"
      aria-labelledby={titleId}
      className={cn(
        "approval-card approval-card-enhanced question-card",
        compact && "is-compact",
        open && "is-pending",
        shown.status === "answered" && "is-approved",
      )}
      data-testid="conclave-question-card"
      onFocus={() => {
        withinRef.current = true;
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) withinRef.current = false;
      }}
    >
      <QuestionCardHead question={question} titleId={titleId} shown={shown} open={open} />

      {open && !closed ? (
        <AnswerQuestionForm
          spec={spec}
          shown={shown}
          questionAnswer={questionAnswer}
          whole={whole}
          blocked={blocked}
          corrected={corrected}
          yes={yes}
          sendButton={sendButton}
        />
      ) : (
        <QuestionSettledNote
          spec={spec}
          shown={shown}
          open={open}
          notSent={notSent}
          settledRef={settledRef}
        />
      )}
      <span className="sr-only" role="status">
        {said}
      </span>
    </div>
  );
}
