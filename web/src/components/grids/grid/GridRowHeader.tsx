import { Button } from "@/components/ui/Button";
import { nextInFile, checkedCount } from "@/lib/grids/grid-review";
import type { GridDetail, GridColumn, GridRow } from "@/lib/grids/grid-types";
import { FileText, RefreshCw, Trash2 } from "lucide-react";
import type { ReviewPlace } from "../review/grid-review-types";
import { FIRST_COL_WIDTH } from "./grid-types";

type GridRowHeaderProps = {
  review: (place?: ReviewPlace | null) => void;
  grid: GridDetail;
  columns: GridColumn[];
  handleAskAgain: (opts: {
    row_ids?: string[];
    column_ids?: string[];
    only?: "all" | "failed" | "flagged" | "not_stated";
    replace_corrections?: boolean;
  }) => Promise<void>;
  handleRemoveRow: (row: GridRow) => Promise<void>;
  openDoc: (row: GridRow) => void;
  row: GridRow;
};

export function GridRowHeader({
  review,
  grid,
  columns,
  handleAskAgain,
  handleRemoveRow,
  openDoc,
  row,
}: GridRowHeaderProps) {
  return (
    <div
      className="sticky left-0 z-10 h-[47px] flex items-center justify-between gap-1.5 pl-3 pr-2.5 border-r border-[var(--line-strong)] bg-[inherit] min-w-0"
      role="rowheader"
      style={{ width: FIRST_COL_WIDTH }}
    >
      <div className="min-w-0 flex-1 flex flex-col gap-px">
        <button
          type="button"
          className="block max-w-full p-0 border-0 bg-transparent text-left cursor-pointer text-[12.5px] font-medium text-[var(--text)] truncate hover:underline"
          title={`Check ${row.name}`}
          onClick={() =>
            columns[0] &&
            review({
              rowId: row.row_id,
              columnId: nextInFile(row, columns, null) ?? columns[0].column_id,
            })
          }
        >
          {row.name}
        </button>
        <div className="text-[11px] text-[var(--muted-text)] flex items-center gap-1.5 overflow-hidden whitespace-nowrap">
          {row.text_state === "waiting" && <span>Waiting to read…</span>}
          {row.text_state === "reading" && (
            <span>Reading{row.pages_read ? ` p. ${row.pages_read}` : "…"}</span>
          )}
          {row.text_state === "no_text" && <span className="text-[var(--warn-ink)]">No text found</span>}
          {row.text_state === "failed" && <span className="text-[var(--alert-ink)]">Couldn&apos;t read</span>}
          {row.text_state === "ready" && (
            <span>
              {row.kind.toUpperCase()}
              {row.page_count ? ` · ${row.page_count.toLocaleString()}p` : ""}
            </span>
          )}
          {checkedCount(row, columns) > 0 && (
            <span>
              · {checkedCount(row, columns)}/{columns.length} checked
            </span>
          )}
          {row.notice && (
            <span title={row.notice} className="text-[var(--warn-ink)]">
              · Partial
            </span>
          )}
        </div>
      </div>
      <div className="hidden group-hover:inline-flex group-focus-within:inline-flex items-center gap-0.5 shrink-0">
        <Button
          size="icon"
          variant="ghost"
          className="w-6 h-6"
          title="Open document"
          aria-label={`Open ${row.name}`}
          onClick={() => openDoc(row)}
        >
          <FileText size={12} />
        </Button>
        {grid.can_ask && (
          <Button
            size="icon"
            variant="ghost"
            className="w-6 h-6"
            title="Ask all questions for this file again"
            aria-label={`Rerun ${row.name}`}
            onClick={() => void handleAskAgain({ row_ids: [row.row_id] })}
          >
            <RefreshCw size={12} />
          </Button>
        )}
        {grid.can_edit && (
          <Button
            size="icon"
            variant="ghost"
            className="w-6 h-6"
            title="Remove file from grid"
            aria-label={`Remove ${row.name}`}
            onClick={() => void handleRemoveRow(row)}
          >
            <Trash2 size={12} />
          </Button>
        )}
      </div>
    </div>
  );
}
