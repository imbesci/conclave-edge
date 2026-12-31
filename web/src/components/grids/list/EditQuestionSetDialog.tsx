import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import { AlertTriangle } from "lucide-react";
import { QuestionListBuilder } from "../questions/QuestionListBuilder";
import { GridDialog } from "../shared/GridDialog";
import { GRID_INPUT } from "../shared/grid-styles";
import { useGridLibraryActions } from "./useGridLibraryActions";

type EditQuestionSetDialogProps = {
  activeSpaces: Space[];
  gridLibraryActions: ReturnType<typeof useGridLibraryActions>;
};
export function EditQuestionSetDialog({ activeSpaces, gridLibraryActions }: EditQuestionSetDialogProps) {
  const { editingSet, setEditingSet, savingSet, handleSaveSet } = gridLibraryActions;

  return (
    <GridDialog
      open={Boolean(editingSet)}
      onClose={() => setEditingSet(null)}
      title={editingSet?.setId ? "Edit question set" : "New question set"}
      ariaLabel={editingSet?.setId ? "Edit question set" : "New question set"}
      footer={
        <>
          <span className="lbl">
            {editingSet?.questions.length === 0 && (
              <>
                <AlertTriangle size={12} className="inline mr-1 align-[-2px]" />
                Add at least one question to save.
              </>
            )}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEditingSet(null)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={savingSet || !editingSet?.name.trim() || !editingSet?.questions.length}
              onClick={() => void handleSaveSet()}
            >
              {savingSet ? "Saving…" : "Save question set"}
            </Button>
          </div>
        </>
      }
    >
      {editingSet && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_220px] max-[680px]:grid-cols-1 gap-2.5 [&>*]:min-w-0">
            <div>
              <label className="lbl block mb-1">Name</label>
              <input
                className={GRID_INPUT}
                value={editingSet.name}
                maxLength={120}
                placeholder="e.g. Leveraged loan checklist"
                onChange={(e) => setEditingSet({ ...editingSet, name: e.target.value })}
              />
            </div>
            <div>
              <label className="lbl block mb-1">Visibility</label>
              <select
                className="grids-select !w-full !max-w-none"
                value={editingSet.spaceId}
                onChange={(e) => setEditingSet({ ...editingSet, spaceId: e.target.value })}
              >
                <option value="">Private to me</option>
                {activeSpaces.map((s) => (
                  <option key={s.space_id} value={s.space_id}>
                    Share with {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="lbl block mb-1">Description (optional)</label>
            <input
              className={GRID_INPUT}
              value={editingSet.description}
              maxLength={400}
              placeholder="When to use this set of questions"
              onChange={(e) => setEditingSet({ ...editingSet, description: e.target.value })}
            />
          </div>
          <div>
            <div className="text-[13px] font-semibold mb-1.5">
              Questions ({editingSet.questions.length} / 40)
            </div>
            <QuestionListBuilder
              questions={editingSet.questions}
              onChange={(qs) => setEditingSet({ ...editingSet, questions: qs })}
            />
          </div>
        </>
      )}
    </GridDialog>
  );
}
