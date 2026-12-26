import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileText,
  Flag,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { describeCellProof } from "@/lib/grid-review";
import { ANSWER_TYPE_LABELS, type GridRow } from "@/lib/grids";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink, useOpenEvidence } from "../viewers/EvidenceViewer";
import { CorrectionForm } from "./CorrectionForm";
import { useCellAnswer, type AskAgain } from "./use-cell-answer";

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
  /** Opens the answer beside its document. */
  onReview?: () => void;
};

export const HISTORY_KIND_LABELS: Record<string, string> = {
  agent: "Agent answer",
  correction: "Corrected",
  confirmation: "Confirmed",
  withdrawal: "Reverted to agent answer",
};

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
    detail: currentDetail,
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
  const formWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowNotes(false);
    setShowHistory(false);
  }, [rowId, columnId]);

  useEffect(() => {
    if (!editing) return;
    const el = formWrapRef.current;
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    el?.querySelector<HTMLElement>("input:not([type=checkbox]), textarea, select")?.focus({ preventScroll: true });
  }, [editing]);

  const answer = currentDetail?.answer;
  const isCorrected = answer?.kind === "correction";
  const isConfirmed = answer?.kind === "confirmation";
  const checked = isCorrected || isConfirmed;
  const busy = currentDetail?.state === "queued" || currentDetail?.state === "running";
  const evidenceList = answer?.evidence?.length ? answer.evidence : (currentDetail?.agent_answer?.evidence ?? []);
  const hasMissingEvidence = evidenceList.some((e) => Boolean(e.missing));
  const checkFailed = Boolean(answer?.check_flag) || hasMissingEvidence;

  const proof = currentDetail
    ? describeCellProof({
        checkedByPerson: isCorrected ? "correction" : isConfirmed ? "confirmation" : "",
        createdByName: answer?.created_by_name,
        flag: currentDetail.flag,
        flagReason: currentDetail.flag_reason,
        error: currentDetail.error,
        state: currentDetail.state,
        confidence: answer?.confidence ?? null,
        stated: answer?.stated ?? null,
        hasAnswer: Boolean(answer),
        checkFailed,
        hasMissingEvidence,
      })
    : null;

  const badgeVariant =
    proof?.tone === "signed"
      ? isCorrected
        ? "accent"
        : "success"
      : proof?.tone === "alert"
        ? "destructive"
        : proof?.tone === "warn"
          ? "warning"
          : proof?.tone === "verified"
            ? "success"
            : "secondary";

  const showFindingUpfront = Boolean(
    currentDetail &&
      (currentDetail.flag ||
        currentDetail.error ||
        hasMissingEvidence ||
        proof?.tone === "warn" ||
        proof?.tone === "alert"),
  );

  return (
    <aside className="grid-inspector is-proof-card" aria-label="Answer details" data-testid="grid-cell-inspector">
      <div className="grid-inspector-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="grid-inspector-title">{currentDetail?.column.title || "Answer details"}</h2>
          {currentDetail && (
            <button
              type="button"
              className="grid-inspector-file-btn"
              title={currentDetail.row.name}
              onClick={() =>
                openEvidence(
                  {
                    server: "room_files",
                    object_ref: currentDetail.row.artifact_id,
                    artifact_id: currentDetail.row.artifact_id,
                  },
                  { spaceId },
                )
              }
            >
              <FileText size={12} className="shrink-0" />
              <span className="truncate">{currentDetail.row.name}</span>
            </button>
          )}
        </div>
        <Button size="icon" variant="ghost" aria-label="Close details" onClick={onClose}>
          <X size={15} />
        </Button>
      </div>

      <div className="grid-inspector-body">
        {loading && (
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Loader2 size={13} className="animate-spin" /> Loading answer…
          </div>
        )}

        {error && <div className="alert-box">{error}</div>}

        {!loading &&
          !error &&
          currentDetail &&
          proof &&
          (() => {
            const d = currentDetail;
            const reasons = answer?.reasons ?? [];
            return (
              <>
                {/* Claimed vs. Source Spotlight Card */}
                <div className={cn("grid-proof-spotlight", `is-${proof.tone}`)}>
                  <div className="grid-proof-spot-head">
                    {proof.label ? (
                      <Badge variant={badgeVariant}>
                        {isCorrected ? (
                          <Edit3 size={11} />
                        ) : isConfirmed ? (
                          <ShieldCheck size={11} />
                        ) : proof.tone === "verified" ? (
                          <CheckCircle2 size={11} />
                        ) : proof.tone === "alert" ? (
                          <AlertTriangle size={11} />
                        ) : proof.tone === "warn" ? (
                          <Flag size={11} />
                        ) : null}
                        {proof.label}
                      </Badge>
                    ) : (
                      <span className="grid-proof-lbl">In this cell</span>
                    )}
                    <span className="grid-proof-type">
                      {ANSWER_TYPE_LABELS[d.column.answer_type]}
                      {d.column.unit ? ` · ${d.column.unit}` : ""}
                    </span>
                  </div>

                  {answer ? (
                    <>
                      <div
                        className={cn(
                          "grid-proof-answer",
                          d.column.answer_type === "number" && answer.stated && "is-num",
                          !answer.stated && "is-muted",
                        )}
                      >
                        {answer.display}
                      </div>
                      {busy && (
                        <div className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                          <Loader2 size={11} className="animate-spin" /> Re-reading this document…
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

                  <div className="grid-proof-question">
                    {d.column.question}
                    {d.column.guidance && <span className="grid-proof-guidance"> · {d.column.guidance}</span>}
                  </div>

                  {/* Primary Finding / Alert */}
                  {(d.flag || d.error) && (
                    <div className={cn("grid-proof-finding", (d.flag === "check" || d.error) ? "is-alert" : "is-warn")}>
                      {d.flag === "check" || d.error ? (
                        <AlertTriangle size={13} className="shrink-0" style={{ marginTop: 2 }} />
                      ) : (
                        <Flag size={13} className="shrink-0" style={{ marginTop: 2 }} />
                      )}
                      <span>{d.error || d.flag_reason || "Flagged for review"}</span>
                    </div>
                  )}

                  {d.file.state === "failed" && (
                    <div className="grid-proof-finding is-alert" style={{ flexDirection: "column", gap: 8 }}>
                      <span>File couldn&apos;t be read: {d.file.error}</span>
                      <div>
                        <Button size="sm" variant="outline" onClick={() => void handleReadFileAgain()}>
                          <RefreshCw size={12} /> Read file again
                        </Button>
                      </div>
                    </div>
                  )}

                  {d.file.notice && <div className="grid-proof-finding is-warn">{d.file.notice}</div>}

                  {answer?.reason && <div className="grid-proof-note">Note: {answer.reason}</div>}

                  {isCorrected && d.agent_answer && (
                    <div className="grid-proof-note">
                      Original agent answer: <strong>{d.agent_answer.display}</strong>
                    </div>
                  )}

                  {/* Reasons: shown up front when flagged/warned, collapsed calmly when verified */}
                  {reasons.length > 0 &&
                    (showFindingUpfront ? (
                      <div className="grid-proof-notes-box">
                        {reasons.map((r, i) => (
                          <div key={i}>{r}</div>
                        ))}
                      </div>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className="grid-proof-disclosure"
                          aria-expanded={showNotes}
                          onClick={() => setShowNotes((v) => !v)}
                        >
                          {showNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                          {proof.tone === "verified" ? "Why verified" : "Check notes"} ({reasons.length})
                        </button>
                        {showNotes && (
                          <div className="grid-proof-notes-box" style={{ marginTop: 6 }}>
                            {reasons.map((r, i) => (
                              <div key={i}>{r}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                </div>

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

                {/* What the document says (Sources) */}
                {evidenceList.length > 0 && (
                  <div className="grid-inspector-sec">
                    <div className="grid-proof-lbl">What the document says</div>
                    <div className="grid-ev-list">
                      {evidenceList.map((ev, idx) => {
                        const loc = ev.missing
                          ? "Quote not found in document text"
                          : ev.cell
                            ? `${ev.sheet ? `${ev.sheet}!` : ""}${ev.cell}`
                            : ev.page
                              ? `Page ${ev.page}`
                              : ev.sheet || "Document";
                        return (
                          <div key={idx} className={cn("grid-ev-card", ev.missing && "is-missing")}>
                            <div className="grid-ev-head">
                              <span className={cn("grid-ev-loc", ev.missing && "is-missing")}>
                                {ev.missing && <AlertTriangle size={11} />}
                                {loc}
                              </span>
                              <EvidenceLink
                                evidence={ev}
                                context={{ spaceId }}
                                label={ev.missing ? "Open file" : "Open source"}
                              />
                            </div>
                            {ev.quote && <p className="grid-ev-quote">“{ev.quote}”</p>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Collapsible History */}
                {d.history.length > 0 && (
                  <div className="grid-inspector-sec">
                    <button
                      type="button"
                      className="grid-proof-disclosure"
                      aria-expanded={showHistory}
                      onClick={() => setShowHistory((v) => !v)}
                    >
                      {showHistory ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <History size={12} /> History ({d.history.length})
                    </button>
                    {showHistory && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                        {d.history.map((h) => (
                          <div key={h.answer_id} className="grid-history-item">
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                              <strong>{HISTORY_KIND_LABELS[h.kind] ?? h.kind}</strong>
                              <span className="lbl">{dateTime(h.created_at)}</span>
                            </div>
                            <div style={{ color: "var(--text)", overflowWrap: "anywhere" }}>{h.display}</div>
                            <div className="lbl">
                              {h.kind === "agent" ? `Asked by ${h.created_by_name}` : h.created_by_name}
                              {h.reason ? ` · ${h.reason}` : ""}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}
      </div>

      {/* Bottom-docked action footer */}
      {!loading && !error && currentDetail && !editing && (canEdit || onReview || canAsk) && (
        <footer className="grid-inspector-foot">
          <div className="grid-inspector-foot-main">
            {canEdit && currentDetail.agent_answer && !checked && (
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
                variant={canEdit && currentDetail.agent_answer && !checked ? "outline" : "accent"}
                title="Check it in the document"
                aria-label="Open in document"
                onClick={onReview}
              >
                <BookOpenCheck size={13} /> Document
              </Button>
            )}
          </div>
          {(canEdit && checked && currentDetail.agent_answer) || canAsk ? (
            <div className="grid-inspector-foot-icons">
              {canEdit && checked && currentDetail.agent_answer && (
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
          ) : null}
        </footer>
      )}
    </aside>
  );
}
