import {
  AlertTriangle,
  Check,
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
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ANSWER_TYPE_LABELS,
  gridsApi,
  type GridCellDetail,
  type GridRow,
} from "@/lib/grids";
import { dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink, useOpenEvidence } from "../viewers/EvidenceViewer";

type CellInspectorProps = {
  gridId: string;
  spaceId: string;
  rowId: string;
  columnId: string;
  canEdit: boolean;
  canAsk: boolean;
  onClose: () => void;
  onRowsUpdated: (rows: GridRow[]) => void;
  onAskAgain: (opts: { row_ids?: string[]; column_ids?: string[]; replace_corrections?: boolean }) => Promise<void>;
};

const HISTORY_KIND_LABELS: Record<string, string> = {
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
  canEdit,
  canAsk,
  onClose,
  onRowsUpdated,
  onAskAgain,
}: CellInspectorProps) {
  const openEvidence = useOpenEvidence();
  const [detail, setDetail] = useState<GridCellDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Correction form state
  const [editing, setEditing] = useState(false);
  const [editStated, setEditStated] = useState(true);
  const [editValue, setEditValue] = useState("");
  const [editReason, setEditReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [rerunning, setRerunning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await gridsApi.getCell(gridId, rowId, columnId);
      setDetail(d);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setError((err as Error).message || "This answer is no longer available.");
    }
  }, [gridId, rowId, columnId]);

  useEffect(() => {
    setEditing(false);
    void load();
  }, [load]);

  const startCorrect = () => {
    if (!detail) return;
    const ans = detail.answer;
    setEditStated(ans ? ans.stated : true);
    if (!ans || !ans.stated) {
      setEditValue("");
    } else if (detail.column.answer_type === "list" && Array.isArray(ans.value)) {
      setEditValue((ans.value as string[]).join("\n"));
    } else if (detail.column.answer_type === "yes_no") {
      setEditValue(ans.value === true ? "Yes" : ans.value === false ? "No" : "");
    } else if (ans.value !== null && ans.value !== undefined) {
      setEditValue(String(ans.value));
    } else {
      setEditValue(ans.display || "");
    }
    setEditReason("");
    setEditing(true);
  };

  const submitChange = async (action: "correct" | "confirm" | "withdraw") => {
    if (saving) return;
    setSaving(true);
    try {
      const payload =
        action === "correct"
          ? {
              action,
              stated: editStated,
              value:
                detail?.column.answer_type === "list"
                  ? editValue
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : editValue,
              reason: editReason.trim(),
            }
          : { action, reason: "" };
      const res = await gridsApi.changeCell(gridId, rowId, columnId, payload);
      onRowsUpdated(res.rows);
      setEditing(false);
      toast.success(
        action === "correct"
          ? "Correction saved"
          : action === "confirm"
            ? "Answer confirmed"
            : "Reverted to agent answer",
      );
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not save change");
    } finally {
      setSaving(false);
    }
  };

  const handleRerunCell = async () => {
    if (rerunning) return;
    const isCorrected = detail?.answer?.kind === "correction";
    let replace = false;
    if (isCorrected) {
      if (!window.confirm("A person corrected this cell. Ask the agent again and replace the correction?")) {
        return;
      }
      replace = true;
    }
    setRerunning(true);
    try {
      await onAskAgain({ row_ids: [rowId], column_ids: [columnId], replace_corrections: replace });
      await load();
    } finally {
      setRerunning(false);
    }
  };

  const handleReadFileAgain = async () => {
    if (!detail) return;
    try {
      await gridsApi.readFileAgain(spaceId, detail.row.artifact_id);
      toast.success("Queued file to read again");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not queue file to read again");
    }
  };

  const answer = detail?.answer;
  const isCorrected = answer?.kind === "correction";
  const isConfirmed = answer?.kind === "confirmation";

  return (
    <aside className="grid-inspector" aria-label="Answer details" data-testid="grid-cell-inspector">
      <div className="grid-inspector-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)", overflowWrap: "anywhere" }}>
            {detail?.column.title || "Answer details"}
          </div>
          {detail && (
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
              title={detail.row.name}
              onClick={() =>
                openEvidence(
                  {
                    server: "room_files",
                    object_ref: detail.row.artifact_id,
                    artifact_id: detail.row.artifact_id,
                  },
                  { spaceId },
                )
              }
            >
              <FileText size={12} className="shrink-0" />
              <span className="truncate">{detail.row.name}</span>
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

        {!loading && !error && detail && (
          <>
            {/* Question */}
            <div className="grid-inspector-sec">
              <div className="grid-inspector-sec-label">Question</div>
              <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.45 }}>{detail.column.question}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Badge variant="outline">
                  {ANSWER_TYPE_LABELS[detail.column.answer_type]}
                  {detail.column.unit ? ` · ${detail.column.unit}` : ""}
                </Badge>
                {detail.column.guidance && (
                  <span className="lbl" style={{ fontSize: 11.5 }}>
                    {detail.column.guidance}
                  </span>
                )}
              </div>
            </div>

            {/* Flag / Error alerts */}
            {detail.flag && (
              <div
                className={detail.flag === "check" ? "alert-box" : "safe-note"}
                style={
                  detail.flag !== "check"
                    ? { borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn-ink)" }
                    : undefined
                }
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                  <Flag size={13} />
                  {detail.flag === "check"
                    ? "Check failed"
                    : detail.flag === "rule"
                      ? "Rule flag"
                      : "Flagged for review"}
                </div>
                <div style={{ marginTop: 3, fontSize: 12.5 }}>{detail.flag_reason}</div>
              </div>
            )}

            {detail.error && (
              <div className="alert-box">
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                  <AlertTriangle size={13} /> Couldn&apos;t answer
                </div>
                <div style={{ marginTop: 3, fontSize: 12.5 }}>{detail.error}</div>
              </div>
            )}

            {detail.file.state === "failed" && (
              <div className="alert-box" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span>File couldn&apos;t be read: {detail.file.error}</span>
                <div>
                  <Button size="sm" variant="outline" onClick={() => void handleReadFileAgain()}>
                    <RefreshCw size={12} /> Read file again
                  </Button>
                </div>
              </div>
            )}

            {detail.file.notice && (
              <div
                className="safe-note"
                style={{ borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn-ink)" }}
              >
                {detail.file.notice}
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
                  {detail.state === "queued"
                    ? "Queued — waiting to be read."
                    : detail.state === "running"
                      ? "Reading this document now…"
                      : detail.state === "cancelled"
                        ? "Stopped before answering."
                        : "No answer yet."}
                </div>
              )}
            </div>

            {/* Original agent answer if overridden */}
            {isCorrected && detail.agent_answer && (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">Original agent answer</div>
                <div className="grid-history-item">
                  <strong>{detail.agent_answer.display}</strong>
                  {detail.agent_answer.reasons.length > 0 && (
                    <span className="lbl">{detail.agent_answer.reasons.join(" ")}</span>
                  )}
                </div>
              </div>
            )}

            {/* Actions */}
            {canEdit && !editing && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <Button size="sm" variant="outline" onClick={startCorrect}>
                  <Edit3 size={12} /> Correct
                </Button>
                {detail.agent_answer && !isConfirmed && !isCorrected && (
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => void submitChange("confirm")}>
                    <CheckCircle2 size={12} /> Confirm
                  </Button>
                )}
                {(isCorrected || isConfirmed) && (
                  <Button size="sm" variant="ghost" disabled={saving} onClick={() => void submitChange("withdraw")}>
                    <RotateCcw size={12} /> Use agent&apos;s answer
                  </Button>
                )}
                {canAsk && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={rerunning || detail.state === "queued" || detail.state === "running"}
                    onClick={() => void handleRerunCell()}
                  >
                    <RefreshCw size={12} /> {rerunning ? "Asking…" : "Ask again"}
                  </Button>
                )}
              </div>
            )}

            {/* Correction form */}
            {editing && (
              <form
                className="q-editor-card"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitChange("correct");
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>Correct answer</strong>
                  <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={!editStated}
                      onChange={(e) => setEditStated(!e.target.checked)}
                    />
                    Not stated in document
                  </label>
                </div>

                {editStated && (
                  <div>
                    <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                      Value{detail.column.unit ? ` (${detail.column.unit})` : ""}
                    </label>
                    {detail.column.answer_type === "yes_no" ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        {["Yes", "No"].map((opt) => (
                          <Button
                            key={opt}
                            size="sm"
                            variant={editValue === opt ? "accent" : "outline"}
                            onClick={() => setEditValue(opt)}
                          >
                            {opt}
                          </Button>
                        ))}
                      </div>
                    ) : detail.column.answer_type === "choice" ? (
                      <select
                        className="grids-select"
                        style={{ width: "100%" }}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                      >
                        <option value="">Choose an option…</option>
                        {detail.column.options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : detail.column.answer_type === "date" ? (
                      <input
                        className="grids-input"
                        type="date"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                    ) : detail.column.answer_type === "number" ? (
                      <input
                        className="grids-input"
                        value={editValue}
                        placeholder={`Enter number${detail.column.unit ? ` in ${detail.column.unit}` : ""}`}
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                    ) : (
                      <textarea
                        className="grids-textarea"
                        rows={3}
                        value={editValue}
                        placeholder={
                          detail.column.answer_type === "list" ? "One item per line" : "Enter the corrected answer"
                        }
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                    )}
                  </div>
                )}

                <div>
                  <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                    Why you changed it (optional)
                  </label>
                  <input
                    className="grids-input"
                    value={editReason}
                    maxLength={500}
                    placeholder="e.g. Amendment No. 2 raised the cap to 5.0x"
                    onChange={(e) => setEditReason(e.target.value)}
                  />
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="accent" disabled={saving || (editStated && !editValue.trim())}>
                    <Check size={12} /> {saving ? "Saving…" : "Save correction"}
                  </Button>
                </div>
              </form>
            )}

            {/* Supporting Quotes / Sources */}
            {(answer?.evidence?.length || detail.agent_answer?.evidence?.length) ? (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">Source in document</div>
                {(answer?.evidence?.length ? answer.evidence : detail.agent_answer?.evidence ?? []).map((ev, idx) => (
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
            {detail.history.length > 0 && (
              <div className="grid-inspector-sec">
                <div className="grid-inspector-sec-label">History ({detail.history.length})</div>
                {detail.history.map((h) => (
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
        )}
      </div>
    </aside>
  );
}
