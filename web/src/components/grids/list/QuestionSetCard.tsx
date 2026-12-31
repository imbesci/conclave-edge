import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { QuestionSet } from "@/lib/grids/grid-types";
import { Copy, Pencil, Trash2 } from "lucide-react";
import type { EditingSet } from "./grids-types";

export function QuestionSetCard({
  s,
  onEdit,
  onDelete,
}: {
  s: QuestionSet;
  onEdit: (draft: EditingSet) => void;
  onDelete: (s: QuestionSet) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 px-4 py-3.5 rounded-xl border border-border bg-card shadow-[var(--shadow-card)]">
      <div className="flex justify-between gap-2 items-start">
        <div className="min-w-0 flex-1">
          <strong className="text-sm [overflow-wrap:anywhere]">{s.name}</strong>
          <div className="mt-[3px] flex items-center gap-2 flex-wrap text-xs text-[var(--muted-text)]">
            <Badge variant="outline">{s.questions.length} questions</Badge>
            {s.starter ? (
              <Badge variant="accent">Starter</Badge>
            ) : (
              <Badge variant="secondary" className="max-w-full" title={s.space_name || undefined}>
                <span className="truncate max-w-[min(200px,60vw)]">
                  {s.space_name ? `Shared · ${s.space_name}` : "Private to you"}
                </span>
              </Badge>
            )}
          </div>
        </div>
        <div className="inline-flex gap-0.5 shrink-0">
          {!s.starter && s.mine ? (
            <>
              <Button
                size="icon"
                variant="ghost"
                title="Edit question set"
                aria-label={`Edit ${s.name}`}
                onClick={() =>
                  onEdit({
                    setId: s.set_id,
                    name: s.name,
                    description: s.description,
                    spaceId: s.space_id ?? "",
                    questions: s.questions,
                  })
                }
              >
                <Pencil size={13} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Delete question set"
                aria-label={`Delete ${s.name}`}
                onClick={() => onDelete(s)}
              >
                <Trash2 size={13} />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onEdit({
                  setId: null,
                  name: `${s.name} (${s.starter ? "custom" : "copy"})`,
                  description: s.description,
                  spaceId: "",
                  questions: s.questions,
                })
              }
            >
              <Copy size={12} /> {s.starter ? "Customize" : "Copy"}
            </Button>
          )}
        </div>
      </div>
      {s.description && <div className="lbl">{s.description}</div>}
      <div className="lbl text-[11.5px]">
        {s.questions
          .slice(0, 6)
          .map((q) => q.title)
          .join(" · ")}
        {s.questions.length > 6 ? ` · +${s.questions.length - 6} more` : ""}
      </div>
    </div>
  );
}
