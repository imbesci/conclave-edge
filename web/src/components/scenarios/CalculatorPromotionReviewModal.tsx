import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  calculatorLibraryApi,
  type CalculatorPromotionDetail,
} from "@/lib/scenarios";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";

import "./scenarios.css";

function fmtJson(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function CalculatorPromotionReviewModal({
  requestId,
  onClose,
  onDecided,
}: {
  requestId: string;
  onClose: () => void;
  onDecided?: () => void;
}) {
  const [detail, setDetail] = useState<CalculatorPromotionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [reviewedConfirmed, setReviewedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setReviewedConfirmed(false);
    void calculatorLibraryApi
      .getPromotion(requestId)
      .then((d) => {
        if (alive) setDetail(d);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "Could not load promotion request.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [requestId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const decide = async (allow: boolean) => {
    if (!detail || busy) return;
    if (allow && !reviewedConfirmed) {
      toast.error("Please confirm you have reviewed the full calculator snapshot before approving.");
      return;
    }
    setBusy(true);
    try {
      const res = await calculatorLibraryApi.decidePromotion(
        detail.request_id,
        allow,
        reason,
        allow ? detail.document_sha256 : undefined,
      );
      if (!allow) {
        toast.success(`Declined calculator promotion "${detail.title}"`);
      } else if (res.applied) {
        toast.success(`Approved and published "${detail.title}" to ${detail.target_scope_label}`);
      } else {
        toast.success(`Stage approved — advanced "${detail.title}" to next approver`);
      }
      onDecided?.();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision.");
    } finally {
      setBusy(false);
    }
  };

  const snap = detail?.document_snapshot ?? null;
  const diff = detail?.diff;
  const hasAnyDiff = Boolean(
    diff &&
      !diff.is_new &&
      (diff.formulas_changed.length > 0 ||
        diff.formulas_added.length > 0 ||
        diff.formulas_removed.length > 0 ||
        diff.inputs_added.length > 0 ||
        diff.inputs_removed.length > 0 ||
        diff.inputs_changed.length > 0 ||
        diff.outputs_added.length > 0 ||
        diff.outputs_removed.length > 0 ||
        (diff.outputs_changed?.length ?? 0) > 0 ||
        diff.tables_changed.length > 0 ||
        (diff.cases_changed?.length ?? 0) > 0 ||
        diff.periods_changed ||
        (diff.metadata_changed?.length ?? 0) > 0),
  );

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Review calculator promotion"
      data-testid={`calculator-promotion-review-${requestId}`}
      onClick={onClose}
    >
      <div
        className="dialog"
        style={{ width: "min(860px, calc(100vw - 24px))", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <ShieldCheck size={16} style={{ color: "var(--brand-accent)" }} />
            <strong style={{ fontSize: 15 }} className="truncate">
              {detail ? `Review: ${detail.title}` : "Review calculator promotion"}
            </strong>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </Button>
        </div>

        {loading && (
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "20px 0" }}>
            <Loader2 size={14} className="animate-spin" /> Loading calculator snapshot…
          </div>
        )}
        {error && <div className="alert-box" style={{ marginTop: 12 }}>{error}</div>}

        {detail && !loading && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 12 }}>
            {/* Metadata summary */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <Badge variant="accent">{detail.target_scope_label}</Badge>
              <Badge variant="outline">slug: {detail.target_slug}</Badge>
              <Badge variant="outline">{detail.request_kind.replace("_", " ")}</Badge>
              <Badge variant="secondary">{detail.category || "Custom"}</Badge>
              <Badge variant={detail.desired_agent_discoverable ? "accent" : "secondary"}>
                <Bot size={11} />
                {detail.desired_agent_discoverable ? "Agent discoverable: ON" : "Agent discoverable: OFF"}
              </Badge>
              <span className="lbl">
                Requested by {detail.requested_by_name || detail.requested_by} · {dateTime(detail.created_at)}
              </span>
            </div>

            {detail.tags?.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <span className="lbl" style={{ fontSize: 11.5 }}>Tags:</span>
                {detail.tags.map((t) => (
                  <Badge key={t} variant="outline">{t}</Badge>
                ))}
              </div>
            )}

            {detail.description && (
              <div className="aside-card">
                <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>Description</div>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>{detail.description}</div>
              </div>
            )}

            {detail.rationale && (
              <div className="aside-card">
                <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>Requester rationale</div>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>{detail.rationale}</div>
              </div>
            )}

            {detail.when_to_use && (
              <div className="aside-card">
                <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>Agent trigger guidance (when_to_use)</div>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>{detail.when_to_use}</div>
              </div>
            )}

            {/* Approval Stages */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {detail.stages.map((st, idx) => (
                <div
                  key={idx}
                  className="aside-card"
                  style={{
                    flex: "1 1 180px",
                    borderColor:
                      st.status === "approved"
                        ? "var(--ok-ink)"
                        : st.status === "declined"
                          ? "var(--alert-ink)"
                          : idx === detail.current_stage && detail.status === "pending"
                            ? "var(--brand-accent)"
                            : undefined,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontSize: 12.5 }}>
                      Stage {st.stage}: {st.label || st.id || st.kind}
                    </strong>
                    <Badge variant={st.status === "approved" ? "accent" : st.status === "declined" ? "destructive" : "outline"}>
                      {st.status}
                    </Badge>
                  </div>
                  {st.decided_by && (
                    <div className="lbl" style={{ marginTop: 4, fontSize: 11.5 }}>
                      {st.decided_by} · {st.decided_at ? dateTime(st.decided_at) : ""}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Golden Test Cases (with explicit tolerances + existing target regression results) */}
            {detail.test_results && (
              <div className="aside-card">
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  {detail.test_results.total === 0 ? (
                    <AlertTriangle size={14} style={{ color: "var(--warn-ink, #b45309)" }} />
                  ) : detail.test_results.all_passed ? (
                    <CheckCircle2 size={14} style={{ color: "var(--ok-ink)" }} />
                  ) : (
                    <XCircle size={14} style={{ color: "var(--alert-ink)" }} />
                  )}
                  <strong style={{ fontSize: 13 }}>
                    Golden test cases: {detail.test_results.passed}/{detail.test_results.total} passed
                  </strong>
                </div>
                {detail.test_results.total === 0 ? (
                  <div className="lbl" style={{ fontSize: 12 }}>No golden test cases submitted with this request.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {detail.test_results.cases.map((tc) => (
                      <div key={tc.name} style={{ fontSize: 12.5 }}>
                        <strong>{tc.name}:</strong>{" "}
                        {tc.checks.map((ck, i) => (
                          <span key={i} style={{ marginRight: 10 }}>
                            {ck.label} = <strong>{ck.actual_text}</strong> (expected {String(ck.expected)},{" "}
                            tol {ck.tolerance !== undefined ? `±${ck.tolerance}` : "default ±1e-6"}){" "}
                            <span style={{ color: ck.passed ? "var(--ok-ink)" : "var(--alert-ink)" }}>
                              {ck.passed ? "✓" : "✗"}
                            </span>
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                {detail.test_results.dropped_target_tests && detail.test_results.dropped_target_tests.length > 0 && (
                  <div className="alert-box" style={{ marginTop: 8, fontSize: 12 }}>
                    <strong>Dropped published tests:</strong>{" "}
                    {detail.test_results.dropped_target_tests.join(", ")}
                  </div>
                )}

                {detail.test_results.existing_target_test_results && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line)", fontSize: 12 }}>
                    <strong>Published target regression check:</strong>{" "}
                    {detail.test_results.existing_target_test_results.all_passed ? (
                      <span style={{ color: "var(--ok-ink)" }}>
                        All {detail.test_results.existing_target_test_results.total} existing tests still pass
                      </span>
                    ) : (
                      <span style={{ color: "var(--alert-ink)" }}>
                        {detail.test_results.existing_target_test_results.failed}/
                        {detail.test_results.existing_target_test_results.total} existing target tests failed
                        {detail.test_results.existing_target_test_results.error
                          ? ` (${detail.test_results.existing_target_test_results.error})`
                          : ""}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Complete Semantic Diff if updating an existing shared calculator */}
            {diff && !diff.is_new && (
              <div className="aside-card">
                <strong style={{ fontSize: 13 }}>Changes vs currently published version</strong>
                <div className="lbl" style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 5, fontSize: 12 }}>
                  {(diff.metadata_changed ?? []).map((mc) => (
                    <div key={mc.field}>
                      Metadata <code>{mc.field}</code>: <code>{fmtJson(mc.before)}</code> → <code>{fmtJson(mc.after)}</code>
                    </div>
                  ))}
                  {diff.periods_changed && (
                    <div>
                      Periods: <code>{fmtJson(diff.periods_before)}</code> → <code>{fmtJson(diff.periods_after)}</code>
                    </div>
                  )}
                  {diff.formulas_changed.map((fc) => (
                    <div key={fc.name}>
                      Formula <code>{fc.name}</code>: <code>{fc.before}</code> → <code>{fc.after}</code>
                    </div>
                  ))}
                  {diff.formulas_added.map((fa) => (
                    <div key={fa.name}>+ Formula <code>{fa.name}</code> = <code>{fa.formula}</code></div>
                  ))}
                  {diff.formulas_removed.map((fr) => (
                    <div key={fr.name}>− Formula <code>{fr.name}</code></div>
                  ))}
                  {diff.inputs_added.length > 0 && (
                    <div>+ Inputs added: {diff.inputs_added.join(", ")}</div>
                  )}
                  {diff.inputs_removed.length > 0 && (
                    <div>− Inputs removed: {diff.inputs_removed.join(", ")}</div>
                  )}
                  {(diff.inputs_changed_detail ?? []).map((ic) => (
                    <div key={ic.name}>
                      ~ Input <code>{ic.name}</code>: <code>{fmtJson(ic.before)}</code> → <code>{fmtJson(ic.after)}</code>
                    </div>
                  ))}
                  {diff.outputs_added.length > 0 && (
                    <div>+ Outputs added: {diff.outputs_added.join(", ")}</div>
                  )}
                  {diff.outputs_removed.length > 0 && (
                    <div>− Outputs removed: {diff.outputs_removed.join(", ")}</div>
                  )}
                  {(diff.outputs_changed ?? []).map((oc) => (
                    <div key={oc.name}>
                      ~ Output <code>{oc.name}</code>: <code>{fmtJson(oc.before)}</code> → <code>{fmtJson(oc.after)}</code>
                    </div>
                  ))}
                  {(diff.tables_changed_detail ?? []).map((tc) => (
                    <div key={tc.name}>
                      ~ Table <code>{tc.name}</code>: <code>{fmtJson(tc.before)}</code> → <code>{fmtJson(tc.after)}</code>
                    </div>
                  ))}
                  {(diff.cases_changed?.length ?? 0) > 0 && (
                    <div>~ Saved cases changed: {diff.cases_changed!.join(", ")}</div>
                  )}
                  {!hasAnyDiff && <div>No document or metadata changes detected.</div>}
                </div>
              </div>
            )}

            {!snap ? (
              <div className="aside-card">
                <div className="lbl" style={{ fontSize: 12.5 }}>
                  Snapshot redacted or unavailable for this request status (<code>{detail.status}</code>).
                  Immutable SHA-256: <code>{detail.document_sha256}</code>
                </div>
              </div>
            ) : (
              <>
                {/* Base Outputs */}
                {detail.results && detail.results.length > 0 && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>Base-case outputs</div>
                    <div className="sc-chat-metrics">
                      {detail.results.map((r) => (
                        <div key={r.name} className={cn("sc-chat-metric", r.tone && `tone-${r.tone}`)}>
                          <div className="lbl">{r.label}</div>
                          <div className="sc-chat-metric-val">{r.text}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Periods */}
                {snap.periods && (
                  <div className="aside-card">
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>Multi-period schedule</div>
                    <div className="lbl" style={{ fontSize: 12 }}>
                      {snap.periods.count} periods
                      {snap.periods.labels?.length ? ` (${snap.periods.labels.join(", ")})` : ""}
                    </div>
                  </div>
                )}

                {/* Full Inputs Table */}
                <div>
                  <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                    Inputs ({snap.inputs?.length ?? 0})
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table className="sc-table" style={{ width: "100%", fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left" }}>Name</th>
                          <th style={{ textAlign: "left" }}>Label</th>
                          <th style={{ textAlign: "left" }}>Type</th>
                          <th style={{ textAlign: "left" }}>Default</th>
                          <th style={{ textAlign: "left" }}>Range / Options</th>
                          <th style={{ textAlign: "left" }}>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(snap.inputs ?? []).map((inp) => (
                          <tr key={inp.name}>
                            <td><code>{inp.name}</code></td>
                            <td>{inp.label}</td>
                            <td>{inp.type}{inp.unit ? ` (${inp.unit})` : ""}{inp.per_period ? " · per period" : ""}</td>
                            <td><code>{fmtJson(inp.default)}</code></td>
                            <td>
                              {inp.options?.length
                                ? inp.options.join(", ")
                                : inp.min !== undefined || inp.max !== undefined
                                  ? `${inp.min ?? "−∞"} .. ${inp.max ?? "+∞"}${inp.step !== undefined ? ` (step ${inp.step})` : ""}`
                                  : "—"}
                            </td>
                            <td>{inp.note || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Lookup Tables */}
                {snap.tables && snap.tables.length > 0 && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                      Lookup tables ({snap.tables.length})
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {snap.tables.map((tbl) => (
                        <div key={tbl.name} className="aside-card">
                          <div style={{ fontSize: 12.5, marginBottom: 6 }}>
                            <strong>{tbl.label || tbl.name}</strong> (<code>{tbl.name}</code> · type: {tbl.type})
                          </div>
                          <div style={{ overflowX: "auto" }}>
                            <table className="sc-table" style={{ width: "100%", fontSize: 11.5 }}>
                              <thead>
                                <tr>
                                  <th style={{ textAlign: "left" }}>Key</th>
                                  <th style={{ textAlign: "left" }}>Value</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(tbl.keys ?? []).map((k, rIdx) => (
                                  <tr key={rIdx}>
                                    <td><code>{fmtJson(k)}</code></td>
                                    <td><code>{fmtJson(tbl.values?.[rIdx])}</code></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Formulas & Plain-English Working */}
                {detail.working && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                      Formulas ({detail.working.length}) · SHA-256 <code>{detail.document_sha256.slice(0, 12)}</code>
                    </div>
                    <div className="sc-working-list">
                      {detail.working.map((w) => (
                        <div key={w.name} className="sc-working-row">
                          <div className="sc-working-expr">
                            <strong style={{ color: "var(--text)" }}>{w.label}</strong>{" "}
                            <code style={{ fontSize: 11.5 }}>{w.name}</code>
                            {w.per_period && <span className="lbl"> (per period)</span>}
                            <div style={{ fontSize: 12.5, marginTop: 2 }}>{w.plain}</div>
                            <code className="lbl" style={{ fontSize: 11.5 }}>{w.formula}</code>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Outputs & Thresholds */}
                <div>
                  <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                    Outputs &amp; thresholds ({snap.outputs?.length ?? 0})
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
                    {(snap.outputs ?? []).map((o) => {
                      const out = typeof o === "string" ? { name: o, label: o } : o;
                      return (
                        <div key={out.name} className="aside-card" style={{ padding: "6px 10px" }}>
                          <strong>{out.label || out.name}</strong> (<code>{out.name}</code>)
                          {"format" in out && out.format ? ` · ${out.format}` : ""}
                          {"good" in out && out.good ? ` · good: ${out.good}` : ""}
                          {"bad" in out && out.bad ? ` · bad: ${out.bad}` : ""}
                          {"headline" in out && out.headline ? " · headline" : ""}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Saved Cases */}
                {snap.cases && snap.cases.length > 0 && (
                  <div>
                    <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
                      Saved cases ({snap.cases.length})
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
                      {snap.cases.map((c) => (
                        <div key={c.name} className="aside-card" style={{ padding: "6px 10px" }}>
                          <strong>{c.name}:</strong> <code>{fmtJson(c.values)}</code>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Decision Footer */}
            {detail.status === "pending" && detail.can_decide ? (
              <div
                style={{
                  borderTop: "1px solid var(--line)",
                  paddingTop: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={reviewedConfirmed}
                    onChange={(e) => setReviewedConfirmed(e.target.checked)}
                    data-testid="confirm-snapshot-reviewed"
                  />
                  <span>
                    I have reviewed the complete snapshot (inputs, tables, formulas, outputs, and test cases) for{" "}
                    <code>{detail.document_sha256.slice(0, 12)}</code>.
                  </span>
                </label>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Optional approval note or decline reason…"
                  maxLength={500}
                />
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                  <Button variant="ghost" onClick={onClose}>
                    Close
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
                    Decline
                  </Button>
                  <Button
                    variant="accent"
                    disabled={busy || !reviewedConfirmed || !snap}
                    onClick={() => void decide(true)}
                  >
                    {busy ? "Recording…" : "Approve"}
                  </Button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                {detail.why_not && (
                  <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <AlertTriangle size={13} />
                    {detail.why_not}
                  </span>
                )}
                <Button variant="outline" style={{ marginLeft: "auto" }} onClick={onClose}>
                  Close
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
