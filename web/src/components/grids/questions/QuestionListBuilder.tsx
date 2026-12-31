import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ANSWER_TYPE_LABELS } from "@/lib/grids/flag-rules";
import { type GridQuestion } from "@/lib/grids/grid-types";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { SingleQuestionForm } from "./QuestionEditor";

export function emptyQuestion(): GridQuestion {
  return {
    title: "",
    question: "",
    answer_type: "text",
    unit: "",
    options: [],
    guidance: "",
    flag_rule: null,
  };
}
export function QuestionListBuilder({
  questions,
  onChange,
  maxQuestions = 40,
}: {
  questions: GridQuestion[];
  onChange: (next: GridQuestion[]) => void;
  maxQuestions?: number;
}) {
  const [draft, setDraft] = useState<GridQuestion>(emptyQuestion);
  const [adding, setAdding] = useState(questions.length === 0);

  const addDraft = () => {
    if (!draft.title.trim() || !draft.question.trim() || questions.length >= maxQuestions) return;
    onChange([...questions, { ...draft, title: draft.title.trim(), question: draft.question.trim() }]);
    setDraft(emptyQuestion());
    setAdding(false);
  };

  return (
    <div className="flex flex-col gap-2">
      {questions.map((q, idx) => (
        <div
          key={`${q.title}-${idx}`}
          className="flex items-start justify-between gap-2.5 px-3 py-[9px] border border-[var(--line)] rounded-lg bg-[var(--card)]"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <strong className="text-[13px]">{q.title}</strong>
              <Badge variant="outline">
                {ANSWER_TYPE_LABELS[q.answer_type]}
                {q.unit ? ` · ${q.unit}` : ""}
              </Badge>
              {q.flag_rule && (
                <Badge variant="warning">
                  Flag: {q.flag_rule.when.replace("_", " ")} {q.flag_rule.value}
                </Badge>
              )}
            </div>
            <div className="lbl mt-0.5">{q.question}</div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Remove ${q.title}`}
            onClick={() => onChange(questions.filter((_, i) => i !== idx))}
          >
            <Trash2 size={13} />
          </Button>
        </div>
      ))}

      {adding ? (
        <SingleQuestionForm
          value={draft}
          onChange={setDraft}
          submitLabel="Add question"
          onSubmit={addDraft}
          onCancel={questions.length > 0 ? () => setAdding(false) : undefined}
        />
      ) : (
        questions.length < maxQuestions && (
          <div>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add custom question
            </Button>
          </div>
        )
      )}
    </div>
  );
}
