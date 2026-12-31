import type { GridRow, GridColumn, GridCellBrief } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { Check, Flag, Loader2 } from "lucide-react";
import { CONF_DOT } from "../shared/grid-styles";
import { cellProof } from "./grid-helpers";
import { COL_WIDTH, SOURCE_CHIP } from "./grid-types";

type GridCellValueProps = { col: GridColumn; cell: GridCellBrief; isCheckFlag: boolean };

function GridCellValue({ col, cell, isCheckFlag }: GridCellValueProps) {
  return (
    <div className="flex items-center justify-between gap-1.5 min-w-0">
      {cell?.stated !== undefined ? (
        <span
          className={cn(
            "text-[12.5px] truncate min-w-0 flex-1",
            cell.stated === false ? "text-[var(--muted-text)] italic" : "text-[var(--text)]",
            col.answer_type === "number" && cell.stated && "tabular-nums font-medium",
          )}
        >
          {cell.text}
        </span>
      ) : cell?.state === "running" ? (
        <span className="text-[12.5px] text-[var(--muted-text)] italic truncate min-w-0 flex-1 inline-flex items-center gap-1">
          <Loader2 size={11} className="animate-spin" /> Reading…
        </span>
      ) : cell?.state === "failed" ? (
        <span className="text-[11.5px] text-[var(--alert-ink)] truncate min-w-0 flex-1">
          {cell.error || "Failed"}
        </span>
      ) : (
        <span className="text-[12.5px] text-[var(--muted-text)] italic truncate min-w-0 flex-1">
          {cell?.state === "queued" ? "Queued" : cell?.state === "cancelled" ? "Stopped" : "—"}
        </span>
      )}
      {cell?.flag && (
        <Flag
          size={11}
          role="img"
          className={cn("shrink-0", isCheckFlag ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]")}
          aria-label={cell.flag_reason || "Flagged"}
        />
      )}
    </div>
  );
}

export function GridDataCell({
  row,
  col,
  left,
  isSelected,
  onSelect,
  onReview,
}: {
  row: GridRow;
  col: GridColumn;
  left: number;
  isSelected: boolean;
  onSelect: () => void;
  onReview: () => void;
}) {
  const cell = row.cells[col.column_id];
  const isCheckFlag = cell?.flag === "check" || Boolean(cell?.check_failed);
  const isFlagged = Boolean(cell?.flag) && !isCheckFlag;
  const proof = cell ? cellProof(cell) : null;
  const tip = proof?.tip ?? "";

  return (
    <div
      role="gridcell"
      aria-selected={isSelected}
      className={cn(
        "grid-data-cell absolute top-0 h-[47px] px-2.5 py-[5px] border-r border-[var(--line)] flex flex-col justify-center gap-0.5 cursor-pointer overflow-hidden select-none bg-transparent hover:bg-[var(--hover)]",
        isFlagged && "bg-[var(--warn-bg)]",
        isCheckFlag && "bg-[var(--alert-bg)]",
        isSelected && "outline-2 outline-[var(--brand-accent)] -outline-offset-2 bg-[var(--accent-bg)] z-[5]",
      )}
      style={{ left, width: COL_WIDTH }}
      title={cell?.flag_reason || cell?.error || cell?.text || tip}
      onClick={onSelect}
    >
      <GridCellValue col={col} cell={cell} isCheckFlag={isCheckFlag} />

      {cell && (cell.where || proof?.shortLabel) && (
        <div className="flex items-center justify-between gap-1.5 min-w-0 text-[11px] text-[var(--muted-text)]">
          <span className="inline-flex items-center gap-1 min-w-0" title={tip}>
            {cell.checked_by_person ? (
              <Check size={11} className="text-[var(--ok)] shrink-0" />
            ) : proof && proof.tone !== "pending" ? (
              <span
                className={cn("w-[7px] h-[7px] rounded-full shrink-0 inline-block", CONF_DOT[proof.tone])}
              />
            ) : null}
            <span
              className={cn(
                "truncate",
                proof?.tone === "alert" && "text-[var(--alert-ink)] font-medium",
                proof?.tone === "warn" && "text-[var(--warn-ink)] font-medium",
              )}
            >
              {proof?.shortLabel ?? ""}
            </span>
          </span>
          {cell.where && (
            <button
              type="button"
              className={SOURCE_CHIP}
              title={`Check it in the document, ${cell.where}`}
              onClick={(e) => {
                e.stopPropagation();
                onReview();
              }}
            >
              {cell.where}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
