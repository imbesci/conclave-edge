import type { GridDetail, GridColumn, GridRow } from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import type { ReviewPlace } from "../review/grid-review-types";
import { COL_WIDTH, FIRST_COL_WIDTH, type SortState } from "./grid-types";
import { useGridTable } from "./hooks/useGridTable";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { ArrowDown, ArrowUp, MoreHorizontal } from "lucide-react";
import { GridRowHeader } from "./GridRowHeader";
import { GridDataCell } from "./GridDataCell";
import type { VirtualItem } from "@tanstack/react-virtual";

export type GridTableProps = {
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
type GridHeaderRowProps = {
  grid: GridDetail;
  setColMenu: Dispatch<SetStateAction<{ col: GridColumn; x: number; y: number } | null>>;
  columns: GridColumn[];
  sort: SortState;
  filteredRows: GridRow[];
  virtualCols: VirtualItem[];
  totalWidth: number;
  toggleSort: (key: "file" | string) => void;
};

function GridHeaderRow({
  grid,
  setColMenu,
  columns,
  sort,
  filteredRows,
  virtualCols,
  totalWidth,
  toggleSort,
}: GridHeaderRowProps) {
  return (
    <div
      className="sticky top-0 z-20 flex h-[44px] bg-[var(--panel)] border-b border-[var(--line-strong)]"
      role="row"
      style={{ width: totalWidth }}
    >
      <div
        className="sticky left-0 z-30 shrink-0 flex items-center justify-between gap-1.5 px-3 bg-[var(--panel)] border-r border-[var(--line-strong)] text-xs font-semibold text-[var(--muted-text)] select-none"
        role="columnheader"
        style={{ width: FIRST_COL_WIDTH }}
      >
        <button
          type="button"
          className="inline-flex items-center gap-1 min-w-0 flex-1 border-0 bg-transparent text-[var(--text)] text-xs font-semibold text-left cursor-pointer py-0.5"
          onClick={() => toggleSort("file")}
        >
          <span className="truncate">File ({filteredRows.length})</span>
          {sort?.key === "file" && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </button>
      </div>

      {virtualCols.map((vCol) => {
        const col = columns[vCol.index]!;
        return (
          <div
            key={col.column_id}
            role="columnheader"
            className="absolute top-0 h-[44px] flex items-center justify-between gap-1 pl-2.5 pr-2 border-r border-[var(--line)] bg-[var(--panel)] min-w-0"
            style={{ left: vCol.start, width: COL_WIDTH }}
            title={col.question}
          >
            <button
              type="button"
              className="inline-flex items-center gap-1 min-w-0 flex-1 border-0 bg-transparent text-[var(--text)] text-xs font-semibold text-left cursor-pointer py-0.5"
              onClick={() => toggleSort(col.column_id)}
            >
              <span className="truncate">{col.title}</span>
              {col.unit && (
                <span className="text-[11px] font-normal text-[var(--muted-text)] shrink-0">
                  ({col.unit})
                </span>
              )}
              {sort?.key === col.column_id &&
                (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
            </button>
            {grid.can_edit && (
              <Button
                size="icon"
                variant="ghost"
                className="w-6 h-6"
                aria-label={`Column options for ${col.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  setColMenu({
                    col,
                    x: Math.min(rect.left, window.innerWidth - 200),
                    y: rect.bottom + 4,
                  });
                }}
              >
                <MoreHorizontal size={13} />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function GridTable({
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
}: GridTableProps) {
  const { virtualRows, virtualCols, totalHeight, totalWidth, toggleSort } = gridTable;

  return (
    <div className="relative" style={{ width: totalWidth, height: totalHeight }}>
      <GridHeaderRow
        grid={grid}
        setColMenu={setColMenu}
        columns={columns}
        sort={sort}
        filteredRows={filteredRows}
        virtualCols={virtualCols}
        totalWidth={totalWidth}
        toggleSort={toggleSort}
      />

      {filteredRows.length === 0 ? (
        <div className="lbl px-[18px] py-7">No files match the current filter.</div>
      ) : (
        virtualRows.map((vRow) => {
          const row = filteredRows[vRow.index]!;
          return (
            <div
              key={row.row_id}
              role="row"
              className={cn(
                "group absolute left-0 h-[48px] border-b border-[var(--line)]",
                vRow.index % 2 === 1
                  ? "bg-[color-mix(in_srgb,var(--surface-subtle)_45%,var(--card))]"
                  : "bg-[var(--card)]",
              )}
              style={{ top: vRow.start, width: totalWidth }}
            >
              <GridRowHeader
                review={review}
                grid={grid}
                columns={columns}
                handleAskAgain={handleAskAgain}
                handleRemoveRow={handleRemoveRow}
                openDoc={openDoc}
                row={row}
              />

              {virtualCols.map((vCol) => {
                const col = columns[vCol.index]!;
                return (
                  <GridDataCell
                    key={col.column_id}
                    row={row}
                    col={col}
                    left={vCol.start}
                    isSelected={selected?.rowId === row.row_id && selected?.columnId === col.column_id}
                    onSelect={() => setSelected({ rowId: row.row_id, columnId: col.column_id })}
                    onReview={() => review({ rowId: row.row_id, columnId: col.column_id })}
                  />
                );
              })}
            </div>
          );
        })
      )}
    </div>
  );
}
