import { AlertTriangle } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import type { FeatureViewProps } from "@/lib/account/features";
import { valueFilter } from "@/lib/grids/grid-filter";
import { needsCheck } from "@/lib/grids/grid-review";
import { type GridQuestion, type GridRow, type QuestionSet } from "@/lib/grids/grid-types";
import { useOpenEvidence } from "@/components/viewers/evidence/EvidenceLink";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { GridReview } from "../review/GridReview";
import { type ReviewPlace } from "../review/grid-review-types";
import { SingleQuestionForm } from "../questions/QuestionEditor";
import { GridDialog } from "../shared/GridDialog";
import { useGridTable } from "./hooks/useGridTable";
import type { QuickFilter, SortState } from "./grid-types";
import { buildSelectedCellSig } from "./grid-helpers";
import { useFilteredRows } from "./hooks/useFilteredRows";
import { useColumnMenu } from "./hooks/useColumnMenu";
import { GridAccessLost, GridShell } from "./GridShell";
import { useGridData } from "./hooks/useGridData";
import { useGridActions } from "./hooks/useGridActions";
import { useGridEdits } from "./hooks/useGridEdits";
import { useGridRemovals } from "./hooks/useGridRemovals";
import { GridLoadProblem } from "./GridLoadProblem";
import { GridHeader } from "./GridHeader";
import { GridBody } from "./GridBody";
import { ColumnMenu } from "./ColumnMenu";
import { AddFilesDialog } from "./AddFilesDialog";
import { AddQuestionDialog } from "./AddQuestionDialog";
import { SaveQuestionSetDialog } from "./SaveQuestionSetDialog";
import { GridToolbarRow } from "./GridToolbarRow";

type EditQuestionDialogProps = {
  editCol: { columnId: string; draft: GridQuestion } | null;
  setEditCol: Dispatch<SetStateAction<{ columnId: string; draft: GridQuestion } | null>>;
  savingCol: boolean;
  handleSaveEditCol: () => Promise<void>;
};

function EditQuestionDialog({ editCol, setEditCol, savingCol, handleSaveEditCol }: EditQuestionDialogProps) {
  return (
    <GridDialog
      open={Boolean(editCol)}
      onClose={() => setEditCol(null)}
      title="Edit question"
      ariaLabel="Edit question"
    >
      {editCol && (
        <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
          <div className="lbl">
            Changes to flag rules take effect immediately. Existing answers stay until you ask this question
            again.
          </div>
          <SingleQuestionForm
            value={editCol.draft}
            onChange={(next) => setEditCol({ ...editCol, draft: next })}
            lockTypeAndUnit
            submitLabel={savingCol ? "Saving…" : "Save changes"}
            onSubmit={() => void handleSaveEditCol()}
            onCancel={() => setEditCol(null)}
          />
        </div>
      )}
    </GridDialog>
  );
}

export function GridView({
  gridId,
  reviewing = false,
  me,
  navigate,
  signInCount = 0,
  onAuthExpired,
}: FeatureViewProps & {
  gridId: string;
  reviewing?: boolean;
  signInCount?: number;
  onAuthExpired?: () => void;
}) {
  const openEvidence = useOpenEvidence();
  const onAuthExpiredRef = useRef(onAuthExpired);
  onAuthExpiredRef.current = onAuthExpired;
  const [reviewPlace, setReviewPlace] = useState<ReviewPlace | null>(null);
  const review = (place?: ReviewPlace | null) => {
    if (place) setReviewPlace(place);
    navigate({ view: "grid", gridId, review: true });
  };
  const [saveSetOpen, setSaveSetOpen] = useState(false);
  const [selected, setSelected] = useState<{ rowId: string; columnId: string } | null>(null);
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [addColOpen, setAddColOpen] = useState(false);
  const [editCol, setEditCol] = useState<{ columnId: string; draft: GridQuestion } | null>(null);
  useEffect(() => {
    if (selected || addFilesOpen || addColOpen || editCol || saveSetOpen) closeEvidencePanel();
  }, [selected?.rowId, selected?.columnId, addFilesOpen, addColOpen, editCol, saveSetOpen]);
  const gridData = useGridData(gridId, signInCount, onAuthExpiredRef, setSelected);
  const { grid, rows, setRows, progress, loading, error, accessLost, loadFull, refreshChanges } = gridData;
  const { colMenu, setColMenu } = useColumnMenu();
  const columns = grid?.columns ?? [];
  const [filterColId, setFilterColId] = useState("");
  const filterCol = filterColId ? columns.find((c) => c.column_id === filterColId) : undefined;
  const [filterVal, setFilterVal] = useState("");
  const valueTest = useMemo(
    () => (filterCol ? valueFilter(filterVal, filterCol) : null),
    [filterCol, filterVal],
  );
  const [sort, setSort] = useState<SortState>(null);
  const [fileQuery, setFileQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const filteredRows = useFilteredRows({ rows, columns, filterCol, valueTest, fileQuery, quickFilter, sort });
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
  const { reviewRows } = gridTable;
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
  const { addingFiles, handleConfirmAddFiles, setNewColDraft, savingCol, handleSaveEditCol, handleMoveCol } =
    gridEdits;
  const gridRemovals = useGridRemovals({
    gridId,
    selected,
    setSelected,
    setSaveSetOpen,
    grid,
    loadFull,
    columns,
  });
  const { handleRemoveCol, handleRemoveRow } = gridRemovals;
  const [questionSets, setQuestionSets] = useState<QuestionSet[]>([]);
  const [filesReload, setFilesReload] = useState(0);
  if (accessLost) {
    return <GridAccessLost navigate={navigate} />;
  }
  if (loading) {
    return (
      <GridShell>
        <ThinkingState
          status="thinking"
          title="Loading review grid"
          showTimer={false}
          collapsible={false}
          steps={[{ id: "grid-load", label: "Loading files and extracted answers…", status: "active" }]}
        />
      </GridShell>
    );
  }
  if (error || !grid) {
    return GridLoadProblem(navigate, error, loadFull);
  }
  const pct = progress.files > 0 ? Math.round((progress.files_done / progress.files) * 100) : 100;
  const existingArtifactIds = new Set(rows.map((r) => r.artifact_id));
  const toCheck = rows.reduce((n, r) => n + columns.filter((c) => needsCheck(r, c.column_id)).length, 0);
  const applyRows = (updated: GridRow[]) => {
    const byId = new Map(updated.map((r) => [r.row_id, r]));
    setRows((prev) => prev.map((r) => byId.get(r.row_id) ?? r));
    void refreshChanges();
  };
  const exportSaveReason = grid.export_save_reason || "";
  const canSaveExport = grid.can_save_export !== false && !exportSaveReason;
  const selectedCellSig = buildSelectedCellSig(selected, rows);
  const openDoc = (row: GridRow) =>
    openEvidence(
      { server: "room_files", object_ref: row.artifact_id, artifact_id: row.artifact_id },
      { spaceId: grid.space_id },
    );
  return (
    <div className="grid-workspace h-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg)]">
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

      {(grid.notice || exportSaveReason) && (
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
      )}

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

      {reviewing && rows.length > 0 && columns.length > 0 && (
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

      <AddFilesDialog
        addFilesOpen={addFilesOpen}
        setAddFilesOpen={setAddFilesOpen}
        grid={grid}
        pickedArtifacts={pickedArtifacts}
        setPickedArtifacts={setPickedArtifacts}
        addingFiles={addingFiles}
        handleConfirmAddFiles={handleConfirmAddFiles}
        filesReload={filesReload}
        setFilesReload={setFilesReload}
        existingArtifactIds={existingArtifactIds}
      />

      <AddQuestionDialog
        addColOpen={addColOpen}
        setAddColOpen={setAddColOpen}
        gridEdits={gridEdits}
        questionSets={questionSets}
      />

      <EditQuestionDialog
        editCol={editCol}
        setEditCol={setEditCol}
        savingCol={savingCol}
        handleSaveEditCol={handleSaveEditCol}
      />

      <SaveQuestionSetDialog
        saveSetOpen={saveSetOpen}
        setSaveSetOpen={setSaveSetOpen}
        grid={grid}
        columns={columns}
        gridRemovals={gridRemovals}
      />
    </div>
  );
}
