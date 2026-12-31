import { Button } from "@/components/ui/Button";
import type { GridDetail, GridColumn, GridRow } from "@/lib/grids/grid-types";
import { FilePlus } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { CellInspector } from "../cell/CellInspector";
import type { ReviewPlace } from "../review/grid-review-types";
import type { SortState } from "./grid-types";
import { GridScrollArea } from "./GridScrollArea";
import { useGridTable } from "./hooks/useGridTable";

type GridPhoneRowsProps = {
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  columns: GridColumn[];
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
};
export function GridPhoneRows({ setAddFilesOpen, grid, columns, setPickedArtifacts }: GridPhoneRowsProps) {
  return (
    <div className="grids-scroll flex-1 overflow-y-auto px-7 pt-6 pb-10">
      <div className="max-w-[1120px] mx-auto px-6 py-10 text-center flex flex-col items-center gap-2.5">
        <FilePlus size={28} className="text-[var(--muted-text)]" />
        <h2 className="m-0 text-base font-semibold text-[var(--text)]">No files in this grid yet</h2>
        <p className="m-0 max-w-[440px] text-[13px] text-[var(--muted-text)] leading-normal">
          Add files from {grid.space_name} or upload a batch to start answering your {columns.length}{" "}
          questions.
        </p>
        {grid.can_ask && (
          <Button
            variant="accent"
            onClick={() => {
              setPickedArtifacts([]);
              setAddFilesOpen(true);
            }}
          >
            <FilePlus size={14} /> Add files
          </Button>
        )}
      </div>
    </div>
  );
}
type GridBodyProps = {
  gridId: string;
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  setAddFilesOpen: Dispatch<SetStateAction<boolean>>;
  grid: GridDetail;
  rows: GridRow[];
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  sort: SortState;
  filteredRows: GridRow[];
  gridTable: ReturnType<typeof useGridTable>;
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  setPickedArtifacts: Dispatch<SetStateAction<string[]>>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  applyRows: (updated: GridRow[]) => void;
  selectedCellSig: string;
  openDoc: (row: GridRow) => void;
};
export function GridBody({
  gridId,
  review,
  selected,
  setSelected,
  setAddFilesOpen,
  grid,
  rows,
  setColMenu,
  columns,
  sort,
  filteredRows,
  gridTable,
  handleAskAgain,
  setPickedArtifacts,
  handleRemoveRow,
  applyRows,
  selectedCellSig,
  openDoc,
}: GridBodyProps) {
  return (
    <div className="flex-1 min-h-0 flex overflow-hidden relative">
      {rows.length === 0 ? (
        <GridPhoneRows
          setAddFilesOpen={setAddFilesOpen}
          grid={grid}
          columns={columns}
          setPickedArtifacts={setPickedArtifacts}
        />
      ) : (
        <GridScrollArea
          review={review}
          selected={selected}
          setSelected={setSelected}
          grid={grid}
          setColMenu={setColMenu}
          columns={columns}
          sort={sort}
          filteredRows={filteredRows}
          gridTable={gridTable}
          handleAskAgain={handleAskAgain}
          handleRemoveRow={handleRemoveRow}
          openDoc={openDoc}
        />
      )}

      {selected && (
        <CellInspector
          gridId={gridId}
          spaceId={grid.space_id}
          rowId={selected.rowId}
          columnId={selected.columnId}
          cellSignature={selectedCellSig}
          canEdit={grid.can_edit}
          canAsk={grid.can_ask}
          onClose={() => setSelected(null)}
          onRowsUpdated={applyRows}
          onAskAgain={handleAskAgain}
          onReview={() => review(selected)}
        />
      )}
    </div>
  );
}
