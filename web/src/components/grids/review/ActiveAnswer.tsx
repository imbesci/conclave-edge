import type { PdfSelection } from "@/components/review/pdf/pdf-document-types";
import { describeCellProof } from "@/lib/grids/grid-review";
import type { GridDetail, GridRow, GridColumn } from "@/lib/grids/grid-types";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { type AskAgain, useCellAnswer } from "../cell/useCellAnswer";
import { AnswerBodyPane } from "./AnswerBodyPane";
import type { Passage } from "./grid-review-types";
import { useAnswerEditing } from "./hooks/useAnswerEditing";

type ActiveAnswerProps = {
  placeKey: string;
  grid: GridDetail;
  row: GridRow;
  column: GridColumn;
  isPdf: boolean;
  filterMode: "all" | "unchecked" | "attention";
  passage: Passage | null;
  passageFound: boolean;
  following: GridRow | null;
  actionsRef: React.RefObject<{ confirm: () => void; correct: () => void; cancelEdit: () => boolean } | null>;
  useSelectionRef: React.RefObject<((s: PdfSelection) => void) | null>;
  onPassage: (p: Passage) => void;
  onFind: (words: string) => void;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  onNext: () => void;
  onNextFile: () => void;
  onDone: () => void;
};

function useActiveAnswerState({
  placeKey,
  grid,
  row,
  column,
  filterMode,
  following,
  actionsRef,
  useSelectionRef,
  onPassage,
  onRowsUpdated,
  onAskAgain,
  onNext,
  onNextFile,
  onDone,
}: ActiveAnswerProps) {
  const cell = row.cells[column.column_id];
  const state = useCellAnswer({
    gridId: grid.grid_id,
    spaceId: grid.space_id,
    rowId: row.row_id,
    columnId: column.column_id,
    cellSignature: JSON.stringify([row.text_state, row.text_error, row.notice, cell]),
    onRowsUpdated,
    onAskAgain,
    quiet: true,
  });
  const answerEditing = useAnswerEditing({
    placeKey,
    grid,
    row,
    column,
    filterMode,
    following,
    actionsRef,
    useSelectionRef,
    onPassage,
    onNext,
    onNextFile,
    onDone,
    state,
  });
  return { state, answerEditing };
}

export function ActiveAnswer(props: ActiveAnswerProps) {
  const { placeKey, grid, column, isPdf, passage, passageFound, following, onPassage, onFind, onDone } =
    props;
  const { state, answerEditing } = useActiveAnswerState(props);
  const { detail, loading, error } = state;
  const { answer, evidence, boxRef, checked } = answerEditing;
  const [showNotes, setShowNotes] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  if (loading || error || !detail) {
    return (
      <div className="flex flex-col gap-[11px] px-3 pt-0.5 pb-[13px]" ref={boxRef}>
        {error ? (
          <div className="alert-box">{error}</div>
        ) : (
          <div className="lbl">
            <Loader2 size={13} className="animate-spin inline" /> Loading answer…
          </div>
        )}
      </div>
    );
  }
  const hasMissingEvidence = evidence.some((e) => Boolean(e.missing));
  const checkFailed = Boolean(answer?.check_flag) || hasMissingEvidence;
  const proof = describeCellProof({
    checkedByPerson:
      answer?.kind === "correction" ? "correction" : answer?.kind === "confirmation" ? "confirmation" : "",
    createdByName: answer?.created_by_name,
    flag: detail.flag,
    flagReason: detail.flag_reason,
    error: detail.error,
    state: detail.state,
    confidence: answer?.confidence ?? null,
    stated: answer?.stated ?? null,
    hasAnswer: Boolean(answer),
    checkFailed,
    hasMissingEvidence,
  });
  const showReasonsUpfront = Boolean(
    detail.flag || detail.error || hasMissingEvidence || proof.tone === "warn" || proof.tone === "alert",
  );
  const reasons = !checked && answer ? answer.reasons : [];
  return (
    <AnswerBodyPane
      placeKey={placeKey}
      grid={grid}
      column={column}
      isPdf={isPdf}
      passage={passage}
      passageFound={passageFound}
      following={following}
      onPassage={onPassage}
      onFind={onFind}
      onDone={onDone}
      state={state}
      detail={detail}
      answerEditing={answerEditing}
      showNotes={showNotes}
      setShowNotes={setShowNotes}
      showHistory={showHistory}
      setShowHistory={setShowHistory}
      proof={proof}
      showReasonsUpfront={showReasonsUpfront}
      reasons={reasons}
    />
  );
}
