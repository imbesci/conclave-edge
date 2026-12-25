import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Edit3,
  FileText,
  Flag,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  ANSWER_TYPE_LABELS,
  type GridRow,
} from "@/lib/grids";
import { dateTime } from "@/lib/utils";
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
  const { detail: currentDetail, loading, error, justChanged, saving, rerunning, startCorrect, submitChange, handleRerunCell, handleReadFileAgain } = cell;
  const { editing, setEditing } = cell.form;

  const answer = currentDetail?.answer;
  const isCorrected = answer?.kind === "correction";
  const isConfirmed = answer?.kind === "confirmation";

  return (
    <aside className="grid-inspector" aria-label="Answer details" data-testid="grid-cell-inspector">
      <div className="grid-inspector-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", overflowWrap: "anywhere" }}>
            {currentDetail?.column.title || "Answer details"}
          </div>
          {currentDetail && (
            <button
              type="button"
              className="link-btn"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 12,
                marginTop: 2,
                maxWidth: "100%",
              }}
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

        {!loading && !error && currentDetail && (() => {
          const d = currentDetail;
          return (
          <>
            {onReview && (
              <Button variant="accent" className="shrink-0" onClick={onReview}>
                <BookOpenCheck size={14} /> Check it in the document
              </Button>
            )}

            {/* Question */}
            <div className="grid-inspector-sec">
              <div className="grid-inspector-sec-label">Question</div>
              <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.45 }}>{d.column.question}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Badge variant="outline">
                  {ANSWER_TYPE_LABELS[d.column.answer_type]}
                  {d.column.unit ? ` · ${d.column.unit}` : ""}
                </Badge>
                {d.column.guidance && (
                  <span className="lbl" style={{ fontSize: 11.5 }}>
                    {d.column.guidance}
                  </span>
                )}
              </div>
            </div>

            {/* Flag / Error alerts */}
            {d.flag && (
              <div
                className={d.flag === "check" ? "alert-box" : "safe-note"}
                style={
                  d.flag !== "check"
                    ? { borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn-ink)" }
                    : undefined
                }
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                  <Flag size={13} />
                  {d.flag === "check"
                    ? "Check failed"
                    : d.flag === "rule"
                      ? "Rule flag"
                      : "Flagged for review"}
                </div>
                <div style={{ marginTop: 3, fontSize: 12.5 }}>{d.flag_reason}</div>
              </div>
            )}

            {d.error && (
              <div className="alert-box">
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                  <AlertTriangle size={13} /> Couldn&apos;t answer
                </div>
                <div style={{ marginTop: 3, fontSize: 12.5 }}>{d.error}</div>
              </div>
            )}

            {d.file.state === "failed" && (
              <div className="alert-box" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span>File couldn&apos;t be read: {d.file.error}</span>
                <div>
                  <Button size="sm" variant="outline" onClick={() => void handleReadFileAgain()}>
                    <RefreshCw size={12} /> Read file again
                  </Button>
                </div>
              </div>
            )}

            {d.file.notice && (
              <div
                className="safe-note"
                style={{ borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn-ink)" }}
              >
                {d.file.notice}
              </div>
            )}

            {/* Current Answer */}
            <div className="grid-inspector-sec">
              <div className="grid-inspector-sec-label">Answer</div>
              {answer ? (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--surface-subtle)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 600,
                      color: answer.stated ? "var(--text)" : "var(--muted-text)",
                      fontStyle: answer.stated ? "normal" : "italic",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {answer.display}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {isCorrected && (
                      <Badge variant="accent">
                        <Edit3 size={11} /> Corrected by {answer.created_by_name}
                      </Badge>
                    )}
                    {isConfirmed && (
                      <Badge variant="success">
                        <ShieldCheck size={11} /> Confirmed by {answer.created_by_name}
                      </Badge>
                    )}
                    {answer.confidence && (
                      <Badge
                        variant={
                          answer.confidence === "high"
                            ? "success"
                            : answer.confidence === "medium"
                              ? "secondary"
                              : "warning"
                        }
                      >
                        {answer.confidence === "high"
                          ? "High confidence"
                          : answer.confidence === "medium"
                            ? "Medium confidence"
                            : "Low confidence"}
                      </Badge>
                    )}
                  </div>
                  {answer.reason && (
                    <div className="lbl" style={{ fontSize: 12 }}>
                      Note: {answer.reason}
                    </div>
                  )}
                  {answer.reasons.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: "var(--muted-text)", lineHeight: 1.5 }}>
                      {answer.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="lbl">
                  {d.state === "queued"
                    ? "Queued — waiting to be read."
                    : d.state === "running"
                      ? "Reading this document now…"
                      : d.state === "cancelled"
                        ? "Stopped before answering."
                        : "No answer yet."}
                </div>
              )}
            </div>

            {/* Original agent answer if overridden */}
            {isCorrected && d.agent_answer && (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">Original agent answer</div>
                <div className="grid-history-item">
                  <strong>{d.agent_answer.display}</strong>
                  {d.agent_answer.reasons.length > 0 && (
                    <span className="lbl">{d.agent_answer.reasons.join(" ")}</span>
                  )}
                </div>
              </div>
            )}

            {/* Actions */}
            {canEdit && !editing && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Button size="sm" variant="outline" onClick={() => startCorrect()}>
                  <Edit3 size={12} /> Correct
                </Button>
                {d.agent_answer && !isConfirmed && !isCorrected && (
                  <Button size="sm" variant="outline" disabled={saving || justChanged} onClick={() => void submitChange("confirm")}>
                    <CheckCircle2 size={12} /> Confirm
                  </Button>
                )}
                {(isCorrected || isConfirmed) && (
                  <Button size="sm" variant="ghost" disabled={saving || justChanged} onClick={() => void submitChange("withdraw")}>
                    <RotateCcw size={12} /> Use agent&apos;s answer
                  </Button>
                )}
                {canAsk && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={rerunning || d.state === "queued" || d.state === "running"}
                    onClick={() => void handleRerunCell()}
                  >
                    <RefreshCw size={12} /> {rerunning ? "Asking…" : "Ask again"}
                  </Button>
                )}
              </div>
            )}

            {editing && (
              <CorrectionForm
                column={d.column}
                form={cell.form}
                saving={saving}
                onSave={() => void submitChange("correct")}
                onCancel={() => setEditing(false)}
              />
            )}

            {/* Supporting Quotes / Sources */}
            {(answer?.evidence?.length || d.agent_answer?.evidence?.length) ? (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">Source in document</div>
                {(answer?.evidence?.length ? answer.evidence : d.agent_answer?.evidence ?? []).map((ev, idx) => (
                  <div key={idx} className="grid-quote-box">
                    {ev.quote && (
                      <div style={{ fontStyle: "italic", overflowWrap: "anywhere" }}>“{ev.quote}”</div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span className="lbl">
                        {ev.missing
                          ? "Not found in document text"
                          : ev.cell
                            ? `${ev.sheet ? `${ev.sheet}!` : ""}${ev.cell}`
                            : ev.page
                              ? `Page ${ev.page}`
                              : ev.sheet || "Document"}
                      </span>
                      <EvidenceLink
                        evidence={ev}
                        context={{ spaceId }}
                        label={ev.missing ? "Open file" : "Open source"}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {/* History */}
            {d.history.length > 0 && (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">History ({d.history.length})</div>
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
          </>
          );
        })()}
      </div>
    </aside>
  );
}
