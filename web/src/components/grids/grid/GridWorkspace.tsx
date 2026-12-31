import type { FeatureViewProps } from "@/lib/account/features";
import type { GridColumn, GridDetail, GridRow } from "@/lib/grids/grid-types";
import { useGridCommands } from "./hooks/useGridCommands";
import { useGridState } from "./hooks/useGridState";
import type { Dispatch, SetStateAction } from "react";
import { GridReview } from "../review/GridReview";
import { GridBody } from "./GridBody";

import { ColumnMenu } from "./ColumnMenu";
import { GridDialogs } from "./GridDialogs";
import { GridTop, GridExportNotice, GridToolbarSection } from "./GridTop";

export type GridWorkspaceProps = {
  props: FeatureViewProps & {
    gridId: string;
    reviewing?: boolean;
    signInCount?: number;
    onAuthExpired?: () => void;
  };
  gridState: ReturnType<typeof useGridState>;
  grid: GridDetail;
  gridCommands: ReturnType<typeof useGridCommands>;
  pct: number;
  existingArtifactIds: Set<string>;
  toCheck: number;
  applyRows: (updated: GridRow[]) => void;
  exportSaveReason: string;
  canSaveExport: boolean;
  selectedCellSig: string;
  openDoc: (row: GridRow) => void;
};
type GridBodySectionProps = {
  gridState: GridWorkspaceProps["gridState"];
  grid: GridDetail;
  gridCommands: GridWorkspaceProps["gridCommands"];
  applyRows: (updated: GridRow[]) => void;
  selectedCellSig: string;
  openDoc: (row: GridRow) => void;
  gridId: string;
  rows: GridRow[];
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
};
export function GridBodySection({
  gridState,
  grid,
  gridCommands,
  applyRows,
  selectedCellSig,
  openDoc,
  gridId,
  rows,
  setColMenu,
  handleAskAgain,
  handleRemoveRow,
}: GridBodySectionProps) {
  const { review, selected, setSelected, setAddFilesOpen, columns, sort, filteredRows } = gridState;
  const { gridTable, setPickedArtifacts } = gridCommands;
  return (
    <GridBody
      gridId={gridId}
      review={review}
      selected={selected}
      setSelected={setSelected}
      setAddFilesOpen={setAddFilesOpen}
      grid={grid}
      rows={rows}
      setColMenu={setColMenu}
      columns={columns}
      sort={sort}
      filteredRows={filteredRows}
      gridTable={gridTable}
      handleAskAgain={handleAskAgain}
      setPickedArtifacts={setPickedArtifacts}
      handleRemoveRow={handleRemoveRow}
      applyRows={applyRows}
      selectedCellSig={selectedCellSig}
      openDoc={openDoc}
    />
  );
}
type GridReviewSectionProps = {
  props: GridWorkspaceProps["props"];
  gridState: GridWorkspaceProps["gridState"];
  grid: GridDetail;
  applyRows: (updated: GridRow[]) => void;
  reviewRows: GridRow[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
};
export function GridReviewSection({
  props,
  gridState,
  grid,
  applyRows,
  reviewRows,
  handleAskAgain,
}: GridReviewSectionProps) {
  const { gridId, me, navigate } = props;
  const { reviewPlace, setReviewPlace, setSelected } = gridState;
  return (
    <GridReview
      grid={grid}
      me={me.principal_id}
      rows={reviewRows}
      place={reviewPlace}
      onPlace={setReviewPlace}
      onClose={() => {
        setSelected(null);
        navigate({ view: "grid", gridId });
      }}
      onRowsUpdated={applyRows}
      onAskAgain={handleAskAgain}
    />
  );
}
export function GridWorkspace({
  props,
  gridState,
  grid,
  gridCommands,
  pct,
  existingArtifactIds,
  toCheck,
  applyRows,
  exportSaveReason,
  canSaveExport,
  selectedCellSig,
  openDoc,
}: GridWorkspaceProps) {
  const { setEditCol, gridData, columnMenu, columns } = gridState;
  const { gridTable, gridActions, gridEdits, gridRemovals } = gridCommands;
  const { gridId, reviewing = false, navigate } = props;
  const { rows } = gridData;
  const { colMenu, setColMenu } = columnMenu;
  const { reviewRows } = gridTable;
  const { handleAskAgain } = gridActions;
  const { setNewColDraft, handleMoveCol } = gridEdits;
  const { handleRemoveCol, handleRemoveRow } = gridRemovals;
  return (
    <div className="grid-workspace h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
      <GridTop
        gridState={gridState}
        grid={grid}
        gridCommands={gridCommands}
        exportSaveReason={exportSaveReason}
        canSaveExport={canSaveExport}
        navigate={navigate}
        setNewColDraft={setNewColDraft}
      />

      {(grid.notice || exportSaveReason) && (
        <GridExportNotice grid={grid} exportSaveReason={exportSaveReason} />
      )}

      <GridToolbarSection gridState={gridState} pct={pct} toCheck={toCheck} />

      <GridBodySection
        gridState={gridState}
        grid={grid}
        gridCommands={gridCommands}
        applyRows={applyRows}
        selectedCellSig={selectedCellSig}
        openDoc={openDoc}
        gridId={gridId}
        rows={rows}
        setColMenu={setColMenu}
        handleAskAgain={handleAskAgain}
        handleRemoveRow={handleRemoveRow}
      />

      {reviewing && rows.length > 0 && columns.length > 0 && (
        <GridReviewSection
          props={props}
          gridState={gridState}
          grid={grid}
          applyRows={applyRows}
          reviewRows={reviewRows}
          handleAskAgain={handleAskAgain}
        />
      )}

      {colMenu && (
        <ColumnMenu
          setEditCol={setEditCol}
          grid={grid}
          colMenu={colMenu}
          setColMenu={setColMenu}
          columns={columns}
          handleAskAgain={handleAskAgain}
          handleMoveCol={handleMoveCol}
          handleRemoveCol={handleRemoveCol}
        />
      )}

      <GridDialogs
        gridState={gridState}
        grid={grid}
        gridCommands={gridCommands}
        existingArtifactIds={existingArtifactIds}
      />
    </div>
  );
}
