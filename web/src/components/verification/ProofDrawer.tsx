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
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MatrixLoader, ShimmerText, ThinkingState } from "@/components/affectui/thinking-state";
import { useFeature } from "@/lib/feature-flags";
import { useSpace } from "@/lib/space-context";
import { groupedCitationToSource } from "@/lib/thinking-adapter";
import { cn, dateTime, type GroupedCitation } from "@/lib/utils";
import {
  type AnswerVerification,
  type CitationReport,
  type DeskApproval,
  useAnswerVerification,
  VERDICT_LABELS,
  type VerifiedClaim,
} from "@/lib/verification";
import { Badge, Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";
import type { OutdatedSourceNotice, ProofTarget } from "./ProofContext";
import {
  ClaimCalculations,
  ClaimReportsList,
  cleanClaimText,
  DeskApprovalsList,
  DeskApproveForm,
  DeskSignoffPill,
  methodBadge,
  ReportCitationForm,
  scoreLabel,
  useVerificationActions,
  verdictVariant,
} from "./verification-shared";
import "./verification.css";
import type { Message } from "@/lib/api";

const PROOF_WIDTH_KEY = "conclave.proofWidth";
const EMPTY_CARD_CLS =
  "flex flex-col items-start gap-2 rounded-xl border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)] px-3.5 py-4 text-[13px] [&_p]:m-0 [&_p]:leading-[1.5]";
const BLOCK_LBL_CLS = "text-[10.5px] font-[620] uppercase tracking-[0.03em] text-[var(--muted-text)]";
const COLLAPSE_LBL_CLS =
  "inline-flex min-h-6 items-center gap-[5px] border-0 bg-transparent py-0.5 font-[inherit] text-[11.5px] font-semibold text-[var(--muted-text)]";

function readProofWidth(): number {
  try {
    const raw = Number(localStorage.getItem(PROOF_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 320 && raw <= 620) return raw;
  } catch {}
  return 396;
}

function scrollAnswerToClaim(messageId: string, claimN: number) {
  document
    .getElementById(`msg-${messageId}`)
    ?.querySelector<HTMLElement>(`[data-claim-n="${claimN}"]`)
    ?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function ClaimListRow({
  claim,
  selected,
  meta,
  tone,
  onSelect,
}: {
  claim: VerifiedClaim;
  selected: boolean;
  meta: string;
  tone: "unsupported" | "flagged" | "unchecked" | "waiting" | "pass";
  onSelect: () => void;
}) {
  const rowTone =
    tone === "unsupported"
      ? "border-[color-mix(in_srgb,var(--alert-line)_75%,var(--line))] bg-[color-mix(in_srgb,var(--alert-bg)_42%,var(--card))]"
      : tone === "flagged"
        ? "border-[color-mix(in_srgb,var(--warn-line)_75%,var(--line))] bg-[color-mix(in_srgb,var(--warn-bg)_42%,var(--card))]"
        : tone === "unchecked"
          ? "border-dashed border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
          : "border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_45%,transparent)]";
  const dotTone =
    tone === "unsupported"
      ? "bg-[var(--destructive)]"
      : tone === "flagged"
        ? "bg-[var(--warn-line)]"
        : tone === "pass"
          ? "bg-[var(--ok)]"
          : "bg-[var(--muted-text)]";
  return (
    <button
      type="button"
      className={cn(
        "proof-claim-item verif-claim-row flex w-full cursor-pointer items-start gap-2 rounded-[10px] border px-2.5 py-2 text-left font-[inherit] text-[var(--text)] transition-colors duration-150 hover:border-[var(--line-strong)] hover:bg-[var(--surface-subtle)]",
        tone === "pass" && "is-pass",
        rowTone,
        selected && "is-focused !border-[var(--brand-accent)] shadow-[0_0_0_1px_var(--brand-accent)]",
      )}
      onClick={onSelect}
    >
      <span className={cn("mt-[5px] size-[7px] flex-none rounded-full", dotTone)} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-[12.5px] leading-[1.4] text-[var(--text)]">
          {cleanClaimText(claim.text)}
        </span>
        <span className="text-[11px] text-[var(--muted-text)]">{meta}</span>
      </span>
    </button>
  );
}

type ProofDrawerProps = {
  target: ProofTarget;
  onClose: () => void;
  onSelectClaim: (n: number | null) => void;
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
};

function useProofState(spaceId: string, canVerification: boolean, canDeskSignoff: boolean, message: Message) {
  const contentText = String(message.body?.text ?? "");
  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    canVerification || canDeskSignoff ? spaceId : "",
    canVerification || canDeskSignoff ? message.message_id : "",
    canVerification || canDeskSignoff ? contentText : "",
  );
  const actions = useVerificationActions({
    messageId: message.message_id,
    state,
    startCheck,
    updateLocal,
  });
  const [loadingClaims, setLoadingClaims] = useState(false);
  useEffect(() => {
    if (!message.message_id || state?.claims !== undefined || state?.status === "none") return;
    let alive = true;
    setLoadingClaims(true);
    void refreshFull()
      .catch(() => undefined)
      .finally(() => alive && setLoadingClaims(false));
    return () => {
      alive = false;
    };
  }, [message.message_id, state?.claims, state?.status, refreshFull]);
  const [showVerified, setShowVerified] = useState(false);
  useEffect(() => {
    setShowVerified(false);
  }, [message.message_id]);
  const [width, setWidth] = useState<number>(readProofWidth);
  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(320, Math.min(620, Math.round(w)));
    setWidth(clamped);
    try {
      localStorage.setItem(PROOF_WIDTH_KEY, String(clamped));
    } catch {}
  }, []);
  const [resizing, setResizing] = useState(false);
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
  return {
    state,
    actions,
    loadingClaims,
    showVerified,
    setShowVerified,
    width,
    persistWidth,
    resizing,
    startResize,
  };
}

type ProofDrawerResizerProps = {
  width: number;
  persistWidth: (w: number) => void;
  startResize: (e: React.PointerEvent) => void;
};

function ProofDrawerResizer({ width, persistWidth, startResize }: ProofDrawerResizerProps) {
  return (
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
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          persistWidth(width + (e.key === "ArrowLeft" ? 24 : -24));
        }
      }}
    />
  );
}

type ProofDrawerHeaderProps = {
  onClose: () => void;
  state: AnswerVerification | undefined;
  flaggedClaims: VerifiedClaim[];
  isWorking: boolean;
  hasCheckedClaims: boolean;
  allPassed: boolean;
  pendingCount: number;
};

function ProofDrawerHeader({
  onClose,
  state,
  flaggedClaims,
  isWorking,
  hasCheckedClaims,
  allPassed,
  pendingCount,
}: ProofDrawerHeaderProps) {
  return (
    <div className="flex flex-none items-center justify-between gap-2 px-3.5 pt-[13px] pb-1">
      <div className="flex min-w-0 items-center gap-2">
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
        <div className="flex min-w-0 flex-col gap-px">
          <h2 className="m-0 text-[13.5px] font-[620] tracking-[-0.01em] text-[var(--text)]">Answer check</h2>
          {hasCheckedClaims && (
            <span className="truncate text-[11.5px] text-[var(--muted-text)]">
              {scoreLabel(state!.passed, state!.total)}
            </span>
          )}
          {isWorking && (
            <span className="truncate text-[11.5px] text-[var(--muted-text)]">
              {state!.total > 0 && pendingCount > 0
                ? `${state!.passed} verified · checking ${pendingCount} more…`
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
  );
}

type ProofErrorNoticeProps = {
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
  outdatedFiles: OutdatedSourceNotice[];
};

function ProofErrorNotice({ onOpenArtifact, outdatedFiles }: ProofErrorNoticeProps) {
  return (
    <div
      className="flex items-start gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-[var(--warn-ink)]"
      role="status"
    >
      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        {outdatedFiles.map((drift) => (
          <div key={drift.artifactId} className="flex flex-col items-start gap-0.5">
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
              className="link-btn inline-flex min-h-6 items-center"
              onClick={() => onOpenArtifact(drift.latestArtifactId)}
            >
              Open v{drift.latestVersion} →
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

type VerifyingAnswerProps = {
  state: AnswerVerification;
  citedGroups: GroupedCitation[];
  pendingCount: number;
};

function VerifyingAnswer({ state, citedGroups, pendingCount }: VerifyingAnswerProps) {
  return (
    <ThinkingState
      status="thinking"
      title="Verifying answer"
      showTimer={false}
      variant="panel"
      collapsible={false}
      steps={[
        {
          id: "verif-claims",
          kind: citedGroups.length > 0 ? "search" : "default",
          label:
            state.total > 0 && pendingCount > 0
              ? `${state.passed} of ${state.total} verified · checking ${pendingCount} more…`
              : "Checking figures and quotes against sources…",
          announcement:
            state.total > 0 && pendingCount > 0
              ? `${state.passed} of ${state.total} verified · checking ${pendingCount} more…`
              : "Checking figures and quotes against sources",
          status: "active",
          sources: citedGroups.length > 0 ? citedGroups.map(groupedCitationToSource) : undefined,
        },
      ]}
    >
      {state.total > 0 && (
        <div className="h-1 overflow-hidden rounded-full bg-[var(--line)]">
          <div
            className="h-full rounded-full bg-[var(--brand-accent)] transition-[width] duration-[260ms]"
            style={{
              width: `${Math.max(8, Math.round(((state.total - pendingCount) / state.total) * 100))}%`,
            }}
          />
        </div>
      )}
    </ThinkingState>
  );
}

type CheckStatusBannerProps = {
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
};

function CheckStatusBanner({ state, actions }: CheckStatusBannerProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-[11px] py-[9px] text-[12px]",
        state.status === "failed"
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
      )}
      role="status"
    >
      <div className="inline-flex items-center gap-1.5">
        {state.status === "failed" ? <AlertCircle size={13} /> : <AlertTriangle size={13} />}
        <span>
          {state.status === "failed"
            ? state.error || "Couldn't finish checking"
            : "Answer changed since last check"}
        </span>
      </div>
      {state.can_check && (
        <Button
          size="sm"
          variant="outline"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <RotateCcw size={11} />
          {state.status === "failed" ? "Try again" : "Check again"}
        </Button>
      )}
    </div>
  );
}

type NotVerifiedCardProps = {
  closed: boolean | undefined;
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
};

function NotVerifiedCard({ closed, state, actions }: NotVerifiedCardProps) {
  return (
    <div className={EMPTY_CARD_CLS}>
      <ShieldCheck size={18} className="text-muted-foreground" />
      <strong>{state.can_check ? "Not verified yet" : closed ? "Archived room" : "No check recorded"}</strong>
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
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <ShieldCheck size={13} />
          {actions.startingCheck ? "Starting check…" : "Verify this answer"}
        </Button>
      )}
    </div>
  );
}

type FlaggedClaimsHeaderProps = {
  flaggedClaims: VerifiedClaim[];
  flaggedIdx: number;
  stepIssue: (delta: number) => void;
};

function FlaggedClaimsHeader({ flaggedClaims, flaggedIdx, stepIssue }: FlaggedClaimsHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_70%,transparent)] py-[5px] pr-2 pl-2.5 text-[12px] font-[560] text-[var(--warn-ink)]">
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle size={12} className="text-amber-500 shrink-0" />
        <span>
          {flaggedIdx >= 0
            ? `Issue ${flaggedIdx + 1} of ${flaggedClaims.length}`
            : `${flaggedClaims.length} need${flaggedClaims.length === 1 ? "s" : ""} a look`}
        </span>
      </span>
      {flaggedClaims.length > 1 && (
        <div className="inline-flex items-center gap-0.5">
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
  );
}

type ClaimSpotlightProps = {
  spaceId: string;
  closed: boolean | undefined;
  message: Message;
  actions: ReturnType<typeof useVerificationActions>;
  activeClaim: VerifiedClaim;
  reports: CitationReport[];
  spotlightTone: string;
};

function ClaimSpotlight({
  spaceId,
  closed,
  message,
  actions,
  activeClaim,
  reports,
  spotlightTone,
}: ClaimSpotlightProps) {
  return (
    <div
      className={cn("flex flex-col gap-[11px] rounded-xl border p-3", spotlightTone)}
      data-testid="conclave-proof-spotlight"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={activeClaim.waiting ? "outline" : verdictVariant(activeClaim.verdict)}>
            {activeClaim.waiting ? "Checking…" : VERDICT_LABELS[activeClaim.verdict]}
          </Badge>
          {methodBadge(activeClaim) && (
            <span className="text-[11px] font-medium text-[var(--muted-text)]">
              {methodBadge(activeClaim)}
            </span>
          )}
        </div>
        {!closed && !activeClaim.waiting && (
          <button
            type="button"
            className="verif-quiet-btn"
            title="Report bad citation"
            onClick={() => {
              actions.setReportingClaim(actions.reportingClaim === activeClaim.n ? null : activeClaim.n);
              actions.setReportReason("");
            }}
          >
            <Flag size={11} />
            Report
          </button>
        )}
      </div>

      <div className="flex flex-col gap-[5px]">
        <div className={BLOCK_LBL_CLS}>
          In this answer{activeClaim.context ? ` · ${activeClaim.context}` : ""}
        </div>
        <div className="text-[13px] font-medium leading-[1.5] text-[var(--text)] [overflow-wrap:anywhere]">
          {cleanClaimText(activeClaim.text)}
        </div>
      </div>

      {activeClaim.note && (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-[7px] text-[12.5px] leading-[1.5] text-[var(--soft)]">
          {activeClaim.note}
        </div>
      )}

      {activeClaim.calculations && activeClaim.calculations.length > 0 && (
        <div className="flex flex-col gap-[5px]">
          <div className={cn(BLOCK_LBL_CLS, "inline-flex items-center gap-1")}>
            <Calculator size={11} />
            Math check
          </div>
          <ClaimCalculations
            calculations={activeClaim.calculations}
            spaceId={spaceId}
            messageId={message.message_id}
            detailed
          />
        </div>
      )}

      {activeClaim.evidence && activeClaim.evidence.length > 0 ? (
        <div className="flex flex-col gap-[5px]">
          <div className={BLOCK_LBL_CLS}>What the source says</div>
          <div className="flex flex-col gap-[7px]">
            {activeClaim.evidence.map((ev, idx) => (
              <div
                key={`${ev.server}:${ev.object_ref}:${idx}`}
                className="flex flex-col gap-[7px] rounded-[10px] border border-[var(--line)] border-l-2 border-l-[var(--brand-accent)] bg-[var(--card)] px-[11px] py-[9px]"
              >
                {ev.quote && (
                  <blockquote className="m-0 text-[12.5px] leading-[1.52] text-[var(--text)] [overflow-wrap:anywhere]">
                    “{ev.quote}”
                  </blockquote>
                )}
                <div className="flex items-center justify-end">
                  <EvidenceLink evidence={ev} context={{ spaceId, messageId: message.message_id }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : !activeClaim.waiting && activeClaim.calculations.length === 0 ? (
        <div className="flex items-center gap-[7px] rounded-lg border border-dashed border-[var(--line-strong)] bg-[var(--card)] px-2 py-1.5 text-[12px] text-[var(--muted-text)]">
          <HelpCircle size={12} className="shrink-0" />
          <span>No matching source passage was found for this statement.</span>
        </div>
      ) : null}

      <ClaimReportsList reports={reports} claimN={activeClaim.n} />

      {actions.reportingClaim === activeClaim.n && (
        <ReportCitationForm
          claimN={activeClaim.n}
          reason={actions.reportReason}
          submitting={actions.submittingReport}
          onReasonChange={actions.setReportReason}
          onCancel={() => actions.setReportingClaim(null)}
          onSubmit={(e) => void actions.handleReportSubmit(e, activeClaim)}
        />
      )}
    </div>
  );
}

type FlaggedClaimsSectionProps = {
  flaggedClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
};

function FlaggedClaimsSection({ flaggedClaims, activeClaim, selectClaim }: FlaggedClaimsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Needs a look">
      <div className="sidecard-head">
        <span className="sidecard-title sidecard-title-warn">Needs a look · {flaggedClaims.length}</span>
      </div>
      <div className="sidecard-list">
        {flaggedClaims.map((c) => (
          <ClaimListRow
            key={c.n}
            claim={c}
            selected={activeClaim?.n === c.n}
            tone={
              c.verdict === "unsupported" ? "unsupported" : c.verdict === "partial" ? "flagged" : "unchecked"
            }
            meta={`${VERDICT_LABELS[c.verdict]}${c.context ? ` · ${c.context}` : ""}`}
            onSelect={() => selectClaim(c.n)}
          />
        ))}
      </div>
    </section>
  );
}

type PendingClaimsSectionProps = {
  waitingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
};

function PendingClaimsSection({ waitingClaims, activeClaim, selectClaim }: PendingClaimsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Still checking">
      <div className="sidecard-head">
        <span className="sidecard-title inline-flex items-center gap-1.5">
          <MatrixLoader size={11} active />
          Still checking · {waitingClaims.length}
        </span>
      </div>
      <div className="sidecard-list">
        {waitingClaims.map((c) => (
          <ClaimListRow
            key={c.n}
            claim={c}
            selected={activeClaim?.n === c.n}
            tone="waiting"
            meta="Checking against sources…"
            onSelect={() => selectClaim(c.n)}
          />
        ))}
      </div>
    </section>
  );
}

type VerifiedClaimsSectionProps = {
  state: AnswerVerification | undefined;
  actions: ReturnType<typeof useVerificationActions>;
  showVerified: boolean;
  setShowVerified: Dispatch<SetStateAction<boolean>>;
  flaggedClaims: VerifiedClaim[];
  passingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
  isWorking: boolean;
};

function VerifiedClaimsSection({
  state,
  actions,
  showVerified,
  setShowVerified,
  flaggedClaims,
  passingClaims,
  activeClaim,
  selectClaim,
  isWorking,
}: VerifiedClaimsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Verified claims">
      <div className="sidecard-head">
        {flaggedClaims.length > 0 ? (
          <button
            type="button"
            className={cn(COLLAPSE_LBL_CLS, "cursor-pointer hover:text-[var(--text)]")}
            aria-expanded={showVerified}
            onClick={() => setShowVerified((v) => !v)}
          >
            <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
            <span>Verified · {passingClaims.length}</span>
            {showVerified ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className={COLLAPSE_LBL_CLS}>
            <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
            <span>Verified · {passingClaims.length}</span>
          </span>
        )}
        {state?.can_check && !isWorking && (
          <button
            type="button"
            className="verif-quiet-btn"
            disabled={actions.startingCheck}
            onClick={() => void actions.handleCheckNow()}
          >
            <RotateCcw size={11} />
            Re-check
          </button>
        )}
      </div>
      {(flaggedClaims.length === 0 || showVerified) && (
        <div className="sidecard-list">
          {passingClaims.map((c) => (
            <ClaimListRow
              key={c.n}
              claim={c}
              selected={activeClaim?.n === c.n}
              tone="pass"
              meta={`${c.verdict === "calculated" || c.calculations.length > 0 ? "Calculated" : "Direct match"}${c.context ? ` · ${c.context}` : ""}`}
              onSelect={() => selectClaim(c.n)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type CheckedAtRowProps = { state: AnswerVerification; actions: ReturnType<typeof useVerificationActions> };

function CheckedAtRow({ state, actions }: CheckedAtRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 pt-1">
      <span className="lbl">Checked {dateTime(state.finished_at!)}</span>
      {state.can_check && (
        <button
          type="button"
          className="verif-quiet-btn"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <RotateCcw size={11} />
          Re-check
        </button>
      )}
    </div>
  );
}

type ProofDrawerFooterProps = {
  closed: boolean | undefined;
  message: Message;
  actions: ReturnType<typeof useVerificationActions>;
  approvals: DeskApproval[];
  canSignOff: boolean;
};

function ProofDrawerFooter({ closed, message, actions, approvals, canSignOff }: ProofDrawerFooterProps) {
  return (
    <div className="aside-foot">
      {actions.approvalsExpanded && approvals.length > 0 && (
        <DeskApprovalsList
          approvals={approvals}
          closed={closed}
          className="mb-2"
          onWithdraw={(id) => void actions.handleWithdraw(id)}
        />
      )}

      {actions.approveOpen && canSignOff && (
        <DeskApproveForm
          inputId={`proof-desk-note-${message.message_id}`}
          label="Desk approval note (optional)"
          placeholder="e.g. Checked covenant math against Q4 filing…"
          note={actions.approveNote}
          approving={actions.approving}
          className="mb-2"
          onNoteChange={actions.setApproveNote}
          onCancel={() => actions.setApproveOpen(false)}
          onSubmit={(e) => void actions.handleDeskApprove(e)}
        />
      )}

      <div className="flex items-center justify-between gap-2">
        {approvals.length > 0 ? (
          <DeskSignoffPill
            approvals={approvals}
            expanded={actions.approvalsExpanded}
            onClick={() => actions.setApprovalsExpanded((o) => !o)}
          />
        ) : (
          <span className="lbl">Human sign-off</span>
        )}
        {canSignOff && !actions.approveOpen && (
          <Button size="sm" variant="outline" onClick={() => actions.setApproveOpen(true)}>
            <Stamp size={12} />
            Desk-approve
          </Button>
        )}
      </div>
    </div>
  );
}

type ProofDrawerBodyProps = {
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
  spaceId: string;
  closed: boolean | undefined;
  message: Message;
  outdatedFiles: OutdatedSourceNotice[] | undefined;
  state: AnswerVerification | undefined;
  actions: ReturnType<typeof useVerificationActions>;
  loadingClaims: boolean;
  showVerified: boolean;
  setShowVerified: Dispatch<SetStateAction<boolean>>;
  claims: VerifiedClaim[];
  flaggedClaims: VerifiedClaim[];
  passingClaims: VerifiedClaim[];
  waitingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  flaggedIdx: number;
  selectClaim: (n: number) => void;
  stepIssue: (delta: number) => void;
  citedGroups: GroupedCitation[];
  isWorking: boolean;
  reports: CitationReport[];
  pendingCount: number;
  spotlightTone: string;
};

function ProofDrawerBody({
  onOpenArtifact,
  spaceId,
  closed,
  message,
  outdatedFiles,
  state,
  actions,
  loadingClaims,
  showVerified,
  setShowVerified,
  claims,
  flaggedClaims,
  passingClaims,
  waitingClaims,
  activeClaim,
  flaggedIdx,
  selectClaim,
  stepIssue,
  citedGroups,
  isWorking,
  reports,
  pendingCount,
  spotlightTone,
}: ProofDrawerBodyProps) {
  return (
    <>
      {outdatedFiles && outdatedFiles.length > 0 && (
        <ProofErrorNotice onOpenArtifact={onOpenArtifact} outdatedFiles={outdatedFiles} />
      )}

      {isWorking && <VerifyingAnswer state={state!} citedGroups={citedGroups} pendingCount={pendingCount} />}

      {(state?.status === "failed" || state?.status === "stale") && (
        <CheckStatusBanner state={state} actions={actions} />
      )}

      {!state ? (
        <div className="lbl flex items-center gap-1.5">
          <MatrixLoader size={12} active /> <ShimmerText active>Loading verification…</ShimmerText>
        </div>
      ) : state.status === "none" ? (
        <NotVerifiedCard closed={closed} state={state} actions={actions} />
      ) : state.status === "done" && state.total === 0 ? (
        <div className={EMPTY_CARD_CLS}>
          <CheckCircle2 size={18} className="text-emerald-500" />
          <strong>Checked — no checkable claims</strong>
          <p className="lbl">
            This reply didn&apos;t contain specific figures, dates, or quotes requiring source verification.
          </p>
        </div>
      ) : null}

      {loadingClaims && claims.length === 0 && (
        <div className="lbl flex items-center gap-1.5">
          <MatrixLoader size={12} active /> <ShimmerText active>Loading claim proof…</ShimmerText>
        </div>
      )}

      {flaggedClaims.length > 0 && (
        <FlaggedClaimsHeader flaggedClaims={flaggedClaims} flaggedIdx={flaggedIdx} stepIssue={stepIssue} />
      )}

      {activeClaim && (
        <ClaimSpotlight
          spaceId={spaceId}
          closed={closed}
          message={message}
          actions={actions}
          activeClaim={activeClaim}
          reports={reports}
          spotlightTone={spotlightTone}
        />
      )}

      {flaggedClaims.length > 0 && (
        <FlaggedClaimsSection
          flaggedClaims={flaggedClaims}
          activeClaim={activeClaim}
          selectClaim={selectClaim}
        />
      )}

      {waitingClaims.length > 0 && (
        <PendingClaimsSection
          waitingClaims={waitingClaims}
          activeClaim={activeClaim}
          selectClaim={selectClaim}
        />
      )}

      {passingClaims.length > 0 && (
        <VerifiedClaimsSection
          state={state}
          actions={actions}
          showVerified={showVerified}
          setShowVerified={setShowVerified}
          flaggedClaims={flaggedClaims}
          passingClaims={passingClaims}
          activeClaim={activeClaim}
          selectClaim={selectClaim}
          isWorking={isWorking}
        />
      )}

      {state?.finished_at && passingClaims.length === 0 && <CheckedAtRow state={state} actions={actions} />}
    </>
  );
}

export function ProofDrawer({ target, onClose, onSelectClaim, onOpenArtifact }: ProofDrawerProps) {
  const { spaceId, closed } = useSpace();
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  const { message, focusedClaim, citations, outdatedFiles } = target;
  const {
    state,
    actions,
    loadingClaims,
    showVerified,
    setShowVerified,
    width,
    persistWidth,
    resizing,
    startResize,
  } = useProofState(spaceId, canVerification, canDeskSignoff, message);
  const claims: VerifiedClaim[] = state?.claims ?? [];
  const byOrder = (a: VerifiedClaim, b: VerifiedClaim) => a.start - b.start || a.n - b.n;
  const flaggedClaims = useMemo(() => claims.filter((c) => !c.passes && !c.waiting).sort(byOrder), [claims]);
  const passingClaims = useMemo(() => claims.filter((c) => c.passes && !c.waiting).sort(byOrder), [claims]);
  const waitingClaims = useMemo(() => claims.filter((c) => c.waiting).sort(byOrder), [claims]);
  const activeClaim: VerifiedClaim | null = useMemo(() => {
    if (claims.length === 0) return null;
    if (focusedClaim != null) {
      const hit = claims.find((c) => c.n === focusedClaim);
      if (hit) return hit;
    }
    return flaggedClaims[0] ?? passingClaims[0] ?? claims[0] ?? null;
  }, [claims, focusedClaim, flaggedClaims, passingClaims]);
  const flaggedIdx = activeClaim ? flaggedClaims.findIndex((c) => c.n === activeClaim.n) : -1;
  const selectClaim = (n: number) => {
    onSelectClaim(n);
    scrollAnswerToClaim(message.message_id, n);
  };
  const stepIssue = (delta: number) => {
    if (flaggedClaims.length === 0) return;
    const base = flaggedIdx >= 0 ? flaggedIdx : delta > 0 ? -1 : 0;
    selectClaim(flaggedClaims[(base + delta + flaggedClaims.length) % flaggedClaims.length]!.n);
  };
  const citedGroups = citations?.cited ?? [];
  const isWorking = canVerification && (state?.status === "queued" || state?.status === "checking");
  const hasCheckedClaims = canVerification && state?.status === "done" && state.total > 0;
  const allPassed = hasCheckedClaims && state.passed === state.total;
  const approvals = canDeskSignoff ? (state?.approvals ?? []) : [];
  const reports = canVerification ? (state?.reports ?? []) : [];
  const myApproval = approvals.find((a) => a.mine);
  const canSignOff = Boolean(canDeskSignoff && state?.can_approve && !myApproval);
  const pendingCount = state?.pending ?? waitingClaims.length;
  const spotlightTone = activeClaim
    ? activeClaim.passes
      ? "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
      : activeClaim.waiting
        ? "border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
        : activeClaim.verdict === "unsupported"
          ? "border-[var(--alert-line)] bg-[color-mix(in_srgb,var(--alert-bg)_55%,var(--card))]"
          : activeClaim.verdict === "partial"
            ? "border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_55%,var(--card))]"
            : "border-dashed border-[var(--line-strong)] bg-[var(--surface-subtle)]"
    : "";
  return (
    <aside
      className={cn("aside is-sidecard proof-drawer mobile-open", resizing && "sidebar-resizing")}
      data-testid="conclave-proof-drawer"
      style={{ "--aside-w": `${width}px`, width } as React.CSSProperties}
      aria-label="Answer check"
    >
      <ProofDrawerResizer width={width} persistWidth={persistWidth} startResize={startResize} />

      <div className="aside-card-shell">
        <ProofDrawerHeader
          onClose={onClose}
          state={state}
          flaggedClaims={flaggedClaims}
          isWorking={isWorking}
          hasCheckedClaims={hasCheckedClaims}
          allPassed={allPassed}
          pendingCount={pendingCount}
        />

        <div className="aside-scroll verif-panel proof-panel" tabIndex={0}>
          <ProofDrawerBody
            onOpenArtifact={onOpenArtifact}
            spaceId={spaceId}
            closed={closed}
            message={message}
            outdatedFiles={outdatedFiles}
            state={state}
            actions={actions}
            loadingClaims={loadingClaims}
            showVerified={showVerified}
            setShowVerified={setShowVerified}
            claims={claims}
            flaggedClaims={flaggedClaims}
            passingClaims={passingClaims}
            waitingClaims={waitingClaims}
            activeClaim={activeClaim}
            flaggedIdx={flaggedIdx}
            selectClaim={selectClaim}
            stepIssue={stepIssue}
            citedGroups={citedGroups}
            isWorking={isWorking}
            reports={reports}
            pendingCount={pendingCount}
            spotlightTone={spotlightTone}
          />
        </div>

        {(approvals.length > 0 || canSignOff) && (
          <ProofDrawerFooter
            closed={closed}
            message={message}
            actions={actions}
            approvals={approvals}
            canSignOff={canSignOff}
          />
        )}
      </div>
    </aside>
  );
}
