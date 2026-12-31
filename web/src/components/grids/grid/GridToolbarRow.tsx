import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import type { ValueFilter } from "@/lib/grids/grid-filter";
import type { GridRow, GridProgress, GridColumn } from "@/lib/grids/grid-types";
import type { Dispatch, SetStateAction } from "react";
import { ProgressBar } from "../shared/ProgressBar";
import type { SortState, QuickFilter } from "./grid-types";
import { GridToolbar } from "./GridToolbar";

type GridToolbarRowProps = {
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  filterColId: string;
  setFilterColId: Dispatch<SetStateAction<string>>;
  filterCol: GridColumn | undefined;
  filterVal: string;
  setFilterVal: Dispatch<SetStateAction<string>>;
  valueTest: ValueFilter | null;
  sort: SortState;
  setSort: Dispatch<SetStateAction<SortState>>;
  fileQuery: string;
  setFileQuery: Dispatch<SetStateAction<string>>;
  quickFilter: QuickFilter;
  setQuickFilter: Dispatch<SetStateAction<QuickFilter>>;
  pct: number;
  toCheck: number;
};
export function GridToolbarRow({
  rows,
  progress,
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
  pct,
  toCheck,
}: GridToolbarRowProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 px-4 py-2 max-[680px]:px-3 max-[680px]:py-1.5 max-[680px]:gap-1.5 border-b border-[var(--line)] bg-[var(--panel)] flex-wrap">
      <GridToolbar
        rows={rows}
        progress={progress}
        columns={columns}
        filterColId={filterColId}
        setFilterColId={setFilterColId}
        filterCol={filterCol}
        filterVal={filterVal}
        setFilterVal={setFilterVal}
        valueTest={valueTest}
        fileQuery={fileQuery}
        setFileQuery={setFileQuery}
        quickFilter={quickFilter}
        setQuickFilter={setQuickFilter}
        sort={sort}
        setSort={setSort}
        toCheck={toCheck}
      />

      <div
        className="flex items-center gap-2 text-xs text-[var(--muted-text)] whitespace-nowrap"
        data-testid="grid-progress-summary"
      >
        {progress.open > 0 && <MatrixLoader size={12} active />}
        <span>
          {progress.files === 0
            ? "No files yet"
            : `${progress.files_done.toLocaleString()} of ${progress.files.toLocaleString()} files done`}
          {progress.flagged > 0 ? ` · ${progress.flagged.toLocaleString()} flagged` : ""}
        </span>
        {progress.files > 0 && <ProgressBar pct={pct} done={progress.open === 0} className="w-[84px]" />}
      </div>
    </div>
  );
}
