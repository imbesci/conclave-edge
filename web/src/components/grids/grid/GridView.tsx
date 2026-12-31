import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import type { FeatureViewProps } from "@/lib/account/features";
import { needsCheck } from "@/lib/grids/grid-review";
import type { GridRow } from "@/lib/grids/grid-types";
import { buildSelectedCellSig } from "./grid-helpers";
import { GridAccessLost, GridShell } from "./GridShell";
import { GridLoadProblem } from "./GridLoadProblem";
import { useGridState } from "./hooks/useGridState";
import { useGridCommands } from "./hooks/useGridCommands";
import { GridWorkspace } from "./GridWorkspace";

export function GridView(
  props: FeatureViewProps & {
    gridId: string;
    reviewing?: boolean;
    signInCount?: number;
    onAuthExpired?: () => void;
  },
) {
  const { gridId, navigate, signInCount = 0, onAuthExpired } = props;
  const gridState = useGridState(gridId, navigate, signInCount, onAuthExpired);
  const { openEvidence, selected, gridData, columns } = gridState;
  const { grid, rows, setRows, progress, loading, error, accessLost, loadFull, refreshChanges } = gridData;
  const gridCommands = useGridCommands(props, gridState);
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
    <GridWorkspace
      props={props}
      gridState={gridState}
      grid={grid}
      gridCommands={gridCommands}
      pct={pct}
      existingArtifactIds={existingArtifactIds}
      toCheck={toCheck}
      applyRows={applyRows}
      exportSaveReason={exportSaveReason}
      canSaveExport={canSaveExport}
      selectedCellSig={selectedCellSig}
      openDoc={openDoc}
    />
  );
}
