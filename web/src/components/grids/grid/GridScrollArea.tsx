import { Button } from "@/components/ui/Button";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReviewPlace } from "../review/grid-review-types";
import { PhoneRowCard } from "./PhoneRowCard";
import type { Dispatch, SetStateAction } from "react";
import { GridTable } from "./GridTable";
import type { SortState } from "./grid-types";
import { useGridTable } from "./hooks/useGridTable";

export function GridPhoneView({
  grid,
  filteredRows,
  columns,
  phoneRowIdx,
  onPhoneRowIdx,
  onSelect,
  onReview,
  onOpenFile,
  onRerunRow,
}: {
  grid: GridDetail;
  filteredRows: GridRow[];
  columns: GridColumn[];
  phoneRowIdx: number;
  onPhoneRowIdx: (idx: number) => void;
  onSelect: (p: { rowId: string; columnId: string }) => void;
  onReview: (p: ReviewPlace) => void;
  onOpenFile: (row: GridRow) => void;
  onRerunRow: (rowId: string) => void;
}) {
  const phoneRow = filteredRows[phoneRowIdx];
  return (
    <div
      className="hidden max-[680px]:flex flex-1 min-h-0 overflow-y-auto p-3 flex-col gap-2.5"
      data-testid="grid-phone-view"
    >
      {filteredRows.length === 0 ? (
        <div className="lbl p-3">No files match the current filter.</div>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <Button
              size="icon"
              variant="outline"
              aria-label="Previous file"
              disabled={phoneRowIdx <= 0}
              onClick={() => onPhoneRowIdx(Math.max(0, phoneRowIdx - 1))}
            >
              <ChevronLeft size={15} />
            </Button>
            <select
              className="grids-select flex-1 min-w-0 !max-w-none"
              aria-label="Choose file"
              value={phoneRowIdx}
              onChange={(e) => onPhoneRowIdx(Number(e.target.value))}
            >
              {filteredRows.map((r, i) => (
                <option key={r.row_id} value={i}>
                  {i + 1}/{filteredRows.length} · {r.name}
                </option>
              ))}
            </select>
            <Button
              size="icon"
              variant="outline"
              aria-label="Next file"
              disabled={phoneRowIdx >= filteredRows.length - 1}
              onClick={() => onPhoneRowIdx(Math.min(filteredRows.length - 1, phoneRowIdx + 1))}
            >
              <ChevronRight size={15} />
            </Button>
          </div>

          {phoneRow && (
            <PhoneRowCard
              grid={grid}
              columns={columns}
              onSelect={onSelect}
              onReview={onReview}
              onOpenFile={onOpenFile}
              onRerunRow={onRerunRow}
              phoneRow={phoneRow}
            />
          )}
        </>
      )}
    </div>
  );
}
type GridScrollAreaProps = {
  review: (place?: ReviewPlace | null) => void;
  selected: { rowId: string; columnId: string } | null;
  setSelected: Dispatch<SetStateAction<{ rowId: string; columnId: string } | null>>;
  grid: GridDetail;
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
  handleRemoveRow: (row: GridRow) => Promise<void>;
  openDoc: (row: GridRow) => void;
};
export function GridScrollArea({
  review,
  selected,
  setSelected,
  grid,
  setColMenu,
  columns,
  sort,
  filteredRows,
  gridTable,
  handleAskAgain,
  handleRemoveRow,
  openDoc,
}: GridScrollAreaProps) {
  const { phoneRowIdx, setPhoneRowIdx, setViewportEl, handleGridKeyDown } = gridTable;

  return (
    <>
      <div
        ref={setViewportEl}
        className="flex-1 min-w-0 min-h-0 overflow-auto relative outline-none bg-[var(--bg)] max-[680px]:hidden"
        tabIndex={0}
        role="grid"
        aria-label={grid.title}
        aria-rowcount={filteredRows.length + 1}
        aria-colcount={columns.length + 1}
        onKeyDown={handleGridKeyDown}
      >
        <GridTable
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
      </div>

      <GridPhoneView
        grid={grid}
        filteredRows={filteredRows}
        columns={columns}
        phoneRowIdx={phoneRowIdx}
        onPhoneRowIdx={setPhoneRowIdx}
        onSelect={setSelected}
        onReview={review}
        onOpenFile={openDoc}
        onRerunRow={(id) => void handleAskAgain({ row_ids: [id] })}
      />
    </>
  );
}
