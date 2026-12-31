import { Button } from "@/components/ui/Button";
import { Plus } from "lucide-react";
import { SingleQuestionForm } from "../questions/QuestionEditor";
import { GridDialog } from "../shared/GridDialog";
import type { AddQuestionDialogProps } from "./grid-types";

export function AddQuestionDialog({
  addColOpen,
  setAddColOpen,
  gridEdits,
  questionSets,
}: AddQuestionDialogProps) {
  const { newColDraft, setNewColDraft, addingCol, handleAddSingleCol, handleAddSetCols } = gridEdits;

  return (
    <GridDialog
      open={addColOpen}
      onClose={() => setAddColOpen(false)}
      title="Add a question"
      ariaLabel="Add question"
    >
      <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
        <div className="lbl">
          Only the new question will be asked of each file; existing answers stay untouched.
        </div>
        <SingleQuestionForm
          value={newColDraft}
          onChange={setNewColDraft}
          submitLabel={addingCol ? "Adding…" : "Add question"}
          onSubmit={() => void handleAddSingleCol()}
          onCancel={() => setAddColOpen(false)}
        />
        {questionSets.length > 0 && (
          <div>
            <div className="lbl mb-1.5">Or append a saved / starter question set</div>
            <div className="flex gap-1.5 flex-wrap">
              {questionSets.map((s) => (
                <Button
                  key={s.set_id}
                  size="sm"
                  variant="outline"
                  disabled={addingCol}
                  onClick={() => void handleAddSetCols(s)}
                >
                  <Plus size={12} /> {s.name} ({s.questions.length})
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>
    </GridDialog>
  );
}
