import { ChevronDown, ChevronRight, FileText, History, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import type { GridCellDetail, GridRow } from "@/lib/grids/grid-types";
import { Button } from "@/components/ui/Button";
import { useOpenEvidence } from "@/components/viewers/evidence/EvidenceLink";
import { CorrectionForm } from "./CorrectionForm";
import { HistoryList, HISTORY_KIND_LABELS } from "../shared/HistoryList";
import { useCellAnswer, type AskAgain } from "./useCellAnswer";
import { useCellAnswerState } from "./useCellAnswerState";
import { CellAnswerCard } from "./CellAnswerCard";
import { CellEvidence } from "./CellEvidence";
import { CellInspectorFooter } from "./CellInspectorFooter";
import type { EvidenceRef } from "@/lib/api";
import type { EvidenceContext } from "@/components/viewers/evidence/evidence-viewer-types";

export { HISTORY_KIND_LABELS };

type CellInspectorProps = {
  gridId: string;
  spaceId: string;
  rowId: string;
  columnId: string;
  cellSignature?: string;
  canEdit: boolean;
  canAsk: boolean;
  onClose: () => void;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: AskAgain;
  onReview?: () => void;
};

type CellInspectorHeaderProps = {
  spaceId: string;
  onClose: () => void;
  openEvidence: (evidence: EvidenceRef, context: EvidenceContext) => void;
  d: GridCellDetail | null;
};

function CellInspectorHeader({ spaceId, onClose, openEvidence, d }: CellInspectorHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-2 px-3.5 pt-[13px] max-[900px]:pt-[max(13px,env(safe-area-inset-top))] pb-2.5 border-b border-[var(--line)]">
      <div className="min-w-0 flex-1">
        <h2 className="m-0 text-sm font-[620] tracking-[-0.01em] text-[var(--text)] [overflow-wrap:anywhere]">
          {d?.column.title || "Answer details"}
        </h2>
        {d && (
          <button
            type="button"
            className="inline-flex items-center gap-[5px] mt-[3px] max-[900px]:min-h-[28px] p-0 border-0 bg-transparent text-[var(--muted-text)] font-[inherit] text-xs cursor-pointer max-w-full hover:text-[var(--text)] hover:underline"
            title={d.row.name}
            onClick={() =>
              openEvidence(
                { server: "room_files", object_ref: d.row.artifact_id, artifact_id: d.row.artifact_id },
                { spaceId },
              )
            }
          >
            <FileText size={12} className="shrink-0" />
            <span className="truncate">{d.row.name}</span>
          </button>
        )}
      </div>
      <Button size="icon" variant="ghost" aria-label="Close details" onClick={onClose}>
        <X size={15} />
      </Button>
    </div>
  );
}

type CellHistoryToggleProps = {
  d: GridCellDetail;
  showHistory: boolean;
  setShowHistory: Dispatch<SetStateAction<boolean>>;
};

function CellHistoryToggle({ d, showHistory, setShowHistory }: CellHistoryToggleProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        className="inline-flex items-center gap-[5px] py-0.5 max-[900px]:min-h-[28px] border-0 bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-semibold cursor-pointer hover:text-[var(--text)]"
        aria-expanded={showHistory}
        onClick={() => setShowHistory((v) => !v)}
      >
        {showHistory ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <History size={12} /> History ({d.history.length})
      </button>
      {showHistory && <HistoryList items={d.history} className="mt-1" />}
    </div>
  );
}

export function CellInspector({
  gridId,
  spaceId,
  rowId,
  columnId,
  cellSignature,
  canEdit,
  canAsk,
  onClose,
  onRowsUpdated,
  onAskAgain,
  onReview,
}: CellInspectorProps) {
  const openEvidence = useOpenEvidence();
  const cell = useCellAnswer({ gridId, spaceId, rowId, columnId, cellSignature, onRowsUpdated, onAskAgain });
  const { detail: d, loading, error, saving, submitChange, handleReadFileAgain } = cell;
  const { editing, setEditing } = cell.form;
  const [showNotes, setShowNotes] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  useEffect(() => {
    setShowNotes(false);
    setShowHistory(false);
  }, [rowId, columnId]);
  const cellAnswerState = useCellAnswerState(onClose, d, editing, setEditing);
  const { asideRef, formWrapRef, answer, checked, busy, evidenceList, proof } = cellAnswerState;
  const reasons = answer?.reasons ?? [];
  return (
    <aside
      ref={asideRef}
      tabIndex={-1}
      aria-label="Answer details"
      data-testid="grid-cell-inspector"
      className="w-[372px] max-w-full shrink-0 bg-[var(--card)] flex flex-col min-h-0 overflow-hidden m-[8px_10px_10px_6px] border border-[var(--line)] rounded-2xl shadow-[var(--shadow-card)] outline-none max-[900px]:fixed max-[900px]:inset-0 max-[900px]:w-full max-[900px]:m-0 max-[900px]:border-0 max-[900px]:rounded-none max-[900px]:shadow-none max-[900px]:z-[75]"
    >
      <CellInspectorHeader spaceId={spaceId} onClose={onClose} openEvidence={openEvidence} d={d} />

      <div className="flex-1 overflow-y-auto px-3.5 py-3 flex flex-col gap-3">
        {loading && (
          <div className="lbl flex items-center gap-1.5">
            <MatrixLoader size={12} active /> <ShimmerText active>Loading answer…</ShimmerText>
          </div>
        )}
        {error && <div className="alert-box">{error}</div>}

        {!loading && !error && d && proof && (
          <>
            <CellAnswerCard
              d={d}
              handleReadFileAgain={handleReadFileAgain}
              showNotes={showNotes}
              setShowNotes={setShowNotes}
              cellAnswerState={cellAnswerState}
              proof={proof}
              reasons={reasons}
            />

            {editing && (
              <div ref={formWrapRef}>
                <CorrectionForm
                  column={d.column}
                  form={cell.form}
                  saving={saving}
                  onSave={() => void submitChange("correct")}
                  onCancel={() => setEditing(false)}
                />
              </div>
            )}

            {evidenceList.length > 0 && <CellEvidence spaceId={spaceId} evidenceList={evidenceList} />}

            {d.history.length > 0 && (
              <CellHistoryToggle d={d} showHistory={showHistory} setShowHistory={setShowHistory} />
            )}
          </>
        )}
      </div>

      {!loading && !error && d && !editing && (canEdit || onReview || canAsk) && (
        <CellInspectorFooter
          canEdit={canEdit}
          canAsk={canAsk}
          onReview={onReview}
          d={d}
          cell={cell}
          checked={checked}
          busy={busy}
        />
      )}
    </aside>
  );
}
