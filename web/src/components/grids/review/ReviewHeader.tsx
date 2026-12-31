import { Button } from "@/components/ui/Button";
import type { EvidenceContext } from "@/components/viewers/evidence/evidence-viewer-types";
import type { EvidenceRef } from "@/lib/api";
import { checkedCount, attentionCount, isAlertCell } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  ExternalLink,
  Flag,
} from "lucide-react";
import { useReviewNavigation } from "./hooks/useReviewNavigation";
import type { Dispatch, SetStateAction } from "react";

type ReviewHeaderProps = {
  grid: GridDetail;
  rows: GridRow[];
  openEvidence: (evidence: EvidenceRef, context: EvidenceContext) => void;
  columns: GridColumn[];
  row: GridRow;
  rowIdx: number;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
  total: number;
  done: number;
};
type ReviewQuestionPickerProps = {
  rows: GridRow[];
  columns: GridColumn[];
  row: GridRow;
  rowIdx: number;
  filesOpen: boolean;
  setFilesOpen: Dispatch<SetStateAction<boolean>>;
  openFile: (r: GridRow | null | undefined) => void;
};

type FileChoicesProps = {
  rows: GridRow[];
  columns: GridColumn[];
  row: GridRow;
  setFilesOpen: Dispatch<SetStateAction<boolean>>;
  openFile: (r: GridRow | null | undefined) => void;
};

function FileChoices({ rows, columns, row, setFilesOpen, openFile }: FileChoicesProps) {
  return (
    <>
      <div className="fixed inset-0 z-[1]" onClick={() => setFilesOpen(false)} />
      <ul
        aria-label="Files"
        className="absolute top-[calc(100%+6px)] left-[34px] z-[2] w-[min(440px,calc(100vw-48px))] max-[820px]:fixed max-[820px]:top-[calc(52px+env(safe-area-inset-top))] max-[820px]:left-2 max-[820px]:right-2 max-[820px]:w-auto max-h-[min(60vh,520px)] m-0 p-1.5 overflow-y-auto list-none border border-[var(--line)] rounded-xl bg-[var(--popover)] shadow-[var(--shadow-float)]"
      >
        {rows.map((r) => {
          const n = checkedCount(r, columns);
          const attn = attentionCount(r, columns);
          const hasAlert = attn > 0 && columns.some((c) => isAlertCell(r, c.column_id));
          return (
            <li key={r.row_id}>
              <button
                type="button"
                className={cn(
                  "flex items-center gap-2.5 w-full px-2.5 py-2 border-0 rounded-lg bg-transparent text-[var(--text)] text-[13px] text-left cursor-pointer hover:bg-[var(--hover)]",
                  r === row && "bg-[var(--hover)]",
                )}
                onClick={() => openFile(r)}
              >
                {n === columns.length ? (
                  <Check size={14} className="flex-none text-[var(--ok)]" />
                ) : attn > 0 ? (
                  <Flag
                    size={13}
                    className={cn(
                      "flex-none",
                      hasAlert ? "text-[var(--alert-ink)]" : "text-[var(--warn-ink)]",
                    )}
                  />
                ) : (
                  <Circle size={14} className="flex-none text-[var(--muted-text)]" />
                )}
                <span className="truncate">{r.name}</span>
                {attn > 0 && (
                  <span
                    className={cn(
                      "flex-none text-[11px] font-semibold px-1.5 py-px rounded-full border",
                      hasAlert
                        ? "text-[var(--alert-ink)] bg-[var(--alert-bg)] border-[var(--alert-line)]"
                        : "text-[var(--warn-ink)] bg-[var(--warn-bg)] border-[var(--warn-line)]",
                    )}
                  >
                    {attn} {attn === 1 ? "needs a look" : "need a look"}
                  </span>
                )}
                <span className="lbl ml-auto flex-none tabular-nums">
                  {n}/{columns.length}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function ReviewQuestionPicker({
  rows,
  columns,
  row,
  rowIdx,
  filesOpen,
  setFilesOpen,
  openFile,
}: ReviewQuestionPickerProps) {
  return (
    <div className="relative flex items-center gap-0.5 flex-1 min-w-0">
      <Button
        size="icon"
        variant="ghost"
        className="shrink-0"
        aria-label="Previous file"
        title="Previous file ( [ )"
        disabled={rowIdx <= 0}
        onClick={() => openFile(rows[rowIdx - 1])}
      >
        <ChevronLeft size={16} />
      </Button>
      <button
        type="button"
        className={cn(
          "inline-flex items-center gap-2 min-w-0 h-[34px] px-2.5 max-[820px]:px-1.5 border-0 rounded-lg bg-transparent text-[var(--text)] text-sm cursor-pointer hover:bg-[var(--hover)]",
          filesOpen && "bg-[var(--hover)]",
        )}
        aria-expanded={filesOpen}
        title={row.name}
        onClick={() => setFilesOpen((o) => !o)}
      >
        <strong className="truncate font-semibold">{row.name}</strong>
        <span className="lbl flex-none">
          {rowIdx + 1} of {rows.length}
        </span>
        <ChevronDown size={14} className="flex-none" />
      </button>
      <Button
        size="icon"
        variant="ghost"
        className="shrink-0"
        aria-label="Next file"
        title="Next file ( ] )"
        disabled={rowIdx >= rows.length - 1}
        onClick={() => openFile(rows[rowIdx + 1])}
      >
        <ChevronRight size={16} />
      </Button>
      {filesOpen && (
        <FileChoices
          rows={rows}
          columns={columns}
          row={row}
          setFilesOpen={setFilesOpen}
          openFile={openFile}
        />
      )}
    </div>
  );
}

export function ReviewHeader({
  grid,
  rows,
  openEvidence,
  columns,
  row,
  rowIdx,
  reviewNavigation,
  close,
  total,
  done,
}: ReviewHeaderProps) {
  const { filesOpen, setFilesOpen, openFile } = reviewNavigation;

  return (
    <header className="flex items-center gap-3 max-[820px]:gap-1.5 min-h-[52px] px-3.5 py-2 max-[820px]:px-2 max-[820px]:py-1.5 max-[820px]:pt-[max(6px,env(safe-area-inset-top))] border-b border-[var(--line)] bg-[var(--card)]">
      <Button size="sm" variant="ghost" onClick={close} title="Back to the table (Esc)">
        <ArrowLeft size={15} /> <span className="hide-sm">Table</span>
      </Button>
      <ReviewQuestionPicker
        rows={rows}
        columns={columns}
        row={row}
        rowIdx={rowIdx}
        filesOpen={filesOpen}
        setFilesOpen={setFilesOpen}
        openFile={openFile}
      />
      <div
        className="grid-review-progress flex items-center gap-2.5 whitespace-nowrap tabular-nums max-sm:hidden"
        title={`${done} of ${total} answers in this data room checked by a person`}
      >
        <span className="lbl">
          {done} of {total} checked
        </span>
        <progress className="max-[820px]:hidden" max={total || 1} value={done} aria-label="Answers checked" />
      </div>
      <Button
        size="sm"
        variant="ghost"
        title="Comments, versions, extracted text and download"
        onClick={() =>
          openEvidence(
            { server: "room_files", object_ref: row.artifact_id, artifact_id: row.artifact_id },
            { spaceId: grid.space_id },
          )
        }
      >
        <ExternalLink size={13} /> <span className="hide-sm">File details</span>
      </Button>
    </header>
  );
}
