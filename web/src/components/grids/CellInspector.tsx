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
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { ApiError } from "@/lib/api";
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
  cellSignature?: string;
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

const ANSWER_CHANGED = "This answer has changed. Look at it again first.";

const sameAnswers = (a: GridCellDetail, b: GridCellDetail) =>
  a.answer?.answer_id === b.answer?.answer_id && a.agent_answer?.answer_id === b.agent_answer?.answer_id;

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

  const cellKey = `${gridId}:${rowId}:${columnId}`;
  const activeCellKeyRef = useRef(cellKey);
  activeCellKeyRef.current = cellKey;
  const loadSeqRef = useRef(0);
  /** What the panel shows, to notice when an answer is replaced under the reader's eyes. */
  const shownRef = useRef<GridCellDetail | null>(null);
  const [justChanged, setJustChanged] = useState(false);
  useEffect(() => {
    if (!justChanged) return;
    const timer = window.setTimeout(() => setJustChanged(false), 1500);
    return () => window.clearTimeout(timer);
  }, [justChanged, detail]);
  const lastSigRef = useRef<string | undefined>(cellSignature);

  const load = useCallback(
    async (silent = false) => {
      const reqKey = `${gridId}:${rowId}:${columnId}`;
      const seq = ++loadSeqRef.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const d = await gridsApi.getCell(gridId, rowId, columnId);
        if (loadSeqRef.current !== seq || activeCellKeyRef.current !== reqKey) return;
        if (d.row.row_id !== rowId || d.column.column_id !== columnId) return;
        if (shownRef.current && !sameAnswers(shownRef.current, d)) setJustChanged(true);
        shownRef.current = d;
        setDetail(d);
        setError(null);
        setLoading(false);
      } catch (err) {
        if (loadSeqRef.current !== seq || activeCellKeyRef.current !== reqKey) return;
        setLoading(false);
        setError((err as Error).message || "This answer is no longer available.");
      }
    },
    [gridId, rowId, columnId],
  );

  useEffect(() => {
    activeCellKeyRef.current = `${gridId}:${rowId}:${columnId}`;
    loadSeqRef.current += 1;
    lastSigRef.current = cellSignature;
    shownRef.current = null;
    setJustChanged(false);
    setDetail(null);
    setError(null);
    setEditing(false);
    setSaving(false);
    setRerunning(false);
    void load(false);
    // cellSignature is tracked separately below so live updates don't clear detail or close the edit form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gridId, rowId, columnId, load]);

  useEffect(() => {
    if (cellSignature === lastSigRef.current) return;
    lastSigRef.current = cellSignature;
    void load(true);
  }, [cellSignature, load]);

  const currentDetail =
    detail && detail.row.row_id === rowId && detail.column.column_id === columnId ? detail : null;

  const startCorrect = () => {
    if (!currentDetail) return;
    const ans = currentDetail.answer;
    setEditStated(ans ? ans.stated : true);
    if (!ans || !ans.stated) {
      setEditValue("");
    } else if (currentDetail.column.answer_type === "list" && Array.isArray(ans.value)) {
      setEditValue((ans.value as string[]).join("\n"));
    } else if (currentDetail.column.answer_type === "yes_no") {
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
    if (saving || !currentDetail) return;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    const targetRowId = currentDetail.row.row_id;
    const targetColId = currentDetail.column.column_id;
    setSaving(true);
    try {
      if (action !== "correct") {
        // Confirming puts the person's name to an answer: only to the one they were shown.
        const now = await gridsApi.getCell(gridId, targetRowId, targetColId);
        if (!sameAnswers(currentDetail, now)) {
          toast.error(ANSWER_CHANGED);
          if (activeCellKeyRef.current === reqKey) await load(true);
          return;
        }
      }
      const payload =
        action === "correct"
          ? {
              action,
              stated: editStated,
              value:
                currentDetail.column.answer_type === "list"
                  ? editValue
                      .split(/\r?\n/)
                      .map((s) => s.trim())
                      .filter(Boolean)
                  : editValue,
              reason: editReason.trim(),
            }
          : {
              action,
              reason: "",
              answer_id: currentDetail.answer?.answer_id,
              agent_answer_id: currentDetail.agent_answer?.answer_id,
            };
      const res = await gridsApi.changeCell(gridId, targetRowId, targetColId, payload);
      onRowsUpdated(res.rows);
      toast.success(
        action === "correct"
          ? "Correction saved"
          : action === "confirm"
            ? "Answer confirmed"
            : "Reverted to agent answer",
      );
      if (activeCellKeyRef.current === reqKey) {
        setEditing(false);
        shownRef.current = null; // their own change is no surprise
        await load(true);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not save change");
      if (err instanceof ApiError && err.status === 409 && activeCellKeyRef.current === reqKey) await load(true);
    } finally {
      if (activeCellKeyRef.current === reqKey) {
        setSaving(false);
      }
    }
  };

  const handleRerunCell = async () => {
    if (rerunning || !currentDetail) return;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    const targetRowId = currentDetail.row.row_id;
    const targetColId = currentDetail.column.column_id;
    const isCorrected = currentDetail.answer?.kind === "correction";
    let replace = false;
    if (isCorrected) {
      if (!(await confirmDialog({ title: "Replace this correction?", body: "A person corrected this cell. The agent's new answer will take its place.", confirm: "Ask again", danger: true }))) {
        return;
      }
      replace = true;
    }
    setRerunning(true);
    try {
      await onAskAgain({ row_ids: [targetRowId], column_ids: [targetColId], replace_corrections: replace });
      if (activeCellKeyRef.current === reqKey) {
        await load(true);
      }
    } finally {
      if (activeCellKeyRef.current === reqKey) {
        setRerunning(false);
      }
    }
  };

  const handleReadFileAgain = async () => {
    if (!currentDetail) return;
    const reqKey = `${gridId}:${rowId}:${columnId}`;
    try {
      await gridsApi.readFileAgain(spaceId, currentDetail.row.artifact_id);
      toast.success("Queued file to read again");
      if (activeCellKeyRef.current === reqKey) {
        await load(true);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not queue file to read again");
    }
  };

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
                <Button size="sm" variant="outline" onClick={startCorrect}>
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
                      Value{d.column.unit ? ` (${d.column.unit})` : ""}
                    </label>
                    {d.column.answer_type === "yes_no" ? (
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
                    ) : d.column.answer_type === "choice" ? (
                      <select
                        className="grids-select"
                        style={{ width: "100%" }}
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                      >
                        <option value="">Choose an option…</option>
                        {d.column.options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : d.column.answer_type === "date" ? (
                      <input
                        className="grids-input"
                        type="date"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                    ) : d.column.answer_type === "number" ? (
                      <input
                        className="grids-input"
                        value={editValue}
                        placeholder={`Enter number${d.column.unit ? ` in ${d.column.unit}` : ""}`}
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                    ) : (
                      <textarea
                        className="grids-textarea"
                        rows={3}
                        value={editValue}
                        placeholder={
                          d.column.answer_type === "list" ? "One item per line" : "Enter the corrected answer"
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
