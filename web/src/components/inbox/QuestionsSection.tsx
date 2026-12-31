import type { AgentQuestion } from "@/lib/questions/question-types";
import { ExternalLink } from "lucide-react";
import { QuestionCard } from "../space/question/QuestionCard";

type QuestionsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  onNotificationsChanged: (() => void) | undefined;
  setQuestions: (change: (questions: AgentQuestion[]) => AgentQuestion[]) => void;
  settling: boolean;
  questions: AgentQuestion[];
  filter: "all" | "questions";
};
export function QuestionsSection({
  onOpenSpace,
  onApprovalsChanged,
  onNotificationsChanged,
  setQuestions,
  settling,
  questions,
  filter,
}: QuestionsSectionProps) {
  return (
    <section className="inbox-section">
      {filter === "all" && <h2 className="page-sec-title">To answer</h2>}
      <div className="inbox-stack">
        {questions.map((q) => (
          <div key={q.question_id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <QuestionCard
              question={q}
              paused={settling}
              onAnswered={(now) => {
                setQuestions((list) =>
                  list.map((x) => (x.question_id === now.question_id ? { ...x, ...now } : x)),
                );
                if (onApprovalsChanged) onApprovalsChanged();
                else onNotificationsChanged?.();
              }}
            />
            {q.space_id && (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="link-btn is-icon-link"
                  onClick={() => onOpenSpace(q.space_id!)}
                >
                  Open {q.space_name || "space"} <ExternalLink size={11} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
