import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { WorkspaceHeader } from "@/components/ui/WorkspaceHeader";
import type {
  GridColumn,
  GridDetail,
  GridProgress,
  GridQuestion,
  GridRow,
  QuestionSet,
} from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { ArrowLeft } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { GRID_INPUT } from "../shared/grid-styles";
import type { ReviewPlace } from "../review/grid-review-types";
import { GridHeaderActions } from "./GridHeaderActions";
import { useGridActions } from "./hooks/useGridActions";
import { useGridRemovals } from "./hooks/useGridRemovals";

type GridTitleProps = {
  grid: GridDetail;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameVal: string;
  setRenameVal: Dispatch<SetStateAction<string>>;
  renameDoneRef: RefObject<boolean>;
  handleRename: (e: React.FormEvent) => Promise<void>;
};
function GridTitle({
  grid,
  renaming,
  setRenaming,
  renameVal,
  setRenameVal,
  renameDoneRef,
  handleRename,
}: GridTitleProps) {
  if (renaming) {
    return (
      <form onSubmit={(e) => void handleRename(e)} className="flex-[0_1_300px] min-w-0">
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
    );
  }
  return (
    <button
      type="button"
      className="max-w-[min(360px,100%)] min-w-0 cursor-pointer truncate rounded-md border-0 bg-transparent px-1.5 py-0.5 text-left text-[15px] font-semibold tracking-[-0.015em] text-foreground transition-colors hover:bg-accent"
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
    <WorkspaceHeader
      leading={
        <Button
          size="icon"
          variant="ghost"
          className="hidden shrink-0 max-[740px]:inline-flex"
          title="Back to Data rooms"
          aria-label="Back to Data rooms"
          onClick={() => navigate({ view: "grids" })}
        >
          <ArrowLeft size={16} />
        </Button>
      }
      breadcrumbs={[
        { label: "Data rooms", onClick: () => navigate({ view: "grids" }) },
        {
          label: grid.space_name,
          title: `Open ${grid.space_name}`,
          onClick: () => navigate({ view: "space", spaceId: grid.space_id }),
        },
      ]}
      title={
        <GridTitle
          grid={grid}
          renaming={renaming}
          setRenaming={setRenaming}
          renameVal={renameVal}
          setRenameVal={setRenameVal}
          renameDoneRef={renameDoneRef}
          handleRename={handleRename}
        />
      }
      meta={
        grid.agent_made_for ? (
          <Badge variant="outline" className="max-[960px]:hidden">
            Agent setup · {grid.agent_made_for}
          </Badge>
        ) : undefined
      }
      actions={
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
      }
    />
  );
}
