import { Button } from "@/components/ui/Button";
import type {
  GridColumn,
  GridDetail,
  GridProgress,
  GridQuestion,
  GridRow,
  QuestionSet,
} from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { GRID_INPUT } from "../shared/grid-styles";
import type { ReviewPlace } from "../review/grid-review-types";
import { GridHeaderActions } from "./GridHeaderActions";
import { useGridActions } from "./hooks/useGridActions";
import { useGridRemovals } from "./hooks/useGridRemovals";

type GridTitleBarProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  grid: GridDetail;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameVal: string;
  setRenameVal: Dispatch<SetStateAction<string>>;
  renameDoneRef: RefObject<boolean>;
  handleRename: (e: React.FormEvent) => Promise<void>;
};
export function GridTitleBar({
  navigate,
  grid,
  renaming,
  setRenaming,
  renameVal,
  setRenameVal,
  renameDoneRef,
  handleRename,
}: GridTitleBarProps) {
  return (
    <div className="flex items-center gap-2.5 max-[680px]:gap-1.5 min-w-0 max-w-full flex-[1_1_320px] max-[680px]:flex-[1_1_0%]">
      <Button
        size="icon"
        variant="ghost"
        className="shrink-0"
        title="Back to Data rooms"
        aria-label="Back to Data rooms"
        onClick={() => navigate({ view: "grids" })}
      >
        <ArrowLeft size={16} />
      </Button>
      {renaming ? (
        <form onSubmit={(e) => void handleRename(e)} className="flex-[0_1_320px] min-w-0">
          <input
            autoFocus
            className={GRID_INPUT}
            value={renameVal}
            maxLength={160}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={(e) => void handleRename(e)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                renameDoneRef.current = true;
                setRenaming(false);
              }
            }}
            aria-label="Grid name"
          />
        </form>
      ) : (
        <button
          type="button"
          className="text-base max-[680px]:text-[15px] font-semibold text-[var(--text)] bg-transparent border-0 px-1.5 py-0.5 rounded-md cursor-pointer truncate min-w-0 max-w-[min(360px,100%)] max-[680px]:flex-1 max-[680px]:max-w-none text-left hover:bg-[var(--hover)]"
          title={`${grid.title} — click to rename`}
          onClick={() => {
            if (grid.can_edit) {
              setRenameVal(grid.title);
              renameDoneRef.current = false;
              setRenaming(true);
            }
          }}
        >
          {grid.title}
        </button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="flex-[0_1_auto] max-w-full min-w-0 max-[680px]:hidden"
        onClick={() => navigate({ view: "space", spaceId: grid.space_id })}
        title={`Open ${grid.space_name}`}
      >
        <span className="truncate max-w-[min(140px,45vw)]">{grid.space_name}</span>
        <ExternalLink size={11} className="shrink-0" />
      </Button>
      {grid.agent_made_for && (
        <span className="lbl truncate max-[680px]:hidden">Set up by an agent for {grid.agent_made_for}</span>
      )}
    </div>
  );
}
type GridHeaderProps = {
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
  renameVal: string;
  setRenameVal: Dispatch<SetStateAction<string>>;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  gridActions: ReturnType<typeof useGridActions>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
  gridRemovals: ReturnType<typeof useGridRemovals>;
  setQuestionSets: Dispatch<SetStateAction<QuestionSet[]>>;
  exportSaveReason: string;
  canSaveExport: boolean;
};
export function GridHeader({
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
  renameVal,
  setRenameVal,
  renaming,
  setRenaming,
  gridActions,
  setPickedArtifacts,
  setNewColDraft,
  gridRemovals,
  setQuestionSets,
  exportSaveReason,
  canSaveExport,
}: GridHeaderProps) {
  const { renameDoneRef, handleRename } = gridActions;

  return (
    <header className="flex items-center justify-between gap-3 max-[680px]:gap-2 px-4 py-2.5 max-[680px]:px-3 max-[680px]:py-2 border-b border-[var(--line)] bg-[var(--card)] flex-wrap max-[680px]:flex-nowrap">
      <GridTitleBar
        navigate={navigate}
        grid={grid}
        renaming={renaming}
        setRenaming={setRenaming}
        renameVal={renameVal}
        setRenameVal={setRenameVal}
        renameDoneRef={renameDoneRef}
        handleRename={handleRename}
      />

      <GridHeaderActions
        navigate={navigate}
        review={review}
        setSaveSetOpen={setSaveSetOpen}
        selected={selected}
        setAddFilesOpen={setAddFilesOpen}
        setAddColOpen={setAddColOpen}
        grid={grid}
        rows={rows}
        progress={progress}
        columns={columns}
        gridActions={gridActions}
        setPickedArtifacts={setPickedArtifacts}
        setNewColDraft={setNewColDraft}
        gridRemovals={gridRemovals}
        setQuestionSets={setQuestionSets}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
      />
    </header>
  );
}
