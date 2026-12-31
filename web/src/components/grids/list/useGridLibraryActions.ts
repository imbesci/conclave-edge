import { confirmDialog } from "@/lib/interface/confirm";
import { gridsApi } from "@/lib/grids/grids-api";
import { type GridSummary, type QuestionSet } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import type { EditingSet } from "./grids-types";
import { useGridWizard } from "./useGridWizard";

type UseGridLibraryActionsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setGrids: Dispatch<SetStateAction<GridSummary[]>>;
  setSets: Dispatch<SetStateAction<QuestionSet[]>>;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  chosenSpaceId: string;
  selectedFileIds: string[];
  gridWizard: ReturnType<typeof useGridWizard>;
};
type UseGridCreationOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setGrids: Dispatch<SetStateAction<GridSummary[]>>;
  setSets: Dispatch<SetStateAction<QuestionSet[]>>;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  chosenSpaceId: string;
  selectedFileIds: string[];
  gridWizard: ReturnType<typeof useGridWizard>;
};

function useGridCreation({
  navigate,
  setGrids,
  setSets,
  setWizardOpen,
  chosenSpaceId,
  selectedFileIds,
  gridWizard,
}: UseGridCreationOptions) {
  const { gridTitle, wizardQuestions, wizardSetIds } = gridWizard;

  const [creatingGrid, setCreatingGrid] = useState(false);
  const handleCreateGrid = async () => {
    if (!chosenSpaceId || !gridTitle.trim() || !wizardQuestions.length || creatingGrid) return;
    setCreatingGrid(true);
    try {
      const created = await gridsApi.createGrid(chosenSpaceId, {
        title: gridTitle.trim(),
        questions: wizardQuestions,
        from_set_ids: wizardSetIds,
        artifact_ids: selectedFileIds,
      });
      setWizardOpen(false);
      if (created.files_too_old > 0) {
        toast.info(
          `${created.files_too_old} older file${created.files_too_old === 1 ? "" : "s"} couldn't be included because someone joined after they were uploaded.`,
        );
      }
      navigate({ view: "grid", gridId: created.grid_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not create review grid");
    } finally {
      setCreatingGrid(false);
    }
  };
  const handleDeleteGrid = async (e: React.MouseEvent, g: GridSummary) => {
    e.stopPropagation();
    if (
      !(await confirmDialog({
        title: `Delete review grid “${g.title}”?`,
        body: `The files stay in ${g.space_name}.`,
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.deleteGrid(g.grid_id);
      setGrids((prev) => prev.filter((x) => x.grid_id !== g.grid_id));
      toast.success("Review grid deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete review grid");
    }
  };
  const [editingSet, setEditingSet] = useState<EditingSet | null>(null);
  const [savingSet, setSavingSet] = useState(false);
  const handleSaveSet = async () => {
    if (!editingSet || !editingSet.name.trim() || !editingSet.questions.length || savingSet) return;
    setSavingSet(true);
    try {
      const payload = {
        name: editingSet.name.trim(),
        description: editingSet.description.trim(),
        questions: editingSet.questions,
        space_id: editingSet.spaceId || null,
      };
      if (editingSet.setId) {
        await gridsApi.updateQuestionSet(editingSet.setId, payload);
        toast.success("Question set updated");
      } else {
        await gridsApi.createQuestionSet(payload);
        toast.success("Question set saved");
      }
      setEditingSet(null);
      setSets(await gridsApi.listQuestionSets());
    } catch (err) {
      toast.error((err as Error).message || "Could not save question set");
    } finally {
      setSavingSet(false);
    }
  };
  return {
    creatingGrid,
    handleCreateGrid,
    handleDeleteGrid,
    editingSet,
    setEditingSet,
    savingSet,
    handleSaveSet,
  };
}

export function useGridLibraryActions({
  navigate,
  setGrids,
  setSets,
  setWizardOpen,
  chosenSpaceId,
  selectedFileIds,
  gridWizard,
}: UseGridLibraryActionsOptions) {
  const {
    creatingGrid,
    handleCreateGrid,
    handleDeleteGrid,
    editingSet,
    setEditingSet,
    savingSet,
    handleSaveSet,
  } = useGridCreation({
    navigate,
    setGrids,
    setSets,
    setWizardOpen,
    chosenSpaceId,
    selectedFileIds,
    gridWizard,
  });
  const handleDeleteSet = async (s: QuestionSet) => {
    if (
      !(await confirmDialog({ title: `Delete question set “${s.name}”?`, confirm: "Delete", danger: true }))
    )
      return;
    try {
      await gridsApi.deleteQuestionSet(s.set_id);
      setSets((prev) => prev.filter((x) => x.set_id !== s.set_id));
      toast.success("Question set deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete question set");
    }
  };
  return {
    creatingGrid,
    handleCreateGrid,
    handleDeleteGrid,
    editingSet,
    setEditingSet,
    savingSet,
    handleSaveSet,
    handleDeleteSet,
  };
}
