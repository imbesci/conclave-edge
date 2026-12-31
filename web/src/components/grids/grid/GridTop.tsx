import type { GridDetail, GridQuestion } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { AlertTriangle } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { GridHeader } from "./GridHeader";
import { GridToolbarRow } from "./GridToolbarRow";
import type { GridWorkspaceProps } from "./GridWorkspace";

type GridTopProps = {
  gridState: GridWorkspaceProps["gridState"];
  grid: GridDetail;
  gridCommands: GridWorkspaceProps["gridCommands"];
  exportSaveReason: string;
  canSaveExport: boolean;
  navigate: (route: AppRoute, replace?: boolean) => void;
  setNewColDraft: Dispatch<SetStateAction<GridQuestion>>;
};

export function GridTop({
  gridState,
  grid,
  gridCommands,
  exportSaveReason,
  canSaveExport,
  navigate,
  setNewColDraft,
}: GridTopProps) {
  const { review, setSaveSetOpen, selected, setAddFilesOpen, setAddColOpen, columns, gridData } = gridState;
  const {
    renameVal,
    setRenameVal,
    renaming,
    setRenaming,
    gridActions,
    setPickedArtifacts,
    gridRemovals,
    setQuestionSets,
  } = gridCommands;
  const { rows, progress } = gridData;
  return (
    <GridHeader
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
      renameVal={renameVal}
      setRenameVal={setRenameVal}
      renaming={renaming}
      setRenaming={setRenaming}
      gridActions={gridActions}
      setPickedArtifacts={setPickedArtifacts}
      setNewColDraft={setNewColDraft}
      gridRemovals={gridRemovals}
      setQuestionSets={setQuestionSets}
      exportSaveReason={exportSaveReason}
      canSaveExport={canSaveExport}
    />
  );
}
type GridExportNoticeProps = { grid: GridDetail; exportSaveReason: string };

export function GridExportNotice({ grid, exportSaveReason }: GridExportNoticeProps) {
  return (
    <div
      className="px-4 py-2 border-b border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)] text-[12.5px] flex items-start gap-2 [overflow-wrap:anywhere]"
      role="status"
      data-testid="grid-export-notice"
    >
      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
      <div className="flex flex-col gap-0.5 min-w-0">
        {grid.notice && <span>{grid.notice}</span>}
        {exportSaveReason && <span>{exportSaveReason}</span>}
      </div>
    </div>
  );
}
type GridToolbarSectionProps = { gridState: GridWorkspaceProps["gridState"]; pct: number; toCheck: number };

export function GridToolbarSection({ gridState, pct, toCheck }: GridToolbarSectionProps) {
  const {
    columns,
    filterColId,
    setFilterColId,
    filterCol,
    filterVal,
    setFilterVal,
    valueTest,
    sort,
    setSort,
    fileQuery,
    setFileQuery,
    quickFilter,
    setQuickFilter,
    gridData,
  } = gridState;
  const { rows, progress } = gridData;
  return (
    <GridToolbarRow
      rows={rows}
      progress={progress}
      columns={columns}
      filterColId={filterColId}
      setFilterColId={setFilterColId}
      filterCol={filterCol}
      filterVal={filterVal}
      setFilterVal={setFilterVal}
      valueTest={valueTest}
      sort={sort}
      setSort={setSort}
      fileQuery={fileQuery}
      setFileQuery={setFileQuery}
      quickFilter={quickFilter}
      setQuickFilter={setQuickFilter}
      pct={pct}
      toCheck={toCheck}
    />
  );
}
