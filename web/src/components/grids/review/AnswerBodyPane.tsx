import type { CellProofInfo } from "@/lib/grids/grid-review";
import type { GridCellDetail, GridColumn, GridDetail, GridRow } from "@/lib/grids/grid-types";
import { Search, CheckCircle2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { CorrectionForm } from "../cell/CorrectionForm";
import { useAnswerEditing } from "./hooks/useAnswerEditing";
import { HistoryList } from "../shared/HistoryList";
import { useCellAnswer } from "../cell/useCellAnswer";
import { AnswerActions } from "./AnswerActions";
import { AnswerCard } from "./AnswerCard";
import { AnswerEvidence } from "./AnswerEvidence";
import type { Passage } from "./grid-review-types";

type ConfirmedNoticeProps = { following: GridRow | null; onDone: () => void };
export function ConfirmedNotice({ following, onDone }: ConfirmedNoticeProps) {
  return (
    <div className="flex items-start gap-2 text-[var(--ok-ink)] text-[12.5px] leading-[1.45]" role="status">
      <CheckCircle2 size={15} className="flex-none mt-0.5" />
      {following
        ? `Nothing left to check in this file. Next: ${following.name}`
        : "Every answer has been checked."}
      {!following && (
        <button type="button" className="link-btn" onClick={onDone}>
          Back to the table
        </button>
      )}
    </div>
  );
}
type AnswerBodyPaneProps = {
  placeKey: string;
  grid: GridDetail;
  column: GridColumn;
  isPdf: boolean;
  passage: Passage | null;
  passageFound: boolean;
  following: GridRow | null;
  onPassage: (p: Passage) => void;
  onFind: (words: string) => void;
  onDone: () => void;
  state: ReturnType<typeof useCellAnswer>;
  detail: GridCellDetail;
  answerEditing: ReturnType<typeof useAnswerEditing>;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
  proof: CellProofInfo;
  showReasonsUpfront: boolean;
  reasons: string[];
};
export function AnswerBodyPane({
  placeKey,
  grid,
  column,
  isPdf,
  passage,
  passageFound,
  following,
  onPassage,
  onFind,
  onDone,
  state,
  detail,
  answerEditing,
  showNotes,
  setShowNotes,
  showHistory,
  setShowHistory,
  proof,
  showReasonsUpfront,
  reasons,
}: AnswerBodyPaneProps) {
  const { saving } = state;
  const { editing, setEditing, answer, evidence, boxRef, checked, left, save } = answerEditing;

  return (
    <div className="flex flex-col gap-[11px] px-3 pt-0.5 pb-[13px]" ref={boxRef}>
      <AnswerCard
        column={column}
        state={state}
        detail={detail}
        answer={answer}
        showNotes={showNotes}
        setShowNotes={setShowNotes}
        proof={proof}
        showReasonsUpfront={showReasonsUpfront}
        reasons={reasons}
      />

      {evidence.length > 0 ? (
        <AnswerEvidence
          placeKey={placeKey}
          isPdf={isPdf}
          passage={passage}
          passageFound={passageFound}
          onPassage={onPassage}
          evidence={evidence}
        />
      ) : (
        isPdf &&
        answer && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 self-start p-0 border-0 bg-transparent text-[var(--brand-accent)] text-[12.5px] text-left cursor-pointer hover:underline"
            onClick={() => onFind(column.title)}
          >
            <Search size={12} /> Look for “{column.title}” in the document
          </button>
        )
      )}

      {editing ? (
        <CorrectionForm
          column={column}
          form={state.form}
          saving={saving}
          onSave={() => void save("correct")}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <AnswerActions
          grid={grid}
          following={following}
          state={state}
          detail={detail}
          answerEditing={answerEditing}
          showHistory={showHistory}
          setShowHistory={setShowHistory}
        />
      )}

      {checked && !left && <ConfirmedNotice following={following} onDone={onDone} />}

      {showHistory && <HistoryList items={detail.history} />}
    </div>
  );
}
