import { Button } from "@/components/ui/Button";
import { VERDICT_LABELS } from "@/lib/verification/verification-labels";
import {
  type AnswerVerification,
  type CitationReport,
  type VerifiedClaim,
} from "@/lib/verification/verification-types";
import { AlertTriangle, ChevronLeft, ChevronRight, ShieldCheck, RotateCcw, CheckCircle2 } from "lucide-react";
import { useVerificationActions } from "../shared/verification-shared";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { CheckStatusBanner } from "./CheckStatusBanner";
import { VerifyingAnswer } from "./VerifyingAnswer";
import { ProofErrorNotice } from "./ProofErrorNotice";
import { ClaimListRow } from "./ClaimListRow";
import { VerifiedClaimsSection } from "./VerifiedClaimsSection";
import { ClaimSpotlight } from "./ClaimSpotlight";
import { dateTime } from "@/lib/format/times";
import { type GroupedCitation } from "@/lib/format/grouped-citations";
import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import type { Message } from "@/lib/api";
import type { OutdatedSourceNotice } from "./ProofContext";
import { useProofState } from "./useProofState";

export const EMPTY_CARD_CLS =
  "flex flex-col items-start gap-2 rounded-xl border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)] px-3.5 py-4 text-[13px] [&_p]:m-0 [&_p]:leading-[1.5]";
type NotVerifiedCardProps = {
  closed: boolean | undefined;
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
};
export function NotVerifiedCard({ closed, state, actions }: NotVerifiedCardProps) {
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
export function FlaggedClaimsHeader({ flaggedClaims, flaggedIdx, stepIssue }: FlaggedClaimsHeaderProps) {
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
type FlaggedClaimsSectionProps = {
  flaggedClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
};
export function FlaggedClaimsSection({ flaggedClaims, activeClaim, selectClaim }: FlaggedClaimsSectionProps) {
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
export function PendingClaimsSection({ waitingClaims, activeClaim, selectClaim }: PendingClaimsSectionProps) {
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
type CheckedAtRowProps = { state: AnswerVerification; actions: ReturnType<typeof useVerificationActions> };
export function CheckedAtRow({ state, actions }: CheckedAtRowProps) {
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
type ProofDrawerBodyProps = {
  onOpenArtifact: (
    artifactId: string,
    opts?: { page?: number | null; highlight?: string | null; ord?: number | null },
  ) => void;
  spaceId: string;
  closed: boolean | undefined;
  message: Message;
  outdatedFiles: OutdatedSourceNotice[] | undefined;
  proofState: ReturnType<typeof useProofState>;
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
type SpotlightSectionProps = {
  spaceId: string;
  closed: boolean | undefined;
  message: Message;
  activeClaim: VerifiedClaim;
  reports: CitationReport[];
  spotlightTone: string;
  actions: ProofDrawerBodyProps["proofState"]["actions"];
};

function SpotlightSection({
  spaceId,
  closed,
  message,
  activeClaim,
  reports,
  spotlightTone,
  actions,
}: SpotlightSectionProps) {
  return (
    <ClaimSpotlight
      spaceId={spaceId}
      closed={closed}
      message={message}
      actions={actions}
      activeClaim={activeClaim}
      reports={reports}
      spotlightTone={spotlightTone}
    />
  );
}

type ClaimsSectionProps = {
  proofState: ProofDrawerBodyProps["proofState"];
  flaggedClaims: VerifiedClaim[];
  passingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
  isWorking: boolean;
};

function ClaimsSection({
  proofState,
  flaggedClaims,
  passingClaims,
  activeClaim,
  selectClaim,
  isWorking,
}: ClaimsSectionProps) {
  return (
    <VerifiedClaimsSection
      proofState={proofState}
      flaggedClaims={flaggedClaims}
      passingClaims={passingClaims}
      activeClaim={activeClaim}
      selectClaim={selectClaim}
      isWorking={isWorking}
    />
  );
}

type ClaimSectionsProps = {
  proofState: ReturnType<typeof useProofState>;
  flaggedClaims: VerifiedClaim[];
  passingClaims: VerifiedClaim[];
  waitingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
  isWorking: boolean;
};

function ClaimSections({
  proofState,
  flaggedClaims,
  passingClaims,
  waitingClaims,
  activeClaim,
  selectClaim,
  isWorking,
}: ClaimSectionsProps) {
  return (
    <>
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
        <ClaimsSection
          proofState={proofState}
          flaggedClaims={flaggedClaims}
          passingClaims={passingClaims}
          activeClaim={activeClaim}
          selectClaim={selectClaim}
          isWorking={isWorking}
        />
      )}
    </>
  );
}

export function ProofDrawerBody({
  onOpenArtifact,
  spaceId,
  closed,
  message,
  outdatedFiles,
  proofState,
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
  const { state, actions, loadingClaims } = proofState;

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
        <SpotlightSection
          spaceId={spaceId}
          closed={closed}
          message={message}
          activeClaim={activeClaim}
          reports={reports}
          spotlightTone={spotlightTone}
          actions={actions}
        />
      )}

      <ClaimSections
        proofState={proofState}
        flaggedClaims={flaggedClaims}
        passingClaims={passingClaims}
        waitingClaims={waitingClaims}
        activeClaim={activeClaim}
        selectClaim={selectClaim}
        isWorking={isWorking}
      />

      {state?.finished_at && passingClaims.length === 0 && <CheckedAtRow state={state} actions={actions} />}
    </>
  );
}
