import { Button } from "@/components/ui/Button";
import type { GridDetail, GridColumn, GridRow, GridCellBrief } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import { Check, FileText, RefreshCw } from "lucide-react";
import type { ReviewPlace } from "../review/grid-review-types";
import { CONF_DOT } from "../shared/grid-styles";
import { cellProof } from "./grid-helpers";
import { SOURCE_CHIP } from "./grid-types";
import type { CellProofInfo } from "@/lib/grids/grid-review";

type PhoneRowCardProps = {
  grid: GridDetail;
  columns: GridColumn[];
  onSelect: (p: { rowId: string; columnId: string }) => void;
  onReview: (p: ReviewPlace) => void;
  onOpenFile: (row: GridRow) => void;
  onRerunRow: (rowId: string) => void;
  phoneRow: GridRow;
};
type PhoneRowCellProps = {
  onSelect: (p: { rowId: string; columnId: string }) => void;
  onReview: (p: ReviewPlace) => void;
  phoneRow: GridRow;
  col: GridColumn;
  cell: GridCellBrief;
  proof: CellProofInfo | null;
  isAlertCard: boolean;
  isWarnCard: boolean;
};

function PhoneRowCell({
  onSelect,
  onReview,
  phoneRow,
  col,
  cell,
  proof,
  isAlertCard,
  isWarnCard,
}: PhoneRowCellProps) {
  return (
    <div
      className={cn(
        "px-3 py-2.5 rounded-[10px] border flex flex-col gap-[5px] w-full",
        isAlertCard
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)]"
          : isWarnCard
            ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
            : "border-[var(--line)] bg-[var(--card)]",
      )}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <button
          type="button"
          className="inline-flex items-center gap-2 min-w-0 min-h-[28px] flex-1 p-0 border-0 bg-transparent text-left cursor-pointer font-[inherit]"
          onClick={() => onSelect({ rowId: phoneRow.row_id, columnId: col.column_id })}
        >
          <span className="lbl font-semibold">{col.title}</span>
          {proof?.shortLabel && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-text)] shrink-0">
              {cell?.checked_by_person ? (
                <Check size={11} className="text-[var(--ok)]" />
              ) : proof.tone !== "pending" ? (
                <span
                  className={cn("w-[7px] h-[7px] rounded-full shrink-0 inline-block", CONF_DOT[proof.tone])}
                />
              ) : null}
              <span
                className={cn(
                  proof.tone === "alert" && "text-[var(--alert-ink)] font-medium",
                  proof.tone === "warn" && "text-[var(--warn-ink)] font-medium",
                )}
              >
                {proof.shortLabel}
              </span>
            </span>
          )}
        </button>
        {cell?.where && (
          <button
            type="button"
            className={cn(
              SOURCE_CHIP,
              "min-h-[28px] min-w-[32px] px-2 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] inline-flex items-center justify-center",
            )}
            title={`Check it in the document, ${cell.where}`}
            onClick={() => onReview({ rowId: phoneRow.row_id, columnId: col.column_id })}
          >
            {cell.where}
          </button>
        )}
      </div>
      <button
        type="button"
        className="flex flex-col justify-center gap-1 w-full min-h-[28px] py-0.5 border-0 bg-transparent text-left cursor-pointer font-[inherit]"
        onClick={() => onSelect({ rowId: phoneRow.row_id, columnId: col.column_id })}
      >
        <div
          className={cn(
            "text-sm font-medium [overflow-wrap:anywhere]",
            cell?.stated === false ? "text-[var(--muted-text)] italic" : "text-[var(--text)]",
          )}
        >
          {cell?.text ||
            (cell?.state === "running"
              ? "Reading…"
              : cell?.state === "queued"
                ? "Queued"
                : cell?.error || "—")}
        </div>
        {cell?.flag_reason && (
          <div className={cn("text-xs", isAlertCard ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]")}>
            {cell.flag_reason}
          </div>
        )}
      </button>
    </div>
  );
}

export function PhoneRowCard({
  grid,
  columns,
  onSelect,
  onReview,
  onOpenFile,
  onRerunRow,
  phoneRow,
}: PhoneRowCardProps) {
  return (
    <>
      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
        <span className="lbl">
          {phoneRow.kind.toUpperCase()}
          {phoneRow.page_count ? ` · ${phoneRow.page_count} pages` : ""}
        </span>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => onOpenFile(phoneRow)}>
            <FileText size={12} /> Open file
          </Button>
          {grid.can_ask && (
            <Button size="sm" variant="ghost" onClick={() => onRerunRow(phoneRow.row_id)}>
              <RefreshCw size={12} /> Rerun
            </Button>
          )}
        </div>
      </div>

      {columns.map((col) => {
        const cell = phoneRow.cells[col.column_id];
        const proof = cell ? cellProof(cell) : null;
        const isAlertCard = cell?.flag === "check" || Boolean(cell?.check_failed);
        const isWarnCard = Boolean(cell?.flag) && !isAlertCard;
        return (
          <PhoneRowCell
            key={col.column_id}
            onSelect={onSelect}
            onReview={onReview}
            phoneRow={phoneRow}
            col={col}
            cell={cell}
            proof={proof}
            isAlertCard={isAlertCard}
            isWarnCard={isWarnCard}
          />
        );
      })}
    </>
  );
}
