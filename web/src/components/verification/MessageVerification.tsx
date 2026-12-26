import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flag,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Stamp,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import type { Message } from "@/lib/api";
import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import {
  useAnswerVerification,
  verificationApi,
  VERDICT_LABELS,
  type ClaimVerdict,
  type VerifiedClaim,
} from "@/lib/verification";
import { InMenu, MenuItem } from "../ui/Menu";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import { useMessageVerificationScope } from "./ClaimHighlightContext";
import { useProofInspector } from "./ProofContext";
import "./verification.css";

function verdictVariant(
  verdict: ClaimVerdict,
): "success" | "warning" | "destructive" | "secondary" {
  if (verdict === "supported" || verdict === "calculated") return "success";
  if (verdict === "partial") return "warning";
  if (verdict === "unsupported") return "destructive";
  return "secondary";
}

function scoreLabel(passed: number, total: number): string {
  const flagged = total - passed;
  if (flagged <= 0) {
    return `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`;
  }
  return `${passed} of ${total} verified, ${flagged} need${flagged === 1 ? "s" : ""} a look`;
}

export function MessageVerification({ message }: { message: Message }) {
  const { spaceId, closed } = useSpace();
  const scope = useMessageVerificationScope();
  const inspector = useProofInspector();
  const fallback = useAnswerVerification(
    scope ? "" : spaceId,
    scope ? "" : message.message_id,
    scope ? "" : String(message.body?.text ?? ""),
  );

  const state = scope ? scope.state : fallback.state;
  const refreshFull = scope ? scope.refreshFull : fallback.refreshFull;
  const startCheck = scope ? scope.startCheck : fallback.startCheck;
  const updateLocal = scope ? scope.updateLocal : fallback.updateLocal;

  const [localOpen, setLocalOpen] = useState(false);
  const panelOpen = scope ? scope.panelOpen : localOpen;
  const setPanelOpen = scope ? scope.setPanelOpen : setLocalOpen;
  const focusedClaim = scope ? scope.focusedClaim : null;

  const [loadingClaims, setLoadingClaims] = useState(false);
  const [startingCheck, setStartingCheck] = useState(false);
  const [askedToCheck, setAskedToCheck] = useState(false);
  const [showInlineVerified, setShowInlineVerified] = useState(false);

  // Inline fallback sign-off & report forms (used only when ProofDrawer isn't mounted, e.g. thread drawer)
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveNote, setApproveNote] = useState("");
  const [approving, setApproving] = useState(false);
  const [approvalsExpanded, setApprovalsExpanded] = useState(false);
  const [reportingClaim, setReportingClaim] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const claimRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!inspector && panelOpen && focusedClaim != null) {
      const el = claimRefs.current[focusedClaim];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [inspector, panelOpen, focusedClaim, state?.claims]);

  const claims: VerifiedClaim[] = state?.claims ?? [];
  const flaggedInline = useMemo(
    () => claims.filter((c) => !c.passes && !c.waiting),
    [claims],
  );
  const passingInline = useMemo(
    () => claims.filter((c) => c.passes && !c.waiting),
    [claims],
  );

  if (!state) return null;

  const hasCheckedClaims = state.status === "done" && state.total > 0;
  const isWorking = state.status === "queued" || state.status === "checking";
  const isFailed = state.status === "failed";
  const isStale = state.status === "stale";
  const canManualCheck = state.status === "none" && state.can_check;
  const approvals = state.approvals ?? [];
  const reports = state.reports ?? [];
  const myApproval = approvals.find((a) => a.mine);
  const canSignOff = state.can_approve && !myApproval;
  const nothingToCheck = askedToCheck && state.status === "done" && state.total === 0;
  const outdatedFiles = scope?.outdatedFiles ?? [];
  const hasSources = Boolean(
    scope?.citations &&
      (scope.citations.cited.length > 0 || scope.citations.others.length > 0),
  );
  const pendingCount = state.pending ?? 0;

  const hasAnythingToShow =
    hasCheckedClaims ||
    isWorking ||
    isFailed ||
    isStale ||
    canManualCheck ||
    nothingToCheck ||
    approvals.length > 0 ||
    reports.length > 0 ||
    outdatedFiles.length > 0 ||
    canSignOff;

  if (!hasAnythingToShow) return null;

  const openInspectorOrToggle = async (focusClaimN: number | null = null) => {
    if (inspector) {
      if (
        inspector.activeProof?.message.message_id === message.message_id &&
        inspector.activeProof.tab === "proof" &&
        focusClaimN === null
      ) {
        inspector.closeProof();
        return;
      }
      inspector.openProof({
        message,
        tab: "proof",
        focusedClaim: focusClaimN,
        citations: scope?.citations,
        outdatedFiles: scope?.outdatedFiles,
      });
      if (!state.claims && (hasCheckedClaims || isWorking || isFailed)) {
        void refreshFull().catch(() => undefined);
      }
      return;
    }
    const next = !panelOpen;
    setPanelOpen(next);
    if (next && !state.claims && (hasCheckedClaims || isWorking || isFailed)) {
      setLoadingClaims(true);
      try {
        await refreshFull();
      } catch (err) {
        toast.error((err as Error).message || "Could not load claim details");
      } finally {
        setLoadingClaims(false);
      }
    }
  };

  const handleCheckNow = async () => {
    if (startingCheck) return;
    setStartingCheck(true);
    try {
      await startCheck();
      setAskedToCheck(true);
    } catch (err) {
      toast.error((err as Error).message || "Could not start answer check");
    } finally {
      setStartingCheck(false);
    }
  };

  const handleDeskApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (approving) return;
    setApproving(true);
    try {
      const res = await verificationApi.deskApprove(
        "message",
        message.message_id,
        approveNote.trim(),
      );
      updateLocal({ ...state, approvals: res.approvals });
      setApproveNote("");
      setApproveOpen(false);
      toast.success("Marked as desk-approved");
    } catch (err) {
      toast.error((err as Error).message || "Could not mark as desk-approved");
    } finally {
      setApproving(false);
    }
  };

  const handleWithdraw = async (deskApprovalId: string) => {
    if (
      !(await confirmDialog({
        title: "Withdraw your desk approval?",
        body: "This answer will no longer show your approval.",
        confirm: "Withdraw",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await verificationApi.withdrawDeskApproval(deskApprovalId);
      updateLocal({
        ...state,
        approvals: approvals.filter((a) => a.desk_approval_id !== deskApprovalId),
      });
      toast.success("Desk approval withdrawn");
    } catch (err) {
      toast.error((err as Error).message || "Could not withdraw desk approval");
    }
  };

  const handleReportSubmit = async (e: React.FormEvent, claim: VerifiedClaim) => {
    e.preventDefault();
    const cleanReason = reportReason.trim();
    if (cleanReason.length < 3 || submittingReport) return;
    setSubmittingReport(true);
    try {
      const res = await verificationApi.reportCitation({
        message_id: message.message_id,
        claim_n: claim.n,
        reason: cleanReason,
        evidence: claim.evidence[0],
      });
      updateLocal({ ...state, reports: res.reports });
      setReportingClaim(null);
      setReportReason("");
      toast.success("Bad citation reported");
    } catch (err) {
      toast.error((err as Error).message || "Could not submit report");
    } finally {
      setSubmittingReport(false);
    }
  };

  const allPassed = hasCheckedClaims && state.passed === state.total;
  const inspectorOpenForThis = Boolean(
    inspector?.activeProof?.message.message_id === message.message_id &&
      inspector.activeProof.tab === "proof",
  );

  return (
    <div className="verif-wrap" data-testid="conclave-message-verification">
      <div className="verif-strip">
        {hasCheckedClaims && (
          <button
            type="button"
            className={cn(
              "verif-trigger",
              allPassed ? "is-ok" : "is-warn",
              inspectorOpenForThis && "is-active",
            )}
            aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
            onClick={() => void openInspectorOrToggle()}
          >
            {allPassed ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
            <span>{scoreLabel(state.passed, state.total)}</span>
            {!inspector && (panelOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
          </button>
        )}

        {nothingToCheck && (
          <span className="lbl" role="status">
            No verifiable figures in this answer.
          </span>
        )}

        {isWorking && (
          <button
            type="button"
            className={cn("verif-trigger", inspectorOpenForThis && "is-active")}
            aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
            onClick={() => void openInspectorOrToggle()}
          >
            <Loader2 size={12} className="animate-spin" />
            <span>
              {state.total > 0 && pendingCount > 0
                ? `${state.passed} verified · checking ${pendingCount} more…`
                : "Checking claims against sources…"}
            </span>
          </button>
        )}

        {isFailed && (
          <>
            <span className="verif-trigger is-err" role="status">
              <AlertCircle size={12} />
              <span>{state.error || "Couldn't finish checking"}</span>
            </span>
            {state.can_check && (
              <button
                type="button"
                className="verif-quiet-btn"
                disabled={startingCheck}
                onClick={() => void handleCheckNow()}
              >
                <RotateCcw size={11} />
                {startingCheck ? "Starting…" : "Try again"}
              </button>
            )}
          </>
        )}

        {isStale && (
          <>
            <span className="verif-trigger is-warn" role="status">
              <AlertTriangle size={12} />
              <span>Answer changed since last check</span>
            </span>
            {state.can_check && (
              <button
                type="button"
                className="verif-quiet-btn"
                disabled={startingCheck}
                onClick={() => void handleCheckNow()}
              >
                <RotateCcw size={11} />
                {startingCheck ? "Starting…" : "Check again"}
              </button>
            )}
          </>
        )}

        {/* Direct 1-click Verify pill on unchecked answers with checkable claims */}
        {canManualCheck && (
          <>
            <button
              type="button"
              className="verif-trigger is-subtle"
              disabled={startingCheck}
              title={
                hasSources
                  ? "Check figures, dates, and quotes against cited sources"
                  : "No sources were read — verify figures independently or run a check"
              }
              onClick={() => void handleCheckNow()}
            >
              <ShieldCheck size={12} />
              <span>
                {startingCheck
                  ? "Verifying…"
                  : hasSources
                    ? "Verify"
                    : "No sources · Verify"}
              </span>
            </button>
            <InMenu>
              <MenuItem
                icon={<ShieldCheck size={14} />}
                title="Check every figure against its source"
                disabled={startingCheck}
                onClick={() => void handleCheckNow()}
              >
                {startingCheck ? "Starting…" : "Check this answer"}
              </MenuItem>
            </InMenu>
          </>
        )}

        {/* File version drift indicator */}
        {outdatedFiles.length > 0 && (
          <button
            type="button"
            className="verif-trigger is-warn"
            title={`${outdatedFiles[0]!.name} has a newer version (v${outdatedFiles[0]!.latestVersion}) in this room`}
            onClick={() => void openInspectorOrToggle()}
          >
            <span>Based on v{outdatedFiles[0]!.citedVersion}</span>
          </button>
        )}

        {/* Desk-approved indicator */}
        {approvals.length > 0 && (
          <button
            type="button"
            className="verif-signoff-pill"
            aria-expanded={inspector ? inspectorOpenForThis : approvalsExpanded}
            onClick={() => {
              if (inspector) void openInspectorOrToggle();
              else setApprovalsExpanded((o) => !o);
            }}
          >
            <Stamp size={11} />
            <span>
              Desk-approved by {approvals[0]!.approved_by_name}
              {approvals.length > 1 ? ` +${approvals.length - 1}` : ""}
            </span>
          </button>
        )}

        {canSignOff && (
          <InMenu>
            <MenuItem
              icon={<Stamp size={14} />}
              onClick={() => {
                if (inspector) void openInspectorOrToggle();
                else setApproveOpen((o) => !o);
              }}
            >
              Desk-approve
            </MenuItem>
          </InMenu>
        )}

        {reports.length > 0 && (
          <button
            type="button"
            className="verif-quiet-btn"
            style={{ color: "var(--warn-ink)" }}
            onClick={() => void openInspectorOrToggle()}
          >
            <Flag size={11} />
            {reports.length} citation{reports.length === 1 ? "" : "s"} reported
          </button>
        )}
      </div>

      {/* Inline fallback forms & panel when ProofDrawer is not mounted (e.g. inside ThreadDrawer) */}
      {!inspector && approvalsExpanded && approvals.length > 0 && (
        <div className="verif-inline-form">
          {approvals.map((a) => (
            <div
              key={a.desk_approval_id}
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div style={{ fontSize: 12 }}>
                <strong>{a.approved_by_name}</strong>{" "}
                <span className="lbl">{dateTime(a.created_at)}</span>
                {a.note && <div style={{ color: "var(--soft)", marginTop: 2 }}>{a.note}</div>}
              </div>
              {a.mine && !closed && (
                <Button size="sm" variant="ghost" onClick={() => void handleWithdraw(a.desk_approval_id)}>
                  Withdraw
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {!inspector && approveOpen && canSignOff && (
        <form className="verif-inline-form" onSubmit={(e) => void handleDeskApprove(e)}>
          <label className="lbl" htmlFor={`desk-note-${message.message_id}`}>
            Mark this answer as desk-approved (optional note)
          </label>
          <input
            id={`desk-note-${message.message_id}`}
            className="verif-inline-input"
            value={approveNote}
            maxLength={500}
            onChange={(e) => setApproveNote(e.target.value)}
            placeholder="e.g. Checked figures against Q4 filing…"
          />
          <div className="verif-inline-actions">
            <Button type="button" size="sm" variant="ghost" onClick={() => setApproveOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="accent" disabled={approving}>
              <Stamp size={12} />
              {approving ? "Saving…" : "Desk-approve"}
            </Button>
          </div>
        </form>
      )}

      {!inspector && panelOpen && (
        <div className="verif-panel" role="region" aria-label="Claim verification details">
          <div className="verif-panel-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 12.5 }}>
                {hasCheckedClaims
                  ? scoreLabel(state.passed, state.total)
                  : isWorking
                    ? "Checking claims…"
                    : "Verification details"}
              </strong>
              {state.finished_at && <span className="lbl">Checked {dateTime(state.finished_at)}</span>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {state.can_check && (
                <Button size="sm" variant="ghost" disabled={startingCheck} onClick={() => void handleCheckNow()}>
                  <RotateCcw size={11} />
                  Re-check
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setPanelOpen(false)}>
                Hide
              </Button>
            </div>
          </div>

          {loadingClaims && claims.length === 0 && (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Loader2 size={12} className="animate-spin" /> Loading claims…
            </div>
          )}

          {/* Exceptions first */}
          {flaggedInline.length > 0 && (
            <div className="verif-claim-list">
              {flaggedInline.map((c) => {
                const isUnsupported = c.verdict === "unsupported";
                const claimReports = reports.filter((r) => r.claim_n === c.n);
                return (
                  <div
                    key={c.n}
                    ref={(el) => {
                      claimRefs.current[c.n] = el;
                    }}
                    className={cn(
                      "verif-claim-row",
                      isUnsupported ? "is-unsupported" : c.verdict === "partial" ? "is-flagged" : "is-unchecked",
                      focusedClaim === c.n && "is-focused",
                    )}
                  >
                    <div className="verif-claim-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Badge variant={verdictVariant(c.verdict)}>{VERDICT_LABELS[c.verdict]}</Badge>
                        {c.context && <span className="verif-claim-context">{c.context}</span>}
                      </div>
                      {!closed && (
                        <button
                          type="button"
                          className="verif-quiet-btn"
                          onClick={() => {
                            setReportingClaim(reportingClaim === c.n ? null : c.n);
                            setReportReason("");
                          }}
                        >
                          <Flag size={11} />
                          Report
                        </button>
                      )}
                    </div>
                    <div className="verif-claim-text">{c.text}</div>
                    {c.note && <div className="verif-claim-note">{c.note}</div>}
                    {c.evidence && c.evidence.length > 0 && (
                      <div className="verif-evidence-row">
                        {c.evidence.map((ev, idx) => (
                          <EvidenceLink
                            key={`${ev.server}:${ev.object_ref}:${idx}`}
                            evidence={ev}
                            context={{ spaceId, messageId: message.message_id }}
                          />
                        ))}
                      </div>
                    )}
                    {claimReports.length > 0 && (
                      <div className="lbl" style={{ color: "var(--warn-ink)" }}>
                        {claimReports.map((r) => (
                          <div key={r.report_id}>
                            Reported by {r.reported_by_name}: “{r.reason}”
                          </div>
                        ))}
                      </div>
                    )}
                    {reportingClaim === c.n && (
                      <form className="verif-inline-form" onSubmit={(e) => void handleReportSubmit(e, c)}>
                        <input
                          className="verif-inline-input"
                          required
                          minLength={3}
                          maxLength={1000}
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value)}
                          placeholder="Say what is wrong with this citation…"
                          aria-label={`Reason citation on claim ${c.n} is wrong`}
                        />
                        <div className="verif-inline-actions">
                          <Button type="button" size="sm" variant="ghost" onClick={() => setReportingClaim(null)}>
                            Cancel
                          </Button>
                          <Button
                            type="submit"
                            size="sm"
                            variant="accent"
                            disabled={reportReason.trim().length < 3 || submittingReport}
                          >
                            {submittingReport ? "Submitting…" : "Submit report"}
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {passingInline.length > 0 && (
            <>
              {flaggedInline.length > 0 && (
                <button
                  type="button"
                  className="verif-quiet-btn"
                  aria-expanded={showInlineVerified}
                  onClick={() => setShowInlineVerified((v) => !v)}
                >
                  {showInlineVerified ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span>
                    {showInlineVerified ? "Hide" : "Show"} {passingInline.length} verified claim
                    {passingInline.length === 1 ? "" : "s"}
                  </span>
                </button>
              )}
              {(flaggedInline.length === 0 || showInlineVerified) && (
                <div className="verif-claim-list">
                  {passingInline.map((c) => (
                    <div
                      key={c.n}
                      ref={(el) => {
                        claimRefs.current[c.n] = el;
                      }}
                      className={cn("verif-claim-row", focusedClaim === c.n && "is-focused")}
                    >
                      <div className="verif-claim-top">
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <Badge variant="success">{VERDICT_LABELS[c.verdict]}</Badge>
                          {c.context && <span className="verif-claim-context">{c.context}</span>}
                        </div>
                      </div>
                      <div className="verif-claim-text">{c.text}</div>
                      {c.calculations && c.calculations.length > 0 && (
                        <div className="verif-calc-box">
                          {c.calculations.map((calc, idx) => (
                            <div key={idx} className="verif-calc-expr">
                              {calc.expression}
                              {calc.result !== undefined ? ` = ${calc.result}` : ""}
                            </div>
                          ))}
                        </div>
                      )}
                      {c.evidence && c.evidence.length > 0 && (
                        <div className="verif-evidence-row">
                          {c.evidence.map((ev, idx) => (
                            <EvidenceLink
                              key={`${ev.server}:${ev.object_ref}:${idx}`}
                              evidence={ev}
                              context={{ spaceId, messageId: message.message_id }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
