import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileText,
  Flag,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";

import { MatrixLoader, ShimmerText } from "@/components/affectui/thinking-state";
import { type CellProofInfo, describeCellProof } from "@/lib/grid-review";
import {
  ANSWER_TYPE_LABELS,
  type GridAnswerRecord,
  type GridCellDetail,
  type GridEvidenceItem,
  type GridRow,
} from "@/lib/grids";
import { cn, typingInField } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { EvidenceLink, useOpenEvidence } from "../viewers/EvidenceViewer";
import { CorrectionForm } from "./CorrectionForm";
import { HISTORY_KIND_LABELS, HistoryList, ProofBadge, SPOTLIGHT_TONE } from "./ui";
import { useCellAnswer, type AskAgain } from "./use-cell-answer";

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

function useCellAnswerState(
  onClose: () => void,
  d: GridCellDetail | null,
  editing: boolean,
  setEditing: Dispatch<SetStateAction<boolean>>,
) {
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 899px)").matches) {
      asideRef.current?.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (
        document.querySelector(
          '.evidence-panel, .overlay, [role="dialog"], [role="alertdialog"], [data-testid="conclave-confirm"]',
        )
      )
        return;
      if (typingInField(e.target)) return;
      e.preventDefault();
      if (editing) setEditing(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, setEditing, onClose]);
  const formWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing) return;
    const el = formWrapRef.current;
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    el?.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, select")?.focus({
      preventScroll: true,
    });
  }, [editing]);
  const answer = d?.answer;
  const isCorrected = answer?.kind === "correction";
  const isConfirmed = answer?.kind === "confirmation";
  const checked = isCorrected || isConfirmed;
  const busy = d?.state === "queued" || d?.state === "running";
  const evidenceList = answer?.evidence?.length ? answer.evidence : (d?.agent_answer?.evidence ?? []);
  const hasMissingEvidence = evidenceList.some((e) => Boolean(e.missing));
  const checkFailed = Boolean(answer?.check_flag) || hasMissingEvidence;
  const proof = d
    ? describeCellProof({
        checkedByPerson: isCorrected ? "correction" : isConfirmed ? "confirmation" : "",
        createdByName: answer?.created_by_name,
        flag: d.flag,
        flagReason: d.flag_reason,
        error: d.error,
        state: d.state,
        confidence: answer?.confidence ?? null,
        stated: answer?.stated ?? null,
        hasAnswer: Boolean(answer),
        checkFailed,
        hasMissingEvidence,
      })
    : null;
  const showFindingUpfront = Boolean(
    d && (d.flag || d.error || hasMissingEvidence || proof?.tone === "warn" || proof?.tone === "alert"),
  );
  return {
    asideRef,
    formWrapRef,
    answer,
    isCorrected,
    checked,
    busy,
    evidenceList,
    proof,
    showFindingUpfront,
  };
}

type CellAnswerCardProps = {
  d: GridCellDetail;
  handleReadFileAgain: () => Promise<void>;
  showNotes: boolean;
  setShowNotes: Dispatch<SetStateAction<boolean>>;
  answer: GridAnswerRecord | null | undefined;
  isCorrected: boolean;
  busy: boolean;
  proof: CellProofInfo;
  showFindingUpfront: boolean;
  reasons: string[];
};

function CellAnswerCard({
  d,
  handleReadFileAgain,
  showNotes,
  setShowNotes,
  answer,
  isCorrected,
  busy,
  proof,
  showFindingUpfront,
  reasons,
}: CellAnswerCardProps) {
  return (
    <div
      className={cn(
        "p-3 rounded-xl border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)] flex flex-col gap-[9px]",
        SPOTLIGHT_TONE[proof.tone],
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {proof.label ? (
          <ProofBadge tone={proof.tone} label={proof.label} answerKind={answer?.kind} />
        ) : (
          <span className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
            In this cell
          </span>
        )}
        <span className="text-[11px] text-[var(--muted-text)] font-medium">
          {ANSWER_TYPE_LABELS[d.column.answer_type]}
          {d.column.unit ? ` · ${d.column.unit}` : ""}
        </span>
      </div>

      {answer ? (
        <>
          <div
            className={cn(
              "whitespace-pre-wrap [overflow-wrap:anywhere] tracking-[-0.012em]",
              !answer.stated
                ? "text-[15px] font-medium italic text-[var(--muted-text)] leading-[1.32]"
                : "text-lg leading-[1.32] font-[620] text-[var(--text)]",
              d.column.answer_type === "number" && answer.stated && "tabular-nums",
            )}
          >
            {answer.display}
          </div>
          {busy && (
            <div className="lbl inline-flex items-center gap-1.5">
              <MatrixLoader size={11} active />
              <ShimmerText active>Re-reading this document…</ShimmerText>
            </div>
          )}
        </>
      ) : (
        !d.error && (
          <div className="lbl">
            {d.state === "queued"
              ? "Queued — waiting to be read."
              : d.state === "running"
                ? "Reading this document now…"
                : d.state === "cancelled"
                  ? "Stopped before answering."
                  : "No answer yet."}
          </div>
        )
      )}

      <div className="text-[12.5px] leading-[1.48] text-[var(--muted-text)]">
        {d.column.question}
        {d.column.guidance && <span className="opacity-85"> · {d.column.guidance}</span>}
      </div>

      {(d.flag || d.error) && (
        <div
          className={cn(
            "flex items-start gap-[7px] px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border",
            d.flag === "check" || d.error
              ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
              : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
          )}
        >
          {d.flag === "check" || d.error ? (
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          ) : (
            <Flag size={13} className="shrink-0 mt-0.5" />
          )}
          <span>{d.error || d.flag_reason || "Flagged for review"}</span>
        </div>
      )}

      {d.file.state === "failed" && (
        <div className="flex flex-col items-start gap-2 px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]">
          <span>File couldn&apos;t be read: {d.file.error}</span>
          <Button size="sm" variant="outline" onClick={() => void handleReadFileAgain()}>
            <RefreshCw size={12} /> Read file again
          </Button>
        </div>
      )}

      {d.file.notice && (
        <div className="flex items-start gap-[7px] px-2.5 py-2 rounded-[9px] text-xs leading-[1.45] border border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]">
          {d.file.notice}
        </div>
      )}

      {answer?.reason && (
        <div className="text-xs leading-[1.45] text-[var(--soft)]">Note: {answer.reason}</div>
      )}

      {isCorrected && d.agent_answer && (
        <div className="text-xs leading-[1.45] text-[var(--soft)]">
          Original agent answer: <strong>{d.agent_answer.display}</strong>
        </div>
      )}

      {reasons.length > 0 &&
        (showFindingUpfront ? (
          <div className="flex flex-col gap-1 px-2.5 py-2 rounded-lg border border-[var(--line)] bg-[var(--card)] text-xs leading-normal text-[var(--soft)]">
            {reasons.map((r, i) => (
              <div key={i}>{r}</div>
            ))}
          </div>
        ) : (
          <div>
            <button
              type="button"
              className="inline-flex items-center gap-[5px] py-0.5 border-0 bg-transparent text-[var(--muted-text)] font-[inherit] text-[11.5px] font-semibold cursor-pointer hover:text-[var(--text)]"
              aria-expanded={showNotes}
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {proof.tone === "verified" ? "Why verified" : "Check notes"} ({reasons.length})
            </button>
            {showNotes && (
              <div className="mt-1.5 flex flex-col gap-1 px-2.5 py-2 rounded-lg border border-[var(--line)] bg-[var(--card)] text-xs leading-normal text-[var(--soft)]">
                {reasons.map((r, i) => (
                  <div key={i}>{r}</div>
                ))}
              </div>
            )}
          </div>
        ))}
    </div>
  );
}

type CellEvidenceProps = { spaceId: string; evidenceList: GridEvidenceItem[] };

function CellEvidence({ spaceId, evidenceList }: CellEvidenceProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[10.5px] font-[620] text-[var(--muted-text)] uppercase tracking-[0.03em]">
        What the document says
      </div>
      <div className="flex flex-col gap-[7px]">
        {evidenceList.map((ev, idx) => {
          const loc = ev.missing
            ? "Quote not found in document text"
            : ev.cell
              ? `${ev.sheet ? `${ev.sheet}!` : ""}${ev.cell}`
              : ev.page
                ? `Page ${ev.page}`
                : ev.sheet || "Document";
          return (
            <div
              key={idx}
              className={cn(
                "px-[11px] py-[9px] rounded-[10px] border border-l-[2.5px] flex flex-col gap-1.5",
                ev.missing
                  ? "border-[var(--alert-line)] border-l-[var(--destructive)] bg-[color-mix(in_srgb,var(--alert-bg)_45%,var(--card))]"
                  : "border-[var(--line)] border-l-[var(--brand-accent)] bg-[var(--card)]",
              )}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span
                  className={cn(
                    "inline-flex items-center gap-[5px] text-[11.5px] font-semibold",
                    ev.missing ? "text-[var(--alert-ink)]" : "text-[var(--muted-text)]",
                  )}
                >
                  {ev.missing && <AlertTriangle size={11} />}
                  {loc}
                </span>
                <EvidenceLink
                  evidence={ev}
                  context={{ spaceId }}
                  label={ev.missing ? "Open file" : "Open source"}
                />
              </div>
              {ev.quote && (
                <p className="m-0 text-[12.5px] leading-[1.52] text-[var(--text)] [overflow-wrap:anywhere]">
                  “{ev.quote}”
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

type CellInspectorFooterProps = {
  canEdit: boolean;
  canAsk: boolean;
  onReview: (() => void) | undefined;
  d: GridCellDetail;
  justChanged: boolean;
  saving: boolean;
  rerunning: boolean;
  startCorrect: (from?: { value: string; quote: string; page: number | null }) => void;
  submitChange: (action: "correct" | "confirm" | "withdraw") => Promise<boolean>;
  handleRerunCell: () => Promise<void>;
  checked: boolean;
  busy: boolean;
};

function CellInspectorFooter({
  canEdit,
  canAsk,
  onReview,
  d,
  justChanged,
  saving,
  rerunning,
  startCorrect,
  submitChange,
  handleRerunCell,
  checked,
  busy,
}: CellInspectorFooterProps) {
  return (
    <footer className="flex-none flex items-center justify-between gap-2 px-3.5 py-2.5 max-[900px]:pb-[max(10px,env(safe-area-inset-bottom))] border-t border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_45%,var(--card))]">
      <div className="flex items-center gap-1.5 flex-wrap">
        {canEdit && d.agent_answer && !checked && (
          <Button
            size="sm"
            variant="accent"
            disabled={saving || justChanged}
            onClick={() => void submitChange("confirm")}
          >
            <Check size={13} /> Confirm
          </Button>
        )}
        {canEdit && (
          <Button size="sm" variant="outline" onClick={() => startCorrect()}>
            <Edit3 size={12} /> Correct
          </Button>
        )}
        {onReview && (
          <Button
            size="sm"
            variant={canEdit && d.agent_answer && !checked ? "outline" : "accent"}
            title="Check it in the document"
            aria-label="Open in document"
            onClick={onReview}
          >
            <BookOpenCheck size={13} /> Document
          </Button>
        )}
      </div>
      {((canEdit && checked && d.agent_answer) || canAsk) && (
        <div className="inline-flex items-center gap-0.5 shrink-0">
          {canEdit && checked && d.agent_answer && (
            <Button
              size="icon"
              variant="ghost"
              title="Use agent's answer"
              aria-label="Use agent's answer"
              disabled={saving || justChanged}
              onClick={() => void submitChange("withdraw")}
            >
              <RotateCcw size={14} />
            </Button>
          )}
          {canAsk && (
            <Button
              size="icon"
              variant="ghost"
              title="Ask again"
              aria-label="Ask again"
              disabled={rerunning || busy}
              onClick={() => void handleRerunCell()}
            >
              <RefreshCw size={14} className={cn((rerunning || busy) && "animate-spin")} />
            </Button>
          )}
        </div>
      )}
    </footer>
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
  const {
    detail: d,
    loading,
    error,
    justChanged,
    saving,
    rerunning,
    startCorrect,
    submitChange,
    handleRerunCell,
    handleReadFileAgain,
  } = cell;
  const { editing, setEditing } = cell.form;
  const [showNotes, setShowNotes] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  useEffect(() => {
    setShowNotes(false);
    setShowHistory(false);
  }, [rowId, columnId]);
  const {
    asideRef,
    formWrapRef,
    answer,
    isCorrected,
    checked,
    busy,
    evidenceList,
    proof,
    showFindingUpfront,
  } = useCellAnswerState(onClose, d, editing, setEditing);
  const reasons = answer?.reasons ?? [];
  return (
    <aside
      ref={asideRef}
      tabIndex={-1}
      aria-label="Answer details"
      data-testid="grid-cell-inspector"
      className="w-[372px] max-w-full shrink-0 bg-[var(--card)] flex flex-col min-h-0 overflow-hidden m-[8px_10px_10px_6px] border border-[var(--line)] rounded-2xl shadow-[var(--shadow-card)] outline-none max-[900px]:fixed max-[900px]:inset-0 max-[900px]:w-full max-[900px]:m-0 max-[900px]:border-0 max-[900px]:rounded-none max-[900px]:shadow-none max-[900px]:z-[75]"
    >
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
              answer={answer}
              isCorrected={isCorrected}
              busy={busy}
              proof={proof}
              showFindingUpfront={showFindingUpfront}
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
          justChanged={justChanged}
          saving={saving}
          rerunning={rerunning}
          startCorrect={startCorrect}
          submitChange={submitChange}
          handleRerunCell={handleRerunCell}
          checked={checked}
          busy={busy}
        />
      )}
    </aside>
  );
}
