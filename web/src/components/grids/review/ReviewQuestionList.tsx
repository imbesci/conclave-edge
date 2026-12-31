import type { PdfSelection } from "@/components/review/pdf/pdf-document-types";
import { describeCellProof, nextAttentionInFile, nextInFile } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { ActiveAnswer } from "./ActiveAnswer";
import type { AskAgain } from "../cell/useCellAnswer";
import type { Passage } from "./grid-review-types";
import { useReviewNavigation } from "./hooks/useReviewNavigation";
import { useReviewPanel } from "./hooks/useReviewPanel";
import { AlertTriangle, CheckCircle2, Circle, Edit3, Flag, Loader2 } from "lucide-react";

type ReviewQuestionListProps = {
  grid: GridDetail;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  columns: GridColumn[];
  row: GridRow;
  column: GridColumn;
  reviewNavigation: ReturnType<typeof useReviewNavigation>;
  close: () => void;
  reviewPanel: ReturnType<typeof useReviewPanel>;
  placeKey: string;
  setPassage: Dispatch<SetStateAction<Passage | null>>;
  shown: Passage | null;
  useSelectionRef: RefObject<((s: PdfSelection) => void) | null>;
  passageFound: boolean;
  isPdf: boolean;
  following: GridRow | null;
};

export function ReviewQuestionList({
  grid,
  onRowsUpdated,
  onAskAgain,
  columns,
  row,
  column,
  reviewNavigation,
  close,
  reviewPanel,
  placeKey,
  setPassage,
  shown,
  useSelectionRef,
  passageFound,
  isPdf,
  following,
}: ReviewQuestionListProps) {
  const { goTo, filterMode, openFile } = reviewNavigation;
  const { listed, pdfRef, actionsRef } = reviewPanel;

  return (
    <ol className="flex-1 min-h-0 m-0 p-2 max-[820px]:pb-0 overflow-y-auto list-none">
      {listed.map((c) => (
        <li
          key={c.column_id}
          className={cn(
            "rounded-xl",
            c === column && "my-1 bg-[var(--surface-subtle)] shadow-[inset_0_0_0_1px_var(--line)]",
          )}
        >
          <QuestionRow
            row={row}
            column={c}
            active={c === column}
            onOpen={() => goTo(row.row_id, c.column_id)}
          />
          {c === column && (
            <ActiveAnswer
              key={placeKey}
              placeKey={placeKey}
              grid={grid}
              row={row}
              column={c}
              isPdf={isPdf}
              filterMode={filterMode}
              passage={shown}
              passageFound={passageFound}
              following={following}
              actionsRef={actionsRef}
              useSelectionRef={useSelectionRef}
              onPassage={setPassage}
              onFind={(words) => pdfRef.current?.find(words)}
              onRowsUpdated={onRowsUpdated}
              onAskAgain={onAskAgain}
              onNext={() => {
                const next =
                  filterMode === "attention"
                    ? nextAttentionInFile(row, columns, c.column_id)
                    : nextInFile(row, columns, c.column_id);
                if (next) goTo(row.row_id, next);
              }}
              onNextFile={() => openFile(following)}
              onDone={close}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
export function QuestionRow({
  row,
  column,
  active,
  onOpen,
}: {
  row: GridRow;
  column: GridColumn;
  active: boolean;
  onOpen: () => void;
}) {
  const cell = row.cells[column.column_id];
  const busy = cell?.state === "queued" || cell?.state === "running";
  const proof = describeCellProof({
    checkedByPerson: cell?.checked_by_person,
    flag: cell?.flag,
    flagReason: cell?.flag_reason,
    error: cell?.error,
    state: cell?.state,
    confidence: cell?.confidence ?? null,
    stated: cell?.stated ?? null,
    hasAnswer: cell?.stated !== undefined,
    checkFailed: Boolean(cell?.check_failed),
  });
  const status = proof.label || "Not checked";
  return (
    <button
      type="button"
      className={cn(
        "flex items-center gap-2.5 w-full min-h-[42px] px-3 py-2 border-0 rounded-xl bg-transparent text-[var(--text)] text-[13.5px] text-left cursor-pointer hover:bg-[var(--hover)]",
        active && "font-semibold",
      )}
      data-review-question
      aria-expanded={active}
      onClick={onOpen}
    >
      <span
        className={cn(
          "grid place-items-center flex-none w-4",
          proof.tone === "signed"
            ? "text-[var(--ok)]"
            : proof.tone === "alert"
              ? "text-[var(--alert-ink)]"
              : proof.tone === "warn"
                ? "text-[var(--warn-ink)]"
                : "text-[var(--muted-text)]",
        )}
        title={proof.tip || status}
      >
        {busy ? (
          <Loader2 size={15} className="animate-spin" />
        ) : cell?.checked_by_person === "correction" ? (
          <Edit3 size={14} />
        ) : cell?.checked_by_person ? (
          <CheckCircle2 size={15} />
        ) : proof.tone === "alert" ? (
          <AlertTriangle size={14} />
        ) : proof.tone === "warn" ? (
          <Flag size={14} />
        ) : proof.tone === "verified" ? (
          <span className="w-2 h-2 rounded-full bg-[var(--ok)] inline-block" />
        ) : (
          <Circle size={14} />
        )}
        <span className="sr-only">{status}</span>
      </span>
      <span className="flex-1 min-w-[80px] truncate">{column.title}</span>
      {!active && (
        <span
          className={cn(
            "flex-[0_1_auto] max-w-[55%] truncate tabular-nums",
            !cell?.stated ? "text-[var(--muted-text)] font-normal" : "font-medium",
          )}
        >
          {cell?.text ?? (busy ? "Reading…" : cell?.state === "failed" ? "Failed" : "—")}
        </span>
      )}
    </button>
  );
}
