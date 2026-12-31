import { AlertTriangle, Bot, CheckCircle2, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api";
import { calculatorLibraryApi, type CalculatorPromotionDetail } from "@/lib/scenarios";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import { HeadlineMetrics, SC_TABLE, SC_WORKING_ROW, ScDialog } from "./ui";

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

  const decide = async (allow: boolean) => {
    if (!detail || busy) return;
    if (allow && !reviewedConfirmed) {
      return void toast.error(
        "Please confirm you have reviewed the full calculator snapshot before approving.",
      );
    }
    setBusy(true);
    try {
      const res = await calculatorLibraryApi.decidePromotion(
        detail.request_id,
        allow,
        reason,
        allow ? detail.document_sha256 : undefined,
      );
      toast.success(
        !allow
          ? `Declined calculator promotion "${detail.title}"`
          : res.applied
            ? `Approved and published "${detail.title}" to ${detail.target_scope_label}`
            : `Stage approved — advanced "${detail.title}" to next approver`,
      );
      onDecided?.();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision.");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
        onDecided?.();
        void calculatorLibraryApi
          .getPromotion(detail.request_id)
          .then((d) => setDetail(d))
          .catch(() => onClose());
      }
    } finally {
      setBusy(false);
    }
  };

  const snap = detail?.document_snapshot ?? null;
  const diff = detail?.diff;
  const hasAnyDiff = Boolean(
    diff &&
    !diff.is_new &&
    (diff.formulas_changed.length ||
      diff.formulas_added.length ||
      diff.formulas_removed.length ||
      diff.inputs_added.length ||
      diff.inputs_removed.length ||
      diff.inputs_changed.length ||
      diff.outputs_added.length ||
      diff.outputs_removed.length ||
      (diff.outputs_changed?.length ?? 0) ||
      diff.tables_changed.length ||
      (diff.cases_changed?.length ?? 0) ||
      diff.periods_changed ||
      (diff.metadata_changed?.length ?? 0)),
  );

  return (
    <ScDialog
      open
      onClose={onClose}
      title={detail ? `Review: ${detail.title}` : "Review calculator promotion"}
      ariaLabel="Review calculator promotion"
      testId={`calculator-promotion-review-${requestId}`}
      widthClass="max-w-[860px]"
      icon={<ShieldCheck size={16} className="text-[var(--brand-accent)] shrink-0" />}
    >
      {loading && (
        <div className="lbl flex items-center gap-2 py-5">
          <Loader2 size={14} className="animate-spin" /> Loading calculator snapshot…
        </div>
      )}
      {error && <div className="alert-box mt-3">{error}</div>}

      {detail && !loading && (
        <div className="flex flex-col gap-3.5 mt-3">
          <div className="flex flex-wrap gap-2 items-center">
            <Badge variant="accent">{detail.target_scope_label}</Badge>
            <Badge variant="outline">slug: {detail.target_slug}</Badge>
            <Badge variant="outline">{detail.request_kind.replace("_", " ")}</Badge>
            <Badge variant="secondary">{detail.category || "Custom"}</Badge>
            <Badge variant={detail.desired_agent_discoverable ? "accent" : "secondary"}>
              <Bot size={11} />
              {detail.desired_agent_discoverable ? "Agent discoverable: ON" : "Agent discoverable: OFF"}
            </Badge>
            {detail.desired_required_for?.map((f) => (
              <Badge key={f} variant="accent">
                Required for {f}
              </Badge>
            ))}
            <span className="lbl">
              Requested by {detail.requested_by_name || detail.requested_by} · {dateTime(detail.created_at)}
            </span>
          </div>

          {detail.tags?.length > 0 && (
            <div className="flex gap-1.5 flex-wrap items-center">
              <span className="lbl text-[11.5px]">Tags:</span>
              {detail.tags.map((t) => (
                <Badge key={t} variant="outline">
                  {t}
                </Badge>
              ))}
            </div>
          )}

          {(
            [
              ["Description", detail.description],
              ["Requester rationale", detail.rationale],
              ["Agent trigger guidance (when_to_use)", detail.when_to_use],
              [
                "What approving it requires",
                detail.desired_required_for?.length
                  ? `Agents must use this calculator for ${detail.desired_required_for.join(", ")}. An answer that states one without it is marked for its readers.`
                  : "",
              ],
            ] as const
          ).map(([heading, body]) =>
            body ? (
              <div key={heading} className="aside-card">
                <div className="lbl font-semibold mb-1">{heading}</div>
                <div className="text-[13px] leading-normal">{body}</div>
              </div>
            ) : null,
          )}

          <div className="flex gap-2 flex-wrap">
            {detail.stages.map((st, idx) => (
              <div
                key={idx}
                className={cn(
                  "aside-card flex-[1_1_180px]",
                  st.status === "approved"
                    ? "!border-[var(--ok-ink)]"
                    : st.status === "declined"
                      ? "!border-[var(--alert-ink)]"
                      : idx === detail.current_stage &&
                        detail.status === "pending" &&
                        "!border-[var(--brand-accent)]",
                )}
              >
                <div className="flex justify-between items-center gap-1.5">
                  <strong className="text-[12.5px]">
                    Stage {st.stage}: {st.label || st.id || st.kind}
                  </strong>
                  <Badge
                    variant={
                      st.status === "approved"
                        ? "accent"
                        : st.status === "declined"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {st.status}
                  </Badge>
                </div>
                {st.decided_by && (
                  <div className="lbl mt-1 text-[11.5px]">
                    {st.decided_by} · {st.decided_at ? dateTime(st.decided_at) : ""}
                  </div>
                )}
              </div>
            ))}
          </div>

          {detail.test_results && (
            <div className="aside-card">
              <div className="flex items-center gap-1.5 mb-2">
                {detail.test_results.total === 0 ? (
                  <AlertTriangle size={14} className="text-[var(--warn-ink)]" />
                ) : detail.test_results.all_passed ? (
                  <CheckCircle2 size={14} className="text-[var(--ok-ink)]" />
                ) : (
                  <XCircle size={14} className="text-[var(--alert-ink)]" />
                )}
                <strong className="text-[13px]">
                  Golden test cases: {detail.test_results.passed}/{detail.test_results.total} passed
                </strong>
              </div>
              {detail.test_results.total === 0 ? (
                <div className="lbl text-xs">No golden test cases submitted with this request.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {detail.test_results.cases.map((tc) => (
                    <div key={tc.name} className="text-[12.5px]">
                      <strong>{tc.name}:</strong>{" "}
                      {tc.checks.map((ck, i) => (
                        <span key={i} className="mr-2.5">
                          {ck.label} = <strong>{ck.actual_text}</strong> (expected {String(ck.expected)}, tol{" "}
                          {ck.tolerance !== undefined ? `±${ck.tolerance}` : "default ±1e-6"}){" "}
                          <span className={ck.passed ? "text-[var(--ok-ink)]" : "text-[var(--alert-ink)]"}>
                            {ck.passed ? "✓" : "✗"}
                          </span>
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {detail.test_results.dropped_target_tests &&
                detail.test_results.dropped_target_tests.length > 0 && (
                  <div className="alert-box mt-2 text-xs">
                    <strong>Dropped published tests:</strong>{" "}
                    {detail.test_results.dropped_target_tests.join(", ")}
                  </div>
                )}

              {detail.test_results.existing_target_test_results && (
                <div className="mt-2 pt-2 border-t border-[var(--line)] text-xs">
                  <strong>Published target regression check:</strong>{" "}
                  {detail.test_results.existing_target_test_results.all_passed ? (
                    <span className="text-[var(--ok-ink)]">
                      All {detail.test_results.existing_target_test_results.total} existing tests still pass
                    </span>
                  ) : (
                    <span className="text-[var(--alert-ink)]">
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

          {diff && !diff.is_new && (
            <div className="aside-card">
              <strong className="text-[13px]">Changes vs currently published version</strong>
              <div className="lbl mt-1.5 flex flex-col gap-[5px] text-xs">
                {(diff.metadata_changed ?? []).map((mc) => (
                  <div key={mc.field}>
                    Metadata <code>{mc.field}</code>: <code>{fmtJson(mc.before)}</code> →{" "}
                    <code>{fmtJson(mc.after)}</code>
                  </div>
                ))}
                {diff.periods_changed && (
                  <div>
                    Periods: <code>{fmtJson(diff.periods_before)}</code> →{" "}
                    <code>{fmtJson(diff.periods_after)}</code>
                  </div>
                )}
                {diff.formulas_changed.map((fc) => (
                  <div key={fc.name}>
                    Formula <code>{fc.name}</code>: <code>{fc.before}</code> → <code>{fc.after}</code>
                  </div>
                ))}
                {diff.formulas_added.map((fa) => (
                  <div key={fa.name}>
                    + Formula <code>{fa.name}</code> = <code>{fa.formula}</code>
                  </div>
                ))}
                {diff.formulas_removed.map((fr) => (
                  <div key={fr.name}>
                    − Formula <code>{fr.name}</code>
                  </div>
                ))}
                {diff.inputs_added.length > 0 && <div>+ Inputs added: {diff.inputs_added.join(", ")}</div>}
                {diff.inputs_removed.length > 0 && (
                  <div>− Inputs removed: {diff.inputs_removed.join(", ")}</div>
                )}
                {(diff.inputs_changed_detail ?? []).map((ic) => (
                  <div key={ic.name}>
                    ~ Input <code>{ic.name}</code>: <code>{fmtJson(ic.before)}</code> →{" "}
                    <code>{fmtJson(ic.after)}</code>
                  </div>
                ))}
                {diff.outputs_added.length > 0 && <div>+ Outputs added: {diff.outputs_added.join(", ")}</div>}
                {diff.outputs_removed.length > 0 && (
                  <div>− Outputs removed: {diff.outputs_removed.join(", ")}</div>
                )}
                {(diff.outputs_changed ?? []).map((oc) => (
                  <div key={oc.name}>
                    ~ Output <code>{oc.name}</code>: <code>{fmtJson(oc.before)}</code> →{" "}
                    <code>{fmtJson(oc.after)}</code>
                  </div>
                ))}
                {(diff.tables_changed_detail ?? []).map((tc) => (
                  <div key={tc.name}>
                    ~ Table <code>{tc.name}</code>: <code>{fmtJson(tc.before)}</code> →{" "}
                    <code>{fmtJson(tc.after)}</code>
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
              <div className="lbl text-[12.5px]">
                Snapshot redacted or unavailable for this request status (<code>{detail.status}</code>).
                Immutable SHA-256: <code>{detail.document_sha256}</code>
              </div>
            </div>
          ) : (
            <>
              {detail.results && detail.results.length > 0 && (
                <div>
                  <div className="lbl font-semibold mb-1.5">Base-case outputs</div>
                  <HeadlineMetrics items={detail.results} max={detail.results.length} />
                </div>
              )}

              {snap.periods && (
                <div className="aside-card">
                  <div className="lbl font-semibold mb-1">Multi-period schedule</div>
                  <div className="lbl text-xs">
                    {snap.periods.count} periods
                    {snap.periods.labels?.length ? ` (${snap.periods.labels.join(", ")})` : ""}
                  </div>
                </div>
              )}

              <div>
                <div className="lbl font-semibold mb-1.5">Inputs ({snap.inputs?.length ?? 0})</div>
                <div className="overflow-x-auto">
                  <table className={cn(SC_TABLE, "text-xs")}>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Label</th>
                        <th>Type</th>
                        <th>Default</th>
                        <th>Range / Options</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(snap.inputs ?? []).map((inp) => (
                        <tr key={inp.name}>
                          <td>
                            <code>{inp.name}</code>
                          </td>
                          <td>{inp.label}</td>
                          <td>
                            {inp.type}
                            {inp.unit ? ` (${inp.unit})` : ""}
                            {inp.per_period ? " · per period" : ""}
                          </td>
                          <td>
                            <code>{fmtJson(inp.default)}</code>
                          </td>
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

              {snap.tables && snap.tables.length > 0 && (
                <div>
                  <div className="lbl font-semibold mb-1.5">Lookup tables ({snap.tables.length})</div>
                  <div className="flex flex-col gap-2">
                    {snap.tables.map((tbl) => (
                      <div key={tbl.name} className="aside-card">
                        <div className="text-[12.5px] mb-1.5">
                          <strong>{tbl.label || tbl.name}</strong> (<code>{tbl.name}</code> · type: {tbl.type}
                          )
                        </div>
                        <div className="overflow-x-auto">
                          <table className={cn(SC_TABLE, "text-[11.5px]")}>
                            <thead>
                              <tr>
                                <th>Key</th>
                                <th>Value</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(tbl.keys ?? []).map((k, rIdx) => (
                                <tr key={rIdx}>
                                  <td>
                                    <code>{fmtJson(k)}</code>
                                  </td>
                                  <td>
                                    <code>{fmtJson(tbl.values?.[rIdx])}</code>
                                  </td>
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

              {detail.working && (
                <div>
                  <div className="lbl font-semibold mb-1.5">
                    Formulas ({detail.working.length}) · SHA-256{" "}
                    <code>{detail.document_sha256.slice(0, 12)}</code>
                  </div>
                  <div className="flex flex-col gap-2">
                    {detail.working.map((w) => (
                      <div key={w.name} className={SC_WORKING_ROW}>
                        <div className="text-[13px] leading-[1.55] text-[var(--soft)] flex-[1_1_260px] min-w-0">
                          <strong className="text-[var(--text)]">{w.label}</strong>{" "}
                          <code className="text-[11.5px]">{w.name}</code>
                          {w.per_period && <span className="lbl"> (per period)</span>}
                          <div className="text-[12.5px] mt-0.5">{w.plain}</div>
                          <code className="lbl text-[11.5px]">{w.formula}</code>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="lbl font-semibold mb-1.5">
                  Outputs &amp; thresholds ({snap.outputs?.length ?? 0})
                </div>
                <div className="flex flex-col gap-1 text-xs">
                  {(snap.outputs ?? []).map((o) => {
                    const out = typeof o === "string" ? { name: o, label: o } : o;
                    return (
                      <div key={out.name} className="aside-card !px-2.5 !py-1.5">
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

              {snap.cases && snap.cases.length > 0 && (
                <div>
                  <div className="lbl font-semibold mb-1.5">Saved cases ({snap.cases.length})</div>
                  <div className="flex flex-col gap-1 text-xs">
                    {snap.cases.map((c) => (
                      <div key={c.name} className="aside-card !px-2.5 !py-1.5">
                        <strong>{c.name}:</strong> <code>{fmtJson(c.values)}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {detail.status === "pending" && detail.can_decide ? (
            <div className="border-t border-[var(--line)] pt-3 flex flex-col gap-2.5">
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewedConfirmed}
                  onChange={(e) => setReviewedConfirmed(e.target.checked)}
                  data-testid="confirm-snapshot-reviewed"
                />
                <span>
                  I have reviewed the complete snapshot (inputs, tables, formulas, outputs, and test cases)
                  for <code>{detail.document_sha256.slice(0, 12)}</code>.
                </span>
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Optional approval note or decline reason…"
                maxLength={500}
              />
              <div className="flex justify-end gap-2">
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
            <div className="flex justify-between items-center gap-2">
              {detail.why_not && (
                <span className="lbl inline-flex items-center gap-[5px]">
                  <AlertTriangle size={13} />
                  {detail.why_not}
                </span>
              )}
              <Button variant="outline" className="ml-auto" onClick={onClose}>
                Close
              </Button>
            </div>
          )}
        </div>
      )}
    </ScDialog>
  );
}
