import type { ValueFilter } from "@/lib/grids/grid-filter";
import type { GridRow, GridProgress, GridColumn } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { Search, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { GRID_INPUT } from "../shared/grid-styles";
import type { QuickFilter, SortState } from "./grid-types";

type GridToolbarProps = {
  rows: GridRow[];
  progress: GridProgress;
  columns: GridColumn[];
  filterColId: string;
  setFilterColId: Dispatch<SetStateAction<string>>;
  filterCol: GridColumn | undefined;
  filterVal: string;
  setFilterVal: Dispatch<SetStateAction<string>>;
  valueTest: ValueFilter | null;
  fileQuery: string;
  setFileQuery: Dispatch<SetStateAction<string>>;
  quickFilter: QuickFilter;
  setQuickFilter: Dispatch<SetStateAction<QuickFilter>>;
  sort: SortState;
  setSort: Dispatch<SetStateAction<SortState>>;
  toCheck: number;
};
type GridFilterSelectProps = {
  columns: GridColumn[];
  filterColId: string;
  setFilterColId: Dispatch<SetStateAction<string>>;
  filterCol: GridColumn | undefined;
  filterVal: string;
  setFilterVal: Dispatch<SetStateAction<string>>;
  valueTest: ValueFilter | null;
};

function GridFilterSelect({
  columns,
  filterColId,
  setFilterColId,
  filterCol,
  filterVal,
  setFilterVal,
  valueTest,
}: GridFilterSelectProps) {
  return (
    <>
      <select
        className="grids-select !max-w-[155px] max-[680px]:order-2 max-[680px]:!max-w-[132px] max-[680px]:shrink-0"
        aria-label="Filter by question column"
        value={filterColId}
        onChange={(e) => setFilterColId(e.target.value)}
      >
        <option value="">By column…</option>
        {columns.map((c) => (
          <option key={c.column_id} value={c.column_id}>
            {c.title}
          </option>
        ))}
      </select>
      {filterColId && (
        <div className="inline-flex items-center gap-1.5 max-[680px]:order-3 max-[680px]:basis-full">
          <input
            className={cn(GRID_INPUT, "w-[120px] max-[680px]:flex-1 max-[680px]:w-auto")}
            value={filterVal}
            onChange={(e) => setFilterVal(e.target.value)}
            placeholder={
              filterCol?.answer_type === "date"
                ? "e.g. > 1 Jun 2028"
                : filterCol?.answer_type === "number"
                  ? `e.g. > 5${filterCol.unit === "%" ? "%" : ""}`
                  : "e.g. Yes"
            }
            aria-label="Filter value"
            aria-invalid={Boolean(valueTest?.problem)}
            aria-describedby={valueTest?.problem ? "grid-filter-problem" : undefined}
          />
          {valueTest?.problem && (
            <span id="grid-filter-problem" className="lbl !text-[var(--warn-ink)] shrink-0" role="status">
              {valueTest.problem}
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function GridToolbar({
  rows,
  progress,
  columns,
  filterColId,
  setFilterColId,
  filterCol,
  filterVal,
  setFilterVal,
  valueTest,
  fileQuery,
  setFileQuery,
  quickFilter,
  setQuickFilter,
  sort,
  setSort,
  toCheck,
}: GridToolbarProps) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap min-w-0 max-[680px]:w-full">
      <div className="relative flex-[0_1_170px] max-w-[170px] max-[680px]:order-1 max-[680px]:flex-1 max-[680px]:min-w-[120px] max-[680px]:max-w-none min-w-0">
        <Search
          size={12}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-text)] pointer-events-none"
        />
        <input
          className={cn(GRID_INPUT, "pl-[30px]")}
          value={fileQuery}
          onChange={(e) => setFileQuery(e.target.value)}
          placeholder="Filter files…"
          aria-label="Filter files"
        />
      </div>
      <div
        className="seg max-[680px]:order-4 max-[680px]:w-full"
        role="group"
        aria-label="Which files to show"
      >
        {(
          [
            { id: "all", label: "All", n: rows.length },
            { id: "unchecked", label: "To check", n: toCheck },
            { id: "flagged", label: "Flagged", n: progress.flagged },
            { id: "unanswered", label: "Unanswered", n: 0 },
            { id: "failed", label: "Failed", n: progress.files_failed },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            className={cn(quickFilter === f.id && "on")}
            aria-pressed={quickFilter === f.id}
            onClick={() => setQuickFilter(f.id)}
          >
            {f.label}
            {f.n > 0 && <span className="seg-count">{f.n}</span>}
          </button>
        ))}
      </div>

      {columns.length > 0 && (
        <GridFilterSelect
          columns={columns}
          filterColId={filterColId}
          setFilterColId={setFilterColId}
          filterCol={filterCol}
          filterVal={filterVal}
          setFilterVal={setFilterVal}
          valueTest={valueTest}
        />
      )}

      {sort && (
        <button
          type="button"
          className="h-7 px-2.5 rounded-full border border-[var(--brand-accent)] bg-[var(--accent-bg)] text-[var(--accent-ink)] text-xs font-medium cursor-pointer inline-flex items-center gap-[5px]"
          onClick={() => setSort(null)}
          title="Clear sorting"
        >
          Sorted:{" "}
          {sort.key === "file" ? "File" : (columns.find((c) => c.column_id === sort.key)?.title ?? "")}{" "}
          {sort.dir === "asc" ? "↑" : "↓"}
          <X size={11} />
        </button>
      )}
    </div>
  );
}
