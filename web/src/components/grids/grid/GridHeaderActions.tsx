import { Button } from "@/components/ui/Button";
import { gridsApi } from "@/lib/grids/grids-api";
import {
  type GridColumn,
  type GridDetail,
  type GridProgress,
  type GridQuestion,
  type GridRow,
  type QuestionSet,
} from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import { emptyQuestion } from "../questions/QuestionListBuilder";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Square } from "lucide-react";
import type { ReviewPlace } from "../review/grid-review-types";
import { GridOptionsMenu } from "./GridOptionsMenu";
import { useGridActions } from "./hooks/useGridActions";
import { useGridRemovals } from "./hooks/useGridRemovals";

type AddQuestionButtonProps = {
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
};
export function AddQuestionButton({
  setAddColOpen,
  setNewColDraft,
  setQuestionSets,
}: AddQuestionButtonProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="max-[680px]:hidden"
      onClick={() => {
        setNewColDraft(emptyQuestion());
        setAddColOpen(true);
        void gridsApi
          .listQuestionSets()
          .then(setQuestionSets)
          .catch(() => undefined);
      }}
    >
      Add question
    </Button>
  );
}
type AddFilesButtonProps = {
  exporting: boolean;
  handleExport: () => Promise<void>;
  exportSaveReason: string;
  canSaveExport: boolean;
};
export function AddFilesButton({
  exporting,
  handleExport,
  exportSaveReason,
  canSaveExport,
}: AddFilesButtonProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="max-[680px]:hidden"
      disabled={exporting}
      title={
        exportSaveReason ||
        (canSaveExport ? "Export to Excel and keep a copy in the space" : "Download as Excel")
      }
      data-testid="grid-export-excel"
      onClick={() => void handleExport()}
    >
      {exporting ? "Exporting…" : canSaveExport ? "Export Excel" : "Download Excel"}
    </Button>
  );
}
type GridHeaderActionsProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  review: (place?: ReviewPlace | null) => void;
  setSaveSetOpen: Dispatch<SetStateAction<boolean>>;
  selected: { rowId: string; columnId: string } | null;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  setAddColOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  exportSaveReason: string;
  canSaveExport: boolean;
};

export function GridHeaderActions({
  navigate,
  review,
  setSaveSetOpen,
  selected,
  setAddFilesOpen,
  setAddColOpen,
  grid,
  rows,
  progress,
  columns,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  exportSaveReason,
  canSaveExport,
}: GridHeaderActionsProps) {
  const { handleStop, exporting, handleExport } = gridActions;

  return (
    <div className="flex items-center gap-1.5 flex-wrap max-[680px]:flex-nowrap max-[680px]:shrink-0">
      {progress.open > 0 && (
        <Button size="sm" variant="outline" onClick={() => void handleStop()}>
          <Square size={11} /> Stop
        </Button>
      )}
      {grid.can_ask && (
        <Button
          size="sm"
          variant="outline"
          className="max-[680px]:hidden"
          onClick={() => {
            setPickedArtifacts([]);
            setAddFilesOpen(true);
          }}
        >
          Add files
        </Button>
      )}
      {grid.can_ask && (
        <AddQuestionButton
          setAddColOpen={setAddColOpen}
          setNewColDraft={setNewColDraft}
          setQuestionSets={setQuestionSets}
        />
      )}
      <AddFilesButton
        exporting={exporting}
        handleExport={handleExport}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
      />
      <GridOptionsMenu
        navigate={navigate}
        setAddFilesOpen={setAddFilesOpen}
        setAddColOpen={setAddColOpen}
        setSaveSetOpen={setSaveSetOpen}
        grid={grid}
        gridActions={gridActions}
        setPickedArtifacts={setPickedArtifacts}
        setNewColDraft={setNewColDraft}
        gridRemovals={gridRemovals}
        setQuestionSets={setQuestionSets}
        canSaveExport={canSaveExport}
      />
      {rows.length > 0 && columns.length > 0 && (
        <Button
          size="sm"
          variant="accent"
          data-testid="grid-start-review"
          title="Go through the answers beside their documents"
          onClick={() => review(selected)}
        >
          Check answers
        </Button>
      )}
    </div>
  );
}
