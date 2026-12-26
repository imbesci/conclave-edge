import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flag,
  HelpCircle,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Stamp,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { useSpace } from "@/lib/space-context";
import { cn, dateTime, type GroupedCitation } from "@/lib/utils";
import {
  useAnswerVerification,
  verificationApi,
  VERDICT_LABELS,
  type ClaimVerdict,
  type VerifiedClaim,
} from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import type { ProofTab, ProofTarget } from "./ProofContext";
import "./proof.css";

const PROOF_WIDTH_KEY = "conclave.proofWidth";

function readProofWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PROOF_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 320 && raw <= 620) return raw;
  } catch {
    /* ignore */
  }
  return 396;
}

function cleanClaimText(raw: string): string {
  const cleaned = raw
    // Remove parenthetical or bracketed internal citation slugs like (art_abc#0, art_def#2)
    .replace(/\s*[([](?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+)(?:\s*,\s*(?:[a-z]+_[a-z0-9_-]+#\d+|doc-[a-z0-9_-]+#\d+))*[)\]]/gi, "")
    // Remove bare inline code backticks and markdown bold/italic markers
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || raw.trim();
}

function verdictVariant(
  verdict: ClaimVerdict,
): "success" | "warning" | "destructive" | "secondary" {
  if (verdict === "supported" || verdict === "calculated") return "success";
  if (verdict === "partial") return "warning";
  if (verdict === "unsupported") return "destructive";
  return "secondary";
}

function methodBadge(claim: VerifiedClaim): string | null {
  if (claim.verdict === "calculated" || claim.calculations.length > 0) return "Formula verified";
  if (claim.method === "rule" && claim.passes) return "Direct match";
  if (claim.method === "agent" && claim.passes) return "Verified against source";
  if (claim.verdict === "unchecked") return "Not machine-checked";
  return null;
}

function scoreLabel(passed: number, total: number): string {
  const flagged = total - passed;
  if (flagged <= 0) {
    return `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`;
  }
  return `${passed} of ${total} verified, ${flagged} need${flagged === 1 ? "s" : ""} a look`;
}

/** Smoothly scroll the clicked/stepped claim inside the chat answer into view. */
function scrollAnswerToClaim(messageId: string, claimN: number) {
  const article = document.getElementById(`msg-${messageId}`);
  const el = article?.querySelector<HTMLElement>(`[data-claim-n="${claimN}"]`);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
}

/** Highlight sentences in the answer that cite source number `n`. */
function highlightCitedInAnswer(messageId: string, n: number, on: boolean) {
  const article = document.getElementById(`msg-${messageId}`);
  article?.querySelectorAll(`[data-cite="${n}"]`).forEach((el) => {
    el.closest("li, p, td, h2, h3, h4")?.classList.toggle("is-cited", on);
  });
}

type ProofDrawerProps = {
  target: ProofTarget;
  onClose: () => void;
  onTabChange: (tab: ProofTab) => void;
  onSelectClaim: (n: number | null) => void;
  onSelectCitation: (citation: CitationTarget | null) => void;
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
  onOpenLineage?: (messageId: string) => void;
};

export function ProofDrawer({
  target,
  onClose,
  onTabChange,
  onSelectClaim,
  onSelectCitation,
  onOpenArtifact,
  onOpenLineage,
}: ProofDrawerProps) {
  const { spaceId, closed } = useSpace();
  const { message, tab, focusedClaim, citation, citations, outdatedFiles } = target;
  const contentText = String(message.body?.text ?? "");

  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    spaceId,
    message.message_id,
    contentText,
  );

  const [width, setWidth] = useState<number>(readProofWidth);
  const [resizing, setResizing] = useState(false);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [startingCheck, setStartingCheck] = useState(false);
  const [showVerified, setShowVerified] = useState(false);
  const [showUncited, setShowUncited] = useState(false);

  // Desk approval & bad citation report state
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveNote, setApproveNote] = useState("");
  const [approving, setApproving] = useState(false);
  const [approvalsExpanded, setApprovalsExpanded] = useState(false);
  const [reportingClaim, setReportingClaim] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const tabRefs = useRef<Record<ProofTab, HTMLButtonElement | null>>({
    proof: null,
    sources: null,
  });

  // Always hydrate full claims (with quotes, notes, calculations) when viewing the Proof tab.
  useEffect(() => {
    if (tab !== "proof" || !message.message_id) return;
    if (state?.claims !== undefined) return;
    if (state && state.status === "none") return;
    let alive = true;
    setLoadingClaims(true);
    void refreshFull()
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoadingClaims(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, message.message_id, state?.claims, state?.status, refreshFull]);

  // Reset per-message ephemeral forms when switching to a different message.
  useEffect(() => {
    setApproveOpen(false);
    setApproveNote("");
    setApprovalsExpanded(false);
    setReportingClaim(null);
    setReportReason("");
    setShowVerified(false);
    setShowUncited(Boolean(target.expandUncited));
  }, [message.message_id, target.expandUncited]);

  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(320, Math.min(620, Math.round(w)));
    setWidth(clamped);
    try {
      localStorage.setItem(PROOF_WIDTH_KEY, String(clamped));
    } catch {
      /* ignore */
    }
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    setResizing(true);
    const onMove = (ev: PointerEvent) => persistWidth(startW + (startX - ev.clientX));
    const onEnd = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const claims: VerifiedClaim[] = state?.claims ?? [];
  // Document order keeps stepping smooth top-to-bottom through the answer.
  const flaggedClaims = useMemo(
    () =>
      claims
        .filter((c) => !c.passes && !c.waiting)
        .sort((a, b) => a.start - b.start || a.n - b.n),
    [claims],
  );
  const passingClaims = useMemo(
    () =>
      claims
        .filter((c) => c.passes && !c.waiting)
        .sort((a, b) => a.start - b.start || a.n - b.n),
    [claims],
  );
  const waitingClaims = useMemo(
    () =>
      claims
        .filter((c) => c.waiting)
        .sort((a, b) => a.start - b.start || a.n - b.n),
    [claims],
  );

  // Determine which claim is currently spotlighted: explicit click > first flagged issue > first claim
  const activeClaim: VerifiedClaim | null = useMemo(() => {
    if (claims.length === 0) return null;
    if (focusedClaim != null) {
      const hit = claims.find((c) => c.n === focusedClaim);
      if (hit) return hit;
    }
    return flaggedClaims[0] ?? passingClaims[0] ?? claims[0] ?? null;
  }, [claims, focusedClaim, flaggedClaims, passingClaims]);

  const flaggedIdx = activeClaim
    ? flaggedClaims.findIndex((c) => c.n === activeClaim.n)
    : -1;

  const stepIssue = (delta: number) => {
    if (flaggedClaims.length === 0) return;
    const base = flaggedIdx >= 0 ? flaggedIdx : delta > 0 ? -1 : 0;
    const next = flaggedClaims[(base + delta + flaggedClaims.length) % flaggedClaims.length]!;
    onSelectClaim(next.n);
    scrollAnswerToClaim(message.message_id, next.n);
  };

  const selectClaim = (n: number) => {
    onSelectClaim(n);
    scrollAnswerToClaim(message.message_id, n);
  };

  const handleCheckNow = async () => {
    if (startingCheck) return;
    setStartingCheck(true);
    try {
      await startCheck();
    } catch (err) {
      toast.error((err as Error).message || "Could not start answer check");
    } finally {
      setStartingCheck(false);
    }
  };

  const handleDeskApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (approving || !state) return;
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
      !state ||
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
        approvals: (state.approvals ?? []).filter((a) => a.desk_approval_id !== deskApprovalId),
      });
      toast.success("Desk approval withdrawn");
    } catch (err) {
      toast.error((err as Error).message || "Could not withdraw desk approval");
    }
  };

  const handleReportSubmit = async (e: React.FormEvent, claim: VerifiedClaim) => {
    e.preventDefault();
    const cleanReason = reportReason.trim();
    if (!state || cleanReason.length < 3 || submittingReport) return;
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

  const citedGroups = citations?.cited ?? [];
  const otherGroups = citations?.others ?? [];
  const totalSourcesCount = citedGroups.length + otherGroups.length;

  const activeCitationTarget: CitationTarget | null = useMemo(() => {
    if (citation) return citation;
    const first = citedGroups[0] ?? otherGroups[0];
    if (!first) return null;
    return {
      source: first.items[0]!,
      allSources: first.items,
      label: first.label,
      artifactId: first.artifactId,
      messageId: message.message_id,
      taskId: message.task_id,
    };
  }, [citation, citedGroups, otherGroups, message.message_id, message.task_id]);

  const openGroup = (g: GroupedCitation) => {
    onSelectCitation({
      source: g.items[0]!,
      allSources: g.items,
      label: g.label,
      artifactId: g.artifactId,
      messageId: message.message_id,
      taskId: message.task_id,
    });
  };

  const isWorking = state?.status === "queued" || state?.status === "checking";
  const hasCheckedClaims = state?.status === "done" && state.total > 0;
  const allPassed = hasCheckedClaims && state.passed === state.total;
  const approvals = state?.approvals ?? [];
  const reports = state?.reports ?? [];
  const myApproval = approvals.find((a) => a.mine);
  const canSignOff = Boolean(state?.can_approve && !myApproval);
  const pendingCount = state?.pending ?? waitingClaims.length;

  const handleTabKeyDown = (e: React.KeyboardEvent, cur: ProofTab) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next: ProofTab =
      e.key === "Home" ? "proof" : e.key === "End" ? "sources" : cur === "proof" ? "sources" : "proof";
    onTabChange(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <aside
      className={cn(
        "aside is-sidecard proof-drawer mobile-open",
        resizing && "sidebar-resizing",
      )}
      data-testid="conclave-proof-drawer"
      style={{ "--aside-w": `${width}px`, width } as React.CSSProperties}
      aria-label="Answer proof and sources"
    >
      <div
        className="aside-resizer"
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="Resize proof panel"
        aria-valuemin={320}
        aria-valuemax={620}
        aria-valuenow={width}
        onPointerDown={startResize}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            persistWidth(width + 24);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            persistWidth(width - 24);
          }
        }}
      />

      <div className="aside-card-shell">
        {/* Clean compact header */}
        <div className="proof-head">
          <div className="proof-head-lead">
            <ShieldCheck
              size={15}
              className={cn(
                "shrink-0",
                allPassed
                  ? "text-emerald-500"
                  : flaggedClaims.length > 0
                    ? "text-amber-500"
                    : "text-muted-foreground",
              )}
            />
            <div className="proof-head-titles">
              <h2 className="proof-head-title">Proof &amp; Sources</h2>
              {hasCheckedClaims && (
                <span className="proof-head-sub">{scoreLabel(state.passed, state.total)}</span>
              )}
              {isWorking && (
                <span className="proof-head-sub">
                  {state.total > 0 && pendingCount > 0
                    ? `${state.passed} verified · checking ${pendingCount} more…`
                    : "Checking claims against sources…"}
                </span>
              )}
            </div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 shrink-0"
            aria-label="Close proof panel"
            onClick={onClose}
          >
            <X size={14} />
          </Button>
        </div>

        {/* Segmented tabs matching Option B sidecard */}
        <div className="aside-tabs" role="tablist" aria-label="Proof sections">
          <button
            ref={(el) => {
              tabRefs.current.proof = el;
            }}
            id="proof-tab-proof"
            type="button"
            role="tab"
            tabIndex={tab === "proof" ? 0 : -1}
            aria-selected={tab === "proof"}
            aria-controls="proof-panel-proof"
            className={cn("aside-tab", tab === "proof" && "is-on")}
            onKeyDown={(e) => handleTabKeyDown(e, "proof")}
            onClick={() => onTabChange("proof")}
          >
            {isWorking ? (
              <span className="dot running aside-tab-dot" aria-hidden="true" />
            ) : flaggedClaims.length > 0 ? (
              <span className="aside-tab-dot is-warn" aria-hidden="true" />
            ) : allPassed ? (
              <span className="dot done aside-tab-dot" aria-hidden="true" />
            ) : null}
            <span>Proof</span>
            {state && state.total > 0 && <span className="aside-tab-ct">· {state.total}</span>}
          </button>
          <button
            ref={(el) => {
              tabRefs.current.sources = el;
            }}
            id="proof-tab-sources"
            type="button"
            role="tab"
            tabIndex={tab === "sources" ? 0 : -1}
            aria-selected={tab === "sources"}
            aria-controls="proof-panel-sources"
            className={cn("aside-tab", tab === "sources" && "is-on")}
            onKeyDown={(e) => handleTabKeyDown(e, "sources")}
            onClick={() => onTabChange("sources")}
          >
            <span>Sources</span>
            {totalSourcesCount > 0 && <span className="aside-tab-ct">· {totalSourcesCount}</span>}
          </button>
        </div>

        {/* Hidden inactive panel so both aria-controls targets always exist */}
        <div
          id={tab === "proof" ? "proof-panel-sources" : "proof-panel-proof"}
          role="tabpanel"
          aria-labelledby={tab === "proof" ? "proof-tab-sources" : "proof-tab-proof"}
          hidden
        />

        {/* Scrollable panel body */}
        <div
          id={`proof-panel-${tab}`}
          className={cn("aside-scroll", tab === "proof" && "verif-panel proof-panel")}
          role="tabpanel"
          aria-labelledby={`proof-tab-${tab}`}
          tabIndex={0}
        >
          {tab === "proof" ? (
            <>
              {/* Version drift banner when newer room file versions exist */}
              {outdatedFiles && outdatedFiles.length > 0 && (
                <div className="proof-drift-banner" role="status">
                  <AlertTriangle size={13} className="shrink-0" style={{ marginTop: 2 }} />
                  <div className="proof-drift-body">
                    {outdatedFiles.map((drift) => (
                      <div key={drift.artifactId} className="proof-drift-row">
                        <span>
                          {drift.uploadedAfterAnswer
                            ? "Newer version uploaded since this answer: "
                            : "Newer version available: "}
                          <strong>
                            {drift.name} v{drift.latestVersion}
                          </strong>{" "}
                          (answer cited v{drift.citedVersion})
                        </span>
                        <button
                          type="button"
                          className="link-btn proof-drift-link"
                          onClick={() => onOpenArtifact(drift.latestArtifactId)}
                        >
                          Open v{drift.latestVersion} →
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Progressive checking status */}
              {isWorking && (
                <div className="proof-progress-card">
                  <div className="proof-progress-top">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 size={12} className="animate-spin text-blue-500" />
                      <strong>
                        {state.total > 0 && pendingCount > 0
                          ? `${state.passed} of ${state.total} verified · checking ${pendingCount} more…`
                          : "Checking figures and quotes against sources…"}
                      </strong>
                    </span>
                  </div>
                  {state.total > 0 && (
                    <div className="proof-progress-bar">
                      <div
                        className="proof-progress-fill"
                        style={{
                          width: `${Math.max(8, Math.round(((state.total - pendingCount) / state.total) * 100))}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Failed or stale banner */}
              {state?.status === "failed" && (
                <div className="proof-status-card is-err" role="status">
                  <div className="inline-flex items-center gap-1.5">
                    <AlertCircle size={13} />
                    <span>{state.error || "Couldn't finish checking"}</span>
                  </div>
                  {state.can_check && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={startingCheck}
                      onClick={() => void handleCheckNow()}
                    >
                      <RotateCcw size={11} />
                      Try again
                    </Button>
                  )}
                </div>
              )}

              {state?.status === "stale" && (
                <div className="proof-status-card is-warn" role="status">
                  <div className="inline-flex items-center gap-1.5">
                    <AlertTriangle size={13} />
                    <span>Answer changed since last check</span>
                  </div>
                  {state.can_check && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={startingCheck}
                      onClick={() => void handleCheckNow()}
                    >
                      <RotateCcw size={11} />
                      Check again
                    </Button>
                  )}
                </div>
              )}

              {/* Accurate empty / loading states */}
              {!state ? (
                <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Loader2 size={12} className="animate-spin" /> Loading verification…
                </div>
              ) : state.status === "none" ? (
                <div className="proof-empty-card">
                  <ShieldCheck size={18} className="text-muted-foreground" />
                  <strong>
                    {state.can_check
                      ? "Not verified yet"
                      : closed
                        ? "Archived room"
                        : "No check recorded"}
                  </strong>
                  <p className="lbl">
                    {state.can_check
                      ? "Check every figure, date, and quote in this answer against the exact passages and spreadsheets read for it."
                      : closed
                        ? "This room is archived, so new answer checks can't be run."
                        : "No verification record is available for this reply."}
                  </p>
                  {state.can_check && (
                    <Button
                      size="sm"
                      variant="accent"
                      disabled={startingCheck}
                      onClick={() => void handleCheckNow()}
                    >
                      <ShieldCheck size={13} />
                      {startingCheck ? "Starting check…" : "Verify this answer"}
                    </Button>
                  )}
                </div>
              ) : state.status === "done" && state.total === 0 ? (
                <div className="proof-empty-card">
                  <CheckCircle2 size={18} className="text-emerald-500" />
                  <strong>Checked — no checkable claims</strong>
                  <p className="lbl">
                    This reply didn&apos;t contain specific figures, dates, or quotes requiring source verification.
                  </p>
                </div>
              ) : null}

              {/* Loading claims spinner */}
              {loadingClaims && claims.length === 0 && (
                <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <Loader2 size={12} className="animate-spin" /> Loading claim proof…
                </div>
              )}

              {/* Exceptions-first Issue Stepper */}
              {flaggedClaims.length > 0 && (
                <div className="proof-stepper">
                  <span className="proof-stepper-lbl">
                    <AlertTriangle size={12} className="text-amber-500 shrink-0" />
                    <span>
                      {flaggedIdx >= 0
                        ? `Issue ${flaggedIdx + 1} of ${flaggedClaims.length}`
                        : `${flaggedClaims.length} need${flaggedClaims.length === 1 ? "s" : ""} a look`}
                    </span>
                  </span>
                  {flaggedClaims.length > 1 && (
                    <div className="proof-stepper-acts">
                      <button
                        type="button"
                        className="icon-tiny"
                        title="Previous issue"
                        aria-label="Previous issue"
                        onClick={() => stepIssue(-1)}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-tiny"
                        title="Next issue"
                        aria-label="Next issue"
                        onClick={() => stepIssue(1)}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Focused Claim Spotlight: Claimed vs. Source + Math Trail */}
              {activeClaim && (
                <div
                  className={cn(
                    "proof-spotlight verif-claim-row",
                    !activeClaim.passes &&
                      !activeClaim.waiting &&
                      (activeClaim.verdict === "unsupported"
                        ? "is-unsupported"
                        : activeClaim.verdict === "partial"
                          ? "is-flagged"
                          : "is-unchecked"),
                    activeClaim.passes && "is-verified",
                  )}
                  data-testid="conclave-proof-spotlight"
                >
                  <div className="proof-spot-head">
                    <div className="proof-spot-badges">
                      <Badge variant={activeClaim.waiting ? "outline" : verdictVariant(activeClaim.verdict)}>
                        {activeClaim.waiting ? "Checking…" : VERDICT_LABELS[activeClaim.verdict]}
                      </Badge>
                      {methodBadge(activeClaim) && (
                        <span className="proof-method-tag">{methodBadge(activeClaim)}</span>
                      )}
                    </div>
                    {!closed && !activeClaim.waiting && (
                      <button
                        type="button"
                        className="verif-quiet-btn"
                        title="Report bad citation"
                        onClick={() => {
                          setReportingClaim(reportingClaim === activeClaim.n ? null : activeClaim.n);
                          setReportReason("");
                        }}
                      >
                        <Flag size={11} />
                        Report
                      </button>
                    )}
                  </div>

                  {/* What the answer said */}
                  <div className="proof-block">
                    <div className="proof-block-lbl">
                      In this answer{activeClaim.context ? ` · ${activeClaim.context}` : ""}
                    </div>
                    <div className="proof-claim-quote">{cleanClaimText(activeClaim.text)}</div>
                  </div>

                  {/* Plain-English finding */}
                  {activeClaim.note && (
                    <div className="proof-finding">{activeClaim.note}</div>
                  )}

                  {/* Deterministic math trail */}
                  {activeClaim.calculations && activeClaim.calculations.length > 0 && (
                    <div className="proof-block">
                      <div className="proof-block-lbl inline-flex items-center gap-1">
                        <Calculator size={11} />
                        Math check
                      </div>
                      <div className="verif-calc-box">
                        {activeClaim.calculations.map((calc, idx) => (
                          <div key={idx} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <div className="verif-calc-expr">
                              {calc.expression}
                              {calc.result !== undefined ? ` = ${calc.result}` : ""}
                            </div>
                            <div className="verif-calc-inputs">
                              {calc.inputs.map((inp, iIdx) => (
                                <div key={iIdx} className="proof-calc-inp">
                                  <span>
                                    <span className="lbl">{inp.name}:</span>{" "}
                                    <strong>{inp.value}</strong>
                                  </span>
                                  {inp.evidence && (
                                    <EvidenceLink
                                      evidence={inp.evidence}
                                      context={{ spaceId, messageId: message.message_id }}
                                    />
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Verbatim source quotes + direct open link */}
                  {activeClaim.evidence && activeClaim.evidence.length > 0 ? (
                    <div className="proof-block">
                      <div className="proof-block-lbl">What the source says</div>
                      <div className="proof-ev-list">
                        {activeClaim.evidence.map((ev, idx) => (
                          <div key={`${ev.server}:${ev.object_ref}:${idx}`} className="proof-ev-card">
                            {ev.quote && (
                              <blockquote className="proof-ev-quote">“{ev.quote}”</blockquote>
                            )}
                            <div className="proof-ev-foot">
                              <EvidenceLink
                                evidence={ev}
                                context={{ spaceId, messageId: message.message_id }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : !activeClaim.waiting && activeClaim.calculations.length === 0 ? (
                    <div className="proof-no-source">
                      <HelpCircle size={12} className="shrink-0" />
                      <span>No matching source passage was found for this statement.</span>
                    </div>
                  ) : null}

                  {/* Existing bad-citation reports for this claim */}
                  {reports.some((r) => r.claim_n === activeClaim.n) && (
                    <div className="lbl" style={{ color: "var(--warn-ink)" }}>
                      {reports
                        .filter((r) => r.claim_n === activeClaim.n)
                        .map((r) => (
                          <div key={r.report_id}>
                            Reported by {r.reported_by_name}: “{r.reason}”
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Inline bad-citation report form */}
                  {reportingClaim === activeClaim.n && (
                    <form
                      className="verif-inline-form"
                      onSubmit={(e) => void handleReportSubmit(e, activeClaim)}
                    >
                      <input
                        className="verif-inline-input"
                        required
                        minLength={3}
                        maxLength={1000}
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Say what is wrong with this citation…"
                        aria-label={`Reason citation on claim ${activeClaim.n} is wrong`}
                      />
                      <div className="verif-inline-actions">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setReportingClaim(null)}
                        >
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
              )}

              {/* Exceptions-first compact claim list */}
              {flaggedClaims.length > 0 && (
                <section className="sidecard-sec" aria-label="Needs a look">
                  <div className="sidecard-head">
                    <span className="sidecard-title sidecard-title-warn">
                      Needs a look · {flaggedClaims.length}
                    </span>
                  </div>
                  <div className="sidecard-list">
                    {flaggedClaims.map((c) => {
                      const selected = activeClaim?.n === c.n;
                      return (
                        <button
                          key={c.n}
                          type="button"
                          className={cn(
                            "proof-claim-item verif-claim-row",
                            c.verdict === "unsupported"
                              ? "is-unsupported"
                              : c.verdict === "partial"
                                ? "is-flagged"
                                : "is-unchecked",
                            selected && "is-focused",
                          )}
                          onClick={() => selectClaim(c.n)}
                        >
                          <span className="proof-item-dot" />
                          <span className="proof-item-body">
                            <span className="proof-item-text">{cleanClaimText(c.text)}</span>
                            <span className="proof-item-meta">
                              {VERDICT_LABELS[c.verdict]}
                              {c.context ? ` · ${c.context}` : ""}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Claims currently being verified by the checker agent */}
              {waitingClaims.length > 0 && (
                <section className="sidecard-sec" aria-label="Still checking">
                  <div className="sidecard-head">
                    <span className="sidecard-title inline-flex items-center gap-1.5">
                      <Loader2 size={11} className="animate-spin text-blue-500" />
                      Still checking · {waitingClaims.length}
                    </span>
                  </div>
                  <div className="sidecard-list">
                    {waitingClaims.map((c) => {
                      const selected = activeClaim?.n === c.n;
                      return (
                        <button
                          key={c.n}
                          type="button"
                          className={cn("proof-claim-item verif-claim-row", selected && "is-focused")}
                          onClick={() => selectClaim(c.n)}
                        >
                          <span className="proof-item-dot" />
                          <span className="proof-item-body">
                            <span className="proof-item-text">{cleanClaimText(c.text)}</span>
                            <span className="proof-item-meta">Checking against sources…</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Passing claims: collapsed behind quiet toggle when flagged items exist; open cleanly when all pass */}
              {passingClaims.length > 0 && (
                <section className="sidecard-sec" aria-label="Verified claims">
                  <div className="sidecard-head">
                    {flaggedClaims.length > 0 ? (
                      <button
                        type="button"
                        className="proof-collapse-btn"
                        aria-expanded={showVerified}
                        onClick={() => setShowVerified((v) => !v)}
                      >
                        <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                        <span>Verified · {passingClaims.length}</span>
                        {showVerified ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                    ) : (
                      <span className="proof-collapse-static">
                        <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
                        <span>Verified · {passingClaims.length}</span>
                      </span>
                    )}
                    {state?.can_check && !isWorking && (
                      <button
                        type="button"
                        className="verif-quiet-btn"
                        disabled={startingCheck}
                        onClick={() => void handleCheckNow()}
                      >
                        <RotateCcw size={11} />
                        Re-check
                      </button>
                    )}
                  </div>
                  {(flaggedClaims.length === 0 || showVerified) && (
                    <div className="sidecard-list">
                      {passingClaims.map((c) => {
                        const selected = activeClaim?.n === c.n;
                        return (
                          <button
                            key={c.n}
                            type="button"
                            className={cn(
                              "proof-claim-item verif-claim-row is-pass",
                              selected && "is-focused",
                            )}
                            onClick={() => selectClaim(c.n)}
                          >
                            <span className="proof-item-dot is-ok" />
                            <span className="proof-item-body">
                              <span className="proof-item-text">{cleanClaimText(c.text)}</span>
                              <span className="proof-item-meta">
                                {c.verdict === "calculated" || c.calculations.length > 0
                                  ? "Calculated"
                                  : "Direct match"}
                                {c.context ? ` · ${c.context}` : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Footer metadata / re-check if only flagged claims existed */}
              {state?.finished_at && passingClaims.length === 0 && (
                <div className="proof-meta-row">
                  <span className="lbl">Checked {dateTime(state.finished_at)}</span>
                  {state.can_check && (
                    <button
                      type="button"
                      className="verif-quiet-btn"
                      disabled={startingCheck}
                      onClick={() => void handleCheckNow()}
                    >
                      <RotateCcw size={11} />
                      Re-check
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Sources tab: compact clickable source selector + embedded passage viewer */
            <div className="proof-sources-tab">
              {totalSourcesCount > 0 ? (
                <>
                  {citedGroups.length > 0 && (
                    <div className="proof-src-picker" aria-label="Cited sources">
                      {citedGroups.map((g, i) => {
                        const isSelected =
                          activeCitationTarget?.source.object_ref === g.items[0]?.object_ref ||
                          (activeCitationTarget?.allSources &&
                            activeCitationTarget.allSources.some((s) => s.object_ref === g.items[0]?.object_ref));
                        return (
                          <button
                            key={g.key}
                            type="button"
                            className={cn("proof-src-pill", isSelected && "is-on")}
                            onMouseEnter={() => highlightCitedInAnswer(message.message_id, i + 1, true)}
                            onMouseLeave={() => highlightCitedInAnswer(message.message_id, i + 1, false)}
                            onClick={() => openGroup(g)}
                          >
                            <span className="proof-src-num">{i + 1}</span>
                            <span className="truncate">{g.label}</span>
                            {g.items.length > 1 && <span className="lbl shrink-0">{g.badge}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {otherGroups.length > 0 && (
                    <div className="proof-uncited-wrap">
                      {citedGroups.length > 0 ? (
                        <button
                          type="button"
                          className="proof-collapse-btn"
                          aria-expanded={showUncited}
                          onClick={() => setShowUncited((o) => !o)}
                        >
                          <BookOpen size={12} className="shrink-0 opacity-70" />
                          <span>{otherGroups.length} more read, not cited</span>
                          {showUncited ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>
                      ) : (
                        <span className="proof-collapse-static">
                          <BookOpen size={12} className="shrink-0 opacity-70" />
                          <span>Read for this answer ({otherGroups.length})</span>
                        </span>
                      )}
                      {(showUncited || citedGroups.length === 0) && (
                        <div className="proof-src-picker" style={{ marginTop: 6 }}>
                          {otherGroups.map((g) => {
                            const isSelected =
                              activeCitationTarget?.source.object_ref === g.items[0]?.object_ref ||
                              Boolean(
                                activeCitationTarget?.allSources?.some(
                                  (s) => s.object_ref === g.items[0]?.object_ref,
                                ),
                              );
                            return (
                              <button
                                key={g.key}
                                type="button"
                                className={cn("proof-src-pill is-other", isSelected && "is-on")}
                                onClick={() => openGroup(g)}
                              >
                                <FileText size={11} className="shrink-0 opacity-70" />
                                <span className="truncate">{g.label}</span>
                                {g.items.length > 1 && <span className="lbl shrink-0">{g.badge}</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {activeCitationTarget && (
                    <CitationDrawer
                      embedded
                      target={activeCitationTarget}
                      onClose={onClose}
                      onOpenArtifact={onOpenArtifact}
                      onOpenLineage={onOpenLineage}
                    />
                  )}
                </>
              ) : (
                <div className="proof-empty-card">
                  <BookOpen size={18} className="text-muted-foreground" />
                  <strong>No sources read for this answer</strong>
                  <p className="lbl">
                    This reply did not read any room files, warehouse rows, or documents. Verify figures independently.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom-docked Desk Sign-Off strip */}
        {(approvals.length > 0 || canSignOff) && (
          <div className="aside-foot">
            {approvalsExpanded && approvals.length > 0 && (
              <div className="verif-inline-form" style={{ marginBottom: 8 }}>
                {approvals.map((a) => (
                  <div
                    key={a.desk_approval_id}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 8,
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

            {approveOpen && canSignOff && (
              <form
                className="verif-inline-form"
                style={{ marginBottom: 8 }}
                onSubmit={(e) => void handleDeskApprove(e)}
              >
                <label className="lbl" htmlFor={`proof-desk-note-${message.message_id}`}>
                  Desk approval note (optional)
                </label>
                <input
                  id={`proof-desk-note-${message.message_id}`}
                  className="verif-inline-input"
                  value={approveNote}
                  maxLength={500}
                  onChange={(e) => setApproveNote(e.target.value)}
                  placeholder="e.g. Checked covenant math against Q4 filing…"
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

            <div className="proof-signoff-foot">
              {approvals.length > 0 ? (
                <button
                  type="button"
                  className="verif-signoff-pill"
                  aria-expanded={approvalsExpanded}
                  onClick={() => setApprovalsExpanded((o) => !o)}
                >
                  <Stamp size={11} />
                  <span>
                    Desk-approved by {approvals[0]!.approved_by_name}
                    {approvals.length > 1 ? ` +${approvals.length - 1}` : ""}
                  </span>
                </button>
              ) : (
                <span className="lbl">Human sign-off</span>
              )}
              {canSignOff && !approveOpen && (
                <Button size="sm" variant="outline" onClick={() => setApproveOpen(true)}>
                  <Stamp size={12} />
                  Desk-approve
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
