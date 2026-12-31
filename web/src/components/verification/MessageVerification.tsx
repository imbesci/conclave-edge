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
import {
  type JSX,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { MatrixLoader, ShimmerText } from "@/components/affectui/thinking-state";
import type { Message } from "@/lib/api";
import { useAnswerChecks, useFeature } from "@/lib/feature-flags";
import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import {
  type AnswerVerification,
  type CitationReport,
  type DeskApproval,
  useAnswerVerification,
  VERDICT_LABELS,
  type VerifiedClaim,
} from "@/lib/verification";
import { InMenu, MenuItem } from "../ui/Menu";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import { useMessageVerificationScope, type ScopeValue } from "./ClaimHighlightContext";
import { type ProofInspectorApi, useProofInspector } from "./ProofContext";
import {
  ClaimCalculations,
  ClaimReportsList,
  DeskApprovalsList,
  DeskApproveForm,
  DeskSignoffPill,
  ReportCitationForm,
  scoreLabel,
  useVerificationActions,
  VERIF_TRIGGER_BASE,
  verdictVariant,
} from "./verification-shared";
import "./verification.css";

const TRIGGER_OK =
  "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))] bg-[color-mix(in_srgb,var(--ok-bg)_75%,transparent)] text-[var(--ok-ink)]";
const TRIGGER_WARN = "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]";
const TRIGGER_ERR = "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]";
const TRIGGER_SUBTLE =
  "border-transparent bg-[color-mix(in_srgb,var(--surface-subtle)_70%,transparent)] text-[var(--muted-text)]";
const TRIGGER_ACTIVE =
  "border-[var(--brand-accent)] shadow-[0_0_0_2px_color-mix(in_srgb,var(--brand-accent)_28%,transparent)]";

type UseInspectorToggleOptions = {
  message: Message;
  scope: ScopeValue | null;
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  setLoadingClaims: Dispatch<SetStateAction<boolean>>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
};

function useInspectorToggle({
  message,
  scope,
  inspector,
  state,
  refreshFull,
  panelOpen,
  setPanelOpen,
  setLoadingClaims,
  hasCheckedClaims,
  isWorking,
  isFailed,
}: UseInspectorToggleOptions) {
  const openInspectorOrToggle = async (focusClaimN: number | null = null) => {
    if (inspector) {
      if (inspector.activeProof?.message.message_id === message.message_id && focusClaimN === null) {
        inspector.closeProof();
        return;
      }
      inspector.openProof({
        message,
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
  return openInspectorOrToggle;
}

type ClaimRowProps = {
  message: Message;
  spaceId: string;
  closed: boolean | undefined;
  focusedClaim: number | null;
  actions: ReturnType<typeof useVerificationActions>;
  claimRefs: RefObject<Record<number, HTMLDivElement | null>>;
  reports: CitationReport[];
  c: VerifiedClaim;
  allowReport: boolean;
};

function ClaimRow({
  message,
  spaceId,
  closed,
  focusedClaim,
  actions,
  claimRefs,
  reports,
  c,
  allowReport,
}: ClaimRowProps) {
  return (
    <div
      ref={(el) => {
        claimRefs.current[c.n] = el;
      }}
      className={cn(
        "flex flex-col gap-[5px] rounded-lg border px-2.5 py-2",
        c.passes
          ? "border-[var(--line)] bg-[var(--bg)]"
          : c.verdict === "unsupported"
            ? "border-[var(--alert-line)] bg-[var(--alert-bg)]"
            : c.verdict === "partial"
              ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
              : "border-[var(--line)] bg-[var(--bg)]",
        focusedClaim === c.n && "shadow-[0_0_0_2px_var(--brand-accent)]",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={c.passes ? "success" : verdictVariant(c.verdict)}>
            {VERDICT_LABELS[c.verdict]}
          </Badge>
          {c.context && <span className="text-[11px] font-medium text-[var(--muted-text)]">{c.context}</span>}
        </div>
        {allowReport && !closed && (
          <button
            type="button"
            className="verif-quiet-btn"
            onClick={() => {
              actions.setReportingClaim(actions.reportingClaim === c.n ? null : c.n);
              actions.setReportReason("");
            }}
          >
            <Flag size={11} />
            Report
          </button>
        )}
      </div>
      <div className="text-[12.5px] leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">{c.text}</div>
      {c.note && <div className="text-[12px] leading-[1.45] text-[var(--soft)]">{c.note}</div>}
      {c.passes && (
        <ClaimCalculations calculations={c.calculations} spaceId={spaceId} messageId={message.message_id} />
      )}
      {c.evidence && c.evidence.length > 0 && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {c.evidence.map((ev, idx) => (
            <EvidenceLink
              key={`${ev.server}:${ev.object_ref}:${idx}`}
              evidence={ev}
              context={{ spaceId, messageId: message.message_id }}
            />
          ))}
        </div>
      )}
      {allowReport && <ClaimReportsList reports={reports} claimN={c.n} />}
      {allowReport && actions.reportingClaim === c.n && (
        <ReportCitationForm
          claimN={c.n}
          reason={actions.reportReason}
          submitting={actions.submittingReport}
          onReasonChange={actions.setReportReason}
          onCancel={() => actions.setReportingClaim(null)}
          onSubmit={(e) => void actions.handleReportSubmit(e, c)}
        />
      )}
    </div>
  );
}

type VerifiedSummaryButtonProps = {
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
};

function VerifiedSummaryButton({
  inspector,
  state,
  panelOpen,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
}: VerifiedSummaryButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        VERIF_TRIGGER_BASE,
        allPassed ? TRIGGER_OK : TRIGGER_WARN,
        inspectorOpenForThis && TRIGGER_ACTIVE,
      )}
      aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
      onClick={() => void openInspectorOrToggle()}
    >
      {allPassed ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
      <span>{scoreLabel(state.passed, state.total)}</span>
      {!inspector && (panelOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
    </button>
  );
}

type UncheckedNoticeProps = {
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
  isFailed: boolean;
};

function UncheckedNotice({ state, actions, isFailed }: UncheckedNoticeProps) {
  return (
    <>
      <span className={cn(VERIF_TRIGGER_BASE, isFailed ? TRIGGER_ERR : TRIGGER_WARN)} role="status">
        {isFailed ? <AlertCircle size={12} /> : <AlertTriangle size={12} />}
        <span>
          {isFailed ? state.error || "Couldn't finish checking" : "Answer changed since last check"}
        </span>
      </span>
      {state.can_check && (
        <button
          type="button"
          className="verif-quiet-btn"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <RotateCcw size={11} />
          {actions.startingCheck ? "Starting…" : isFailed ? "Try again" : "Check again"}
        </button>
      )}
    </>
  );
}

type CheckAnswerButtonProps = { actions: ReturnType<typeof useVerificationActions>; hasSources: boolean };

function CheckAnswerButton({ actions, hasSources }: CheckAnswerButtonProps) {
  return (
    <>
      <button
        type="button"
        className={cn(VERIF_TRIGGER_BASE, TRIGGER_SUBTLE)}
        disabled={actions.startingCheck}
        title={
          hasSources
            ? "Check figures, dates, and quotes against cited sources"
            : "No sources were read — verify figures independently or run a check"
        }
        onClick={() => void actions.handleCheckNow()}
      >
        <ShieldCheck size={12} />
        <span>{actions.startingCheck ? "Verifying…" : hasSources ? "Verify" : "No sources · Verify"}</span>
      </button>
      <InMenu>
        <MenuItem
          icon={<ShieldCheck size={14} />}
          title="Check every figure against its source"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          {actions.startingCheck ? "Starting…" : "Check this answer"}
        </MenuItem>
      </InMenu>
    </>
  );
}

type VerificationPanelProps = {
  state: AnswerVerification;
  setPanelOpen: (open: boolean) => void;
  actions: ReturnType<typeof useVerificationActions>;
  claims: VerifiedClaim[];
  flaggedInline: VerifiedClaim[];
  passingInline: VerifiedClaim[];
  loadingClaims: boolean;
  showInlineVerified: boolean;
  setShowInlineVerified: Dispatch<SetStateAction<boolean>>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  renderInlineClaim: (c: VerifiedClaim, allowReport: boolean) => JSX.Element;
};

function VerificationPanel({
  state,
  setPanelOpen,
  actions,
  claims,
  flaggedInline,
  passingInline,
  loadingClaims,
  showInlineVerified,
  setShowInlineVerified,
  hasCheckedClaims,
  isWorking,
  renderInlineClaim,
}: VerificationPanelProps) {
  return (
    <div
      className="verif-panel flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 py-2.5"
      role="region"
      aria-label="Claim verification details"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-[12.5px]">
            {hasCheckedClaims
              ? scoreLabel(state.passed, state.total)
              : isWorking
                ? "Checking claims…"
                : "Verification details"}
          </strong>
          {state.finished_at && <span className="lbl">Checked {dateTime(state.finished_at)}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {state.can_check && (
            <Button
              size="sm"
              variant="ghost"
              disabled={actions.startingCheck}
              onClick={() => void actions.handleCheckNow()}
            >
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
        <div className="lbl flex items-center gap-1.5">
          <MatrixLoader size={12} active /> <ShimmerText active>Loading claims…</ShimmerText>
        </div>
      )}

      {flaggedInline.length > 0 && (
        <div className="flex flex-col gap-2">{flaggedInline.map((c) => renderInlineClaim(c, true))}</div>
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
            <div className="flex flex-col gap-2">{passingInline.map((c) => renderInlineClaim(c, false))}</div>
          )}
        </>
      )}
    </div>
  );
}

type VerificationSummaryRowProps = {
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  actions: ReturnType<typeof useVerificationActions>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
  isStale: boolean;
  canManualCheck: boolean;
  approvals: DeskApproval[];
  reports: CitationReport[];
  canSignOff: boolean;
  nothingToCheck: boolean;
  hasSources: boolean;
  pendingCount: number;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
};

function VerificationSummaryRow({
  inspector,
  state,
  panelOpen,
  actions,
  hasCheckedClaims,
  isWorking,
  isFailed,
  isStale,
  canManualCheck,
  approvals,
  reports,
  canSignOff,
  nothingToCheck,
  hasSources,
  pendingCount,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
}: VerificationSummaryRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-[var(--muted-text)]">
      {hasCheckedClaims && (
        <VerifiedSummaryButton
          inspector={inspector}
          state={state}
          panelOpen={panelOpen}
          openInspectorOrToggle={openInspectorOrToggle}
          allPassed={allPassed}
          inspectorOpenForThis={inspectorOpenForThis}
        />
      )}

      {nothingToCheck && (
        <span className="lbl" role="status">
          No verifiable figures in this answer.
        </span>
      )}

      {isWorking && (
        <button
          type="button"
          className={cn(VERIF_TRIGGER_BASE, inspectorOpenForThis && TRIGGER_ACTIVE)}
          aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
          onClick={() => void openInspectorOrToggle()}
        >
          <MatrixLoader size={12} active />
          <ShimmerText active>
            {state.total > 0 && pendingCount > 0
              ? `${state.passed} verified · checking ${pendingCount} more…`
              : "Checking claims against sources…"}
          </ShimmerText>
        </button>
      )}

      {(isFailed || isStale) && <UncheckedNotice state={state} actions={actions} isFailed={isFailed} />}

      {canManualCheck && <CheckAnswerButton actions={actions} hasSources={hasSources} />}

      {approvals.length > 0 && (
        <DeskSignoffPill
          approvals={approvals}
          expanded={inspector ? inspectorOpenForThis : actions.approvalsExpanded}
          onClick={() => {
            if (inspector) void openInspectorOrToggle();
            else actions.setApprovalsExpanded((o) => !o);
          }}
        />
      )}

      {canSignOff && (
        <InMenu>
          <MenuItem
            icon={<Stamp size={14} />}
            onClick={() => {
              if (inspector) void openInspectorOrToggle();
              else actions.setApproveOpen((o) => !o);
            }}
          >
            Desk-approve
          </MenuItem>
        </InMenu>
      )}

      {reports.length > 0 && (
        <button
          type="button"
          className="verif-quiet-btn text-[var(--warn-ink)]"
          onClick={() => void openInspectorOrToggle()}
        >
          <Flag size={11} />
          {reports.length} citation{reports.length === 1 ? "" : "s"} reported
        </button>
      )}
    </div>
  );
}

type VerificationFooterProps = {
  message: Message;
  closed: boolean | undefined;
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  actions: ReturnType<typeof useVerificationActions>;
  claims: VerifiedClaim[];
  flaggedInline: VerifiedClaim[];
  passingInline: VerifiedClaim[];
  showInlineVerified: boolean;
  setShowInlineVerified: Dispatch<SetStateAction<boolean>>;
  loadingClaims: boolean;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
  isStale: boolean;
  canManualCheck: boolean;
  approvals: DeskApproval[];
  reports: CitationReport[];
  canSignOff: boolean;
  nothingToCheck: boolean;
  hasSources: boolean;
  pendingCount: number;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
  renderInlineClaim: (c: VerifiedClaim, allowReport: boolean) => JSX.Element;
};

function VerificationFooter({
  message,
  closed,
  inspector,
  state,
  panelOpen,
  setPanelOpen,
  actions,
  claims,
  flaggedInline,
  passingInline,
  showInlineVerified,
  setShowInlineVerified,
  loadingClaims,
  hasCheckedClaims,
  isWorking,
  isFailed,
  isStale,
  canManualCheck,
  approvals,
  reports,
  canSignOff,
  nothingToCheck,
  hasSources,
  pendingCount,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
  renderInlineClaim,
}: VerificationFooterProps) {
  return (
    <div
      className="flex flex-col gap-2 has-[>:only-child:empty]:hidden"
      data-testid="conclave-message-verification"
    >
      <VerificationSummaryRow
        inspector={inspector}
        state={state}
        panelOpen={panelOpen}
        actions={actions}
        hasCheckedClaims={hasCheckedClaims}
        isWorking={isWorking}
        isFailed={isFailed}
        isStale={isStale}
        canManualCheck={canManualCheck}
        approvals={approvals}
        reports={reports}
        canSignOff={canSignOff}
        nothingToCheck={nothingToCheck}
        hasSources={hasSources}
        pendingCount={pendingCount}
        openInspectorOrToggle={openInspectorOrToggle}
        allPassed={allPassed}
        inspectorOpenForThis={inspectorOpenForThis}
      />

      {!inspector && actions.approvalsExpanded && approvals.length > 0 && (
        <DeskApprovalsList
          approvals={approvals}
          closed={closed}
          onWithdraw={(id) => void actions.handleWithdraw(id)}
        />
      )}

      {!inspector && actions.approveOpen && canSignOff && (
        <DeskApproveForm
          inputId={`desk-note-${message.message_id}`}
          label="Mark this answer as desk-approved (optional note)"
          placeholder="e.g. Checked figures against Q4 filing…"
          note={actions.approveNote}
          approving={actions.approving}
          onNoteChange={actions.setApproveNote}
          onCancel={() => actions.setApproveOpen(false)}
          onSubmit={(e) => void actions.handleDeskApprove(e)}
        />
      )}

      {!inspector && panelOpen && (
        <VerificationPanel
          state={state}
          setPanelOpen={setPanelOpen}
          actions={actions}
          claims={claims}
          flaggedInline={flaggedInline}
          passingInline={passingInline}
          loadingClaims={loadingClaims}
          showInlineVerified={showInlineVerified}
          setShowInlineVerified={setShowInlineVerified}
          hasCheckedClaims={hasCheckedClaims}
          isWorking={isWorking}
          renderInlineClaim={renderInlineClaim}
        />
      )}
    </div>
  );
}

export function MessageVerification({ message }: { message: Message }) {
  const { spaceId, closed } = useSpace();
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  const scope = useMessageVerificationScope();
  const checks = useAnswerChecks();
  const proof = useProofInspector();
  const inspector = checks ? proof : null;
  const fallback = useAnswerVerification(
    scope || (!canVerification && !canDeskSignoff) ? "" : spaceId,
    scope || (!canVerification && !canDeskSignoff) ? "" : message.message_id,
    scope || (!canVerification && !canDeskSignoff) ? "" : String(message.body?.text ?? ""),
  );
  const state = scope ? scope.state : fallback.state;
  const refreshFull = scope ? scope.refreshFull : fallback.refreshFull;
  const startCheck = scope ? scope.startCheck : fallback.startCheck;
  const updateLocal = scope ? scope.updateLocal : fallback.updateLocal;
  const [localOpen, setLocalOpen] = useState(false);
  const panelOpen = scope ? scope.panelOpen : localOpen;
  const setPanelOpen = scope ? scope.setPanelOpen : setLocalOpen;
  const focusedClaim = scope ? scope.focusedClaim : null;
  const [askedToCheck, setAskedToCheck] = useState(false);
  const actions = useVerificationActions({
    messageId: message.message_id,
    state,
    startCheck,
    updateLocal,
    onCheckStarted: () => setAskedToCheck(true),
  });
  const claimRefs = useRef<Record<number, HTMLDivElement | null>>({});
  useEffect(() => {
    if (!inspector && panelOpen && focusedClaim != null) {
      claimRefs.current[focusedClaim]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [inspector, panelOpen, focusedClaim, state?.claims]);
  const claims: VerifiedClaim[] = state?.claims ?? [];
  const flaggedInline = useMemo(() => claims.filter((c) => !c.passes && !c.waiting), [claims]);
  const passingInline = useMemo(() => claims.filter((c) => c.passes && !c.waiting), [claims]);
  const [showInlineVerified, setShowInlineVerified] = useState(false);
  const [loadingClaims, setLoadingClaims] = useState(false);
  if (!state) return null;
  const hasCheckedClaims = canVerification && state.status === "done" && state.total > 0;
  const isWorking = canVerification && (state.status === "queued" || state.status === "checking");
  const isFailed = canVerification && state.status === "failed";
  const isStale = canVerification && state.status === "stale";
  const canManualCheck = canVerification && state.status === "none" && state.can_check;
  const approvals = canDeskSignoff ? (state.approvals ?? []) : [];
  const reports = canVerification ? (state.reports ?? []) : [];
  const myApproval = approvals.find((a) => a.mine);
  const canSignOff = canDeskSignoff && state.can_approve && !myApproval;
  const nothingToCheck = canVerification && askedToCheck && state.status === "done" && state.total === 0;
  const hasSources = Boolean(
    scope?.citations && (scope.citations.cited.length > 0 || scope.citations.others.length > 0),
  );
  const pendingCount = state.pending ?? 0;
  if (!(
    hasCheckedClaims ||
    isWorking ||
    isFailed ||
    isStale ||
    canManualCheck ||
    nothingToCheck ||
    approvals.length > 0 ||
    reports.length > 0 ||
    canSignOff
  )) {
    return null;
  }
  const openInspectorOrToggle = useInspectorToggle({
    message,
    scope,
    inspector,
    state,
    refreshFull,
    panelOpen,
    setPanelOpen,
    setLoadingClaims,
    hasCheckedClaims,
    isWorking,
    isFailed,
  });
  const allPassed = hasCheckedClaims && state.passed === state.total;
  const inspectorOpenForThis = Boolean(inspector?.activeProof?.message.message_id === message.message_id);
  const renderInlineClaim = (c: VerifiedClaim, allowReport: boolean) => (
    <ClaimRow
      key={c.n}
      message={message}
      spaceId={spaceId}
      closed={closed}
      focusedClaim={focusedClaim}
      actions={actions}
      claimRefs={claimRefs}
      reports={reports}
      c={c}
      allowReport={allowReport}
    />
  );
  return (
    <VerificationFooter
      message={message}
      closed={closed}
      inspector={inspector}
      state={state}
      panelOpen={panelOpen}
      setPanelOpen={setPanelOpen}
      actions={actions}
      claims={claims}
      flaggedInline={flaggedInline}
      passingInline={passingInline}
      showInlineVerified={showInlineVerified}
      setShowInlineVerified={setShowInlineVerified}
      loadingClaims={loadingClaims}
      hasCheckedClaims={hasCheckedClaims}
      isWorking={isWorking}
      isFailed={isFailed}
      isStale={isStale}
      canManualCheck={canManualCheck}
      approvals={approvals}
      reports={reports}
      canSignOff={canSignOff}
      nothingToCheck={nothingToCheck}
      hasSources={hasSources}
      pendingCount={pendingCount}
      openInspectorOrToggle={openInspectorOrToggle}
      allPassed={allPassed}
      inspectorOpenForThis={inspectorOpenForThis}
      renderInlineClaim={renderInlineClaim}
    />
  );
}
