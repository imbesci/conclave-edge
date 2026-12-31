import { useMemo } from "react";

import { useFeature } from "@/lib/account/feature-flags";
import { useSpace } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import { type VerifiedClaim } from "@/lib/verification/verification-types";
import type { ProofTarget } from "./ProofContext";
import "../verification.css";
import { useProofState } from "./useProofState";
import { ProofDrawerBody } from "./ProofDrawerBody";
import { ProofDrawerHeader } from "./ProofDrawerHeader";
import { ProofDrawerFooter } from "./ProofDrawerFooter";

function scrollAnswerToClaim(messageId: string, claimN: number) {
  document
    .getElementById(`msg-${messageId}`)
    ?.querySelector<HTMLElement>(`[data-claim-n="${claimN}"]`)
    ?.scrollIntoView({ behavior: "smooth", block: "center" });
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

type ProofDrawerResizerProps = {
  proofState: ReturnType<typeof useProofState>;
};

function ProofDrawerResizer({ proofState }: ProofDrawerResizerProps) {
  const { width, persistWidth, startResize } = proofState;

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

function useProofReview(target: ProofTarget, onSelectClaim: (n: number | null) => void) {
  const space = useSpace();
  const { spaceId } = space;
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  const { message, focusedClaim, citations } = target;
  const proofState = useProofState(spaceId, canVerification, canDeskSignoff, message);
  const { state } = proofState;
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
  return {
    space,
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
    hasCheckedClaims,
    allPassed,
    approvals,
    reports,
    canSignOff,
    pendingCount,
    spotlightTone: spotlightTone as
      | ""
      | "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
      | "border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,transparent)]"
      | "border-[var(--alert-line)] bg-[color-mix(in_srgb,var(--alert-bg)_55%,var(--card))]"
      | "border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_55%,var(--card))]"
      | "border-dashed border-[var(--line-strong)] bg-[var(--surface-subtle)]",
  };
}

export function ProofDrawer({ target, onClose, onSelectClaim, onOpenArtifact }: ProofDrawerProps) {
  const {
    space,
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
    hasCheckedClaims,
    allPassed,
    approvals,
    reports,
    canSignOff,
    pendingCount,
    spotlightTone,
  } = useProofReview(target, onSelectClaim);
  const { message, outdatedFiles } = target;
  const { spaceId, closed } = space;
  const { state, actions, width, resizing } = proofState;
  return (
    <aside
      className={cn("aside is-sidecard proof-drawer mobile-open", resizing && "sidebar-resizing")}
      data-testid="conclave-proof-drawer"
      style={{ "--aside-w": `${width}px`, width } as React.CSSProperties}
      aria-label="Answer check"
    >
      <ProofDrawerResizer proofState={proofState} />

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
            proofState={proofState}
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
