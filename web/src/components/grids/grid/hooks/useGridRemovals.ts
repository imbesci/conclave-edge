import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridDetail, type GridColumn, type GridRow } from "@/lib/grids/grid-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseGridRemovalsOptions = {
  gridId: string;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail | null;
  loadFull: () => Promise<void>;
  columns: GridColumn[];
};
export function useGridRemovals({
  gridId,
  selected,
  setSelected,
  setSaveSetOpen,
  grid,
  loadFull,
  columns,
}: UseGridRemovalsOptions) {
  const handleRemoveCol = async (col: GridColumn) => {
    if (
      !(await confirmDialog({
        title: `Remove column “${col.title}”?`,
        body: "All its answers are removed from this grid too.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.removeColumn(gridId, col.column_id);
      if (selected?.columnId === col.column_id) setSelected(null);
      toast.success(`Removed “${col.title}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove column");
    }
  };
  const handleRemoveRow = async (row: GridRow) => {
    if (
      !(await confirmDialog({
        title: `Remove “${row.name}” from this grid?`,
        body: "The file itself stays in the room.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.removeRow(gridId, row.row_id);
      if (selected?.rowId === row.row_id) setSelected(null);
      toast.success(`Removed “${row.name}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove file");
    }
  };
  const [saveSetName, setSaveSetName] = useState("");
  const [saveSetDesc, setSaveSetDesc] = useState("");
  const [saveSetShare, setSaveSetShare] = useState(false);
  const [savingSet, setSavingSet] = useState(false);
  const handleSaveQuestionsAsSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grid || !saveSetName.trim() || !columns.length || savingSet) return;
    setSavingSet(true);
    try {
      await gridsApi.createQuestionSet({
        name: saveSetName.trim(),
        description: saveSetDesc.trim(),
        space_id: saveSetShare ? grid.space_id : null,
        questions: columns.map(({ column_id: _, ...q }) => q),
      });
      setSaveSetOpen(false);
      setSaveSetName("");
      setSaveSetDesc("");
      toast.success("Saved question set");
    } catch (err) {
      toast.error((err as Error).message || "Could not save question set");
    } finally {
      setSavingSet(false);
    }
  };
  return {
    handleRemoveCol,
    handleRemoveRow,
    saveSetName,
    setSaveSetName,
    saveSetDesc,
    setSaveSetDesc,
    saveSetShare,
    setSaveSetShare,
    savingSet,
    handleSaveQuestionsAsSet,
  };
}
