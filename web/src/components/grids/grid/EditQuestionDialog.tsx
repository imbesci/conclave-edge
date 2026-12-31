import type { GridQuestion } from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import { SingleQuestionForm } from "../questions/QuestionEditor";
import { GridDialog } from "../shared/GridDialog";

type EditQuestionDialogProps = {
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  savingCol: boolean;
  handleSaveEditCol: () => Promise<void>;
};
export function EditQuestionDialog({
  editCol,
  setEditCol,
  savingCol,
  handleSaveEditCol,
}: EditQuestionDialogProps) {
  return (
    <GridDialog
      open={Boolean(editCol)}
      onClose={() => setEditCol(null)}
      title="Edit question"
      ariaLabel="Edit question"
    >
      {editCol && (
        <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
          <div className="lbl">
            Changes to flag rules take effect immediately. Existing answers stay until you ask this question
            again.
          </div>
          <SingleQuestionForm
            value={editCol.draft}
            onChange={(next) => setEditCol({ ...editCol, draft: next })}
            lockTypeAndUnit
            submitLabel={savingCol ? "Saving…" : "Save changes"}
            onSubmit={() => void handleSaveEditCol()}
            onCancel={() => setEditCol(null)}
          />
        </div>
      )}
    </GridDialog>
  );
}
