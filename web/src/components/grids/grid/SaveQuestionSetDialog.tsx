import { Button } from "@/components/ui/Button";
import type { GridDetail, GridColumn } from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import { GridDialog } from "../shared/GridDialog";
import { GRID_INPUT } from "../shared/grid-styles";
import { useGridRemovals } from "./hooks/useGridRemovals";

type SaveQuestionSetDialogProps = {
  saveSetOpen: boolean;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  columns: GridColumn[];
  gridRemovals: ReturnType<typeof useGridRemovals>;
};
export function SaveQuestionSetDialog({
  saveSetOpen,
  setSaveSetOpen,
  grid,
  columns,
  gridRemovals,
}: SaveQuestionSetDialogProps) {
  const {
    saveSetName,
    setSaveSetName,
    saveSetDesc,
    setSaveSetDesc,
    saveSetShare,
    setSaveSetShare,
    savingSet,
    handleSaveQuestionsAsSet,
  } = gridRemovals;

  return (
    <GridDialog
      open={saveSetOpen}
      onClose={() => setSaveSetOpen(false)}
      title="Save question set"
      ariaLabel="Save question set"
      size="sm"
    >
      <form onSubmit={(e) => void handleSaveQuestionsAsSet(e)}>
        <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
          <div>
            <label className="lbl block mb-1">Name</label>
            <input
              className={GRID_INPUT}
              value={saveSetName}
              maxLength={120}
              onChange={(e) => setSaveSetName(e.target.value)}
            />
          </div>
          <div>
            <label className="lbl block mb-1">Description (optional)</label>
            <input
              className={GRID_INPUT}
              value={saveSetDesc}
              maxLength={400}
              onChange={(e) => setSaveSetDesc(e.target.value)}
            />
          </div>
          <label className="lbl inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={saveSetShare}
              onChange={(e) => setSaveSetShare(e.target.checked)}
            />
            Share with members of {grid.space_name}
          </label>
          <div className="lbl">Saves all {columns.length} columns in this grid for reuse.</div>
        </div>
        <div className="flex items-center justify-end gap-2 px-[18px] max-[680px]:px-3.5 py-3 border-t border-[var(--line)] bg-[var(--panel)]">
          <Button variant="ghost" onClick={() => setSaveSetOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={savingSet || !saveSetName.trim()}>
            {savingSet ? "Saving…" : "Save set"}
          </Button>
        </div>
      </form>
    </GridDialog>
  );
}
