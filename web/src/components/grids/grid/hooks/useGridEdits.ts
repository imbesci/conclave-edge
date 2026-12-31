import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import {
  type GridQuestion,
  type GridDetail,
  type GridColumn,
  type QuestionSet,
} from "@/lib/grids/grid-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { emptyQuestion } from "../../questions/QuestionListBuilder";

type UseGridEditsOptions = {
  gridId: string;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  grid: GridDetail | null;
  loadFull: () => Promise<void>;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  pickedArtifacts: string[];
};

type UseColumnEditsOptions = {
  gridId: string;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  grid: GridDetail | null;
  loadFull: () => Promise<void>;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  newColDraft: GridQuestion;
};

function useColumnEdits({
  gridId,
  setAddColOpen,
  editCol,
  setEditCol,
  grid,
  loadFull,
  columns,
  handleAskAgain,
  newColDraft,
}: UseColumnEditsOptions) {
  const [addingCol, setAddingCol] = useState(false);
  const handleAddSingleCol = async () => {
    if (addingCol || !newColDraft.title.trim() || !newColDraft.question.trim()) return;
    setAddingCol(true);
    try {
      await gridsApi.addColumns(gridId, [
        { ...newColDraft, title: newColDraft.title.trim(), question: newColDraft.question.trim() },
      ]);
      setAddColOpen(false);
      toast.success(`Added question “${newColDraft.title.trim()}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add question");
    } finally {
      setAddingCol(false);
    }
  };
  const handleAddSetCols = async (s: QuestionSet) => {
    if (addingCol) return;
    const existing = new Set(columns.map((c) => c.title.toLowerCase()));
    const fresh = s.questions.filter((q) => !existing.has(q.title.toLowerCase()));
    if (!fresh.length) return void toast.info("All questions in that set are already in this grid.");
    setAddingCol(true);
    try {
      await gridsApi.addColumns(gridId, fresh, s.starter ? [] : [s.set_id]);
      setAddColOpen(false);
      toast.success(`Added ${fresh.length} question${fresh.length === 1 ? "" : "s"} from “${s.name}”`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add questions");
    } finally {
      setAddingCol(false);
    }
  };
  const [savingCol, setSavingCol] = useState(false);
  const handleSaveEditCol = async () => {
    if (!editCol || savingCol) return;
    setSavingCol(true);
    try {
      const res = await gridsApi.patchColumn(gridId, editCol.columnId, editCol.draft);
      setEditCol(null);
      await loadFull();
      if (res.should_ask_again && grid?.can_ask) {
        if (
          await confirmDialog({
            title: "Ask this question again?",
            body: "The wording changed. The agent will answer it again for every file.",
            confirm: "Ask again",
          })
        ) {
          await handleAskAgain({ column_ids: [editCol.columnId] });
        }
      } else {
        toast.success("Question updated");
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not update question");
    } finally {
      setSavingCol(false);
    }
  };
  const handleMoveCol = async (colId: string, delta: -1 | 1) => {
    const ids = columns.map((c) => c.column_id);
    const idx = ids.indexOf(colId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    [ids[idx], ids[nextIdx]] = [ids[nextIdx]!, ids[idx]!];
    try {
      await gridsApi.orderColumns(gridId, ids);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not move column");
    }
  };
  return { addingCol, handleAddSingleCol, handleAddSetCols, savingCol, handleSaveEditCol, handleMoveCol };
}

export function useGridEdits({
  gridId,
  setAddFilesOpen,
  setAddColOpen,
  editCol,
  setEditCol,
  grid,
  loadFull,
  columns,
  handleAskAgain,
  pickedArtifacts,
}: UseGridEditsOptions) {
  const [addingFiles, setAddingFiles] = useState(false);
  const handleConfirmAddFiles = async () => {
    if (!pickedArtifacts.length || addingFiles) return;
    setAddingFiles(true);
    try {
      const res = await gridsApi.addRows(gridId, pickedArtifacts);
      setAddFilesOpen(false);
      toast.success(`Added ${res.added} file${res.added === 1 ? "" : "s"} to the grid`);
      await loadFull();
    } catch (err) {
      toast.error((err as Error).message || "Could not add files");
    } finally {
      setAddingFiles(false);
    }
  };
  const [newColDraft, setNewColDraft] = useState<GridQuestion>(emptyQuestion);
  const { addingCol, handleAddSingleCol, handleAddSetCols, savingCol, handleSaveEditCol, handleMoveCol } =
    useColumnEdits({
      gridId,
      setAddColOpen,
      editCol,
      setEditCol,
      grid,
      loadFull,
      columns,
      handleAskAgain,
      newColDraft,
    });
  return {
    addingFiles,
    handleConfirmAddFiles,
    newColDraft,
    setNewColDraft,
    addingCol,
    handleAddSingleCol,
    handleAddSetCols,
    savingCol,
    handleSaveEditCol,
    handleMoveCol,
  };
}
