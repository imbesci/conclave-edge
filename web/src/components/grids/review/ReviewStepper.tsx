import { Button } from "@/components/ui/Button";
import { stepAttentionInFile } from "@/lib/grids/grid-review";
import type { GridColumn, GridRow } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { AlertTriangle, ChevronLeft, ChevronRight, Flag } from "lucide-react";

type ReviewStepperProps = {
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  goTo: (rowId: string, columnId: string, opts?: { focusQuestion?: boolean }) => void;
  fileAttentionCols: GridColumn[];
  fileHasAlert: boolean;
  activeAttentionIdx: number;
};

export function ReviewStepper({
  columns,
  row,
  column,
  goTo,
  fileAttentionCols,
  fileHasAlert,
  activeAttentionIdx,
}: ReviewStepperProps) {
  return (
    <div
      data-review-stepper
      className={cn(
        "flex items-center justify-between gap-2 mx-2.5 mt-2 mb-0.5 max-[820px]:mt-1.5 max-[820px]:mb-0 py-1 pr-1.5 pl-2.5 max-[820px]:py-[3px] max-[820px]:pl-[9px] rounded-[10px] border text-xs font-[560]",
        fileHasAlert
          ? "border-[var(--alert-line)] bg-[color-mix(in_srgb,var(--alert-bg)_72%,transparent)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_72%,transparent)] text-[var(--warn-ink)]",
      )}
    >
      <span className="inline-flex items-center gap-1.5 min-w-0">
        {fileHasAlert ? <AlertTriangle size={13} /> : <Flag size={13} />}
        {activeAttentionIdx >= 0
          ? `Issue ${activeAttentionIdx + 1} of ${fileAttentionCols.length}`
          : `${fileAttentionCols.length} ${fileAttentionCols.length === 1 ? "needs" : "need"} a look`}
      </span>
      <span className="inline-flex items-center gap-0.5 shrink-0">
        <Button
          size="icon"
          variant="ghost"
          className="w-7 h-7 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:h-8"
          disabled={fileAttentionCols.length === 1 && activeAttentionIdx === 0}
          aria-label="Previous flagged question"
          title="Previous flagged question"
          onClick={() => {
            const prev = stepAttentionInFile(row, columns, column.column_id, -1);
            if (prev) goTo(row.row_id, prev, { focusQuestion: true });
          }}
        >
          <ChevronLeft size={14} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="w-7 h-7 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:h-8"
          disabled={fileAttentionCols.length === 1 && activeAttentionIdx === 0}
          aria-label="Next flagged question"
          title="Next flagged question"
          onClick={() => {
            const next = stepAttentionInFile(row, columns, column.column_id, 1);
            if (next) goTo(row.row_id, next, { focusQuestion: true });
          }}
        >
          <ChevronRight size={14} />
        </Button>
      </span>
    </div>
  );
}
