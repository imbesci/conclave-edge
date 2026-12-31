import type { FeatureViewProps } from "@/lib/account/features";
import type { QuestionSet } from "@/lib/grids/grid-types";
import { useState } from "react";
import { useGridActions } from "./useGridActions";
import { useGridEdits } from "./useGridEdits";
import { useGridRemovals } from "./useGridRemovals";
import { useGridState } from "./useGridState";
import { useGridTable } from "./useGridTable";

export function useGridCommands(
  props: FeatureViewProps & {
    gridId: string;
    reviewing?: boolean;
    signInCount?: number;
    onAuthExpired?: () => void;
  },
  gridState: ReturnType<typeof useGridState>,
) {
  const {
    review,
    setSaveSetOpen,
    selected,
    setSelected,
    setAddFilesOpen,
    setAddColOpen,
    editCol,
    setEditCol,
    gridData,
    columns,
    setSort,
    filteredRows,
  } = gridState;
  const { gridId, reviewing = false } = props;
  const { grid, rows, loadFull } = gridData;
  const gridTable = useGridTable({
    reviewing,
    review,
    selected,
    setSelected,
    rows,
    columns,
    setSort,
    filteredRows,
  });
  const [renameVal, setRenameVal] = useState("");
  const [renaming, setRenaming] = useState(false);
  const gridActions = useGridActions({ gridId, gridData, setRenaming, renameVal });
  const { handleAskAgain } = gridActions;
  const [pickedArtifacts, setPickedArtifacts] = useState<string[]>([]);
  const gridEdits = useGridEdits({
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
  });
  const gridRemovals = useGridRemovals({
    gridId,
    selected,
    setSelected,
    setSaveSetOpen,
    grid,
    loadFull,
    columns,
  });
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [filesReload, setFilesReload] = useState(0);
  return {
    gridTable,
    renameVal,
    setRenameVal,
    renaming,
    setRenaming,
    gridActions,
    pickedArtifacts,
    setPickedArtifacts,
    gridEdits,
    gridRemovals,
    questionSets,
    setQuestionSets,
    filesReload,
    setFilesReload,
  };
}
