import { needsAttention } from "@/lib/grids/grid-review";
import type { GridColumn, GridRow } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { useReviewNavigation } from "./hooks/useReviewNavigation";

export const SEG_BTN =
  "inline-flex items-center justify-center gap-[5px] min-h-[30px] [@media(pointer:coarse)]:min-h-[34px] px-[7px] border-0 rounded-[7px] bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-[560] cursor-pointer whitespace-nowrap overflow-hidden text-ellipsis transition-colors hover:text-[var(--text)]";
export const SEG_BTN_ON = "bg-[var(--card)] text-[var(--text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]";
type ReviewProgressProps = {
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  fileChecked: number;
  fileUnchecked: number;
  fileAttentionCols: GridColumn[];
  fileHasAlert: boolean;
};
export function ReviewProgress({
  columns,
  row,
  column,
  reviewNavigation,
  fileChecked,
  fileUnchecked,
  fileAttentionCols,
  fileHasAlert,
}: ReviewProgressProps) {
  const { goTo, filterMode, setFilterMode } = reviewNavigation;

  return (
    <div className="flex flex-col gap-[9px] px-3.5 pt-3 pb-[11px] max-[820px]:px-2.5 max-[820px]:py-2 max-[820px]:gap-1.5 text-[13px] border-b border-[var(--line)]">
      <div className="flex items-baseline gap-1.5 flex-wrap max-[820px]:hidden">
        <strong>
          {fileChecked} of {columns.length} checked
        </strong>
        <span className="lbl">in this file</span>
      </div>
      <div
        className="grid grid-cols-3 gap-[3px] p-[3px] rounded-[10px] bg-[var(--surface-subtle)] border border-[var(--line)]"
        role="group"
        aria-label="Filter questions"
        data-review-filter
      >
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "all" && SEG_BTN_ON)}
          aria-pressed={filterMode === "all"}
          onClick={() => setFilterMode("all")}
        >
          All <span className="text-[11px] tabular-nums">{columns.length}</span>
        </button>
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "unchecked" && SEG_BTN_ON)}
          aria-pressed={filterMode === "unchecked"}
          onClick={() => setFilterMode("unchecked")}
        >
          To check {fileUnchecked > 0 && <span className="text-[11px] tabular-nums">{fileUnchecked}</span>}
        </button>
        <button
          type="button"
          className={cn(SEG_BTN, filterMode === "attention" && SEG_BTN_ON)}
          aria-pressed={filterMode === "attention"}
          onClick={() => {
            setFilterMode("attention");
            if (fileAttentionCols.length > 0 && !needsAttention(row, column.column_id)) {
              goTo(row.row_id, fileAttentionCols[0]!.column_id, { focusQuestion: true });
            }
          }}
        >
          Needs a look{" "}
          {fileAttentionCols.length > 0 && (
            <span
              className={cn(
                "text-[11px] tabular-nums",
                filterMode !== "attention" &&
                  (fileHasAlert ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]"),
              )}
            >
              {fileAttentionCols.length}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
