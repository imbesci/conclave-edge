import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import type { Message } from "@/lib/api";
import { useAnswerChecks, useFeature } from "@/lib/account/feature-flags";
import { useSpace } from "@/lib/rooms/space-context";
import { useAnswerVerification } from "@/lib/verification/use-answer-verification";
import type {
  AnswerVerification,
  CitationReport,
  VerifiedClaim,
} from "@/lib/verification/verification-types";
import { type ScopeValue, useMessageVerificationScope } from "../highlight/ClaimHighlightContext";
import { useProofInspector } from "../proof/ProofContext";
import { useVerificationActions } from "../shared/verification-shared";
import "../verification.css";
import { useInspectorToggle } from "./useInspectorToggle";
import { ClaimRow } from "./ClaimRow";
import { VerificationFooter } from "./VerificationFooter";

type UseMessageChecksOptions = {
  message: Message;
  spaceId: string;
  canVerification: boolean;
  canDeskSignoff: boolean;
  scope: ScopeValue | null;
};

function useMessageChecks({
  message,
  spaceId,
  canVerification,
  canDeskSignoff,
  scope,
}: UseMessageChecksOptions) {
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
  return {
    inspector,
    state,
    refreshFull,
    panelOpen,
    setPanelOpen,
    focusedClaim,
    askedToCheck,
    actions,
    claimRefs,
  };
}

type ClaimLineProps = {
  message: Message;
  space: ReturnType<typeof useSpace>;
  messageChecks: ReturnType<typeof useMessageChecks>;
  reports: CitationReport[];
  c: VerifiedClaim;
  allowReport: boolean;
};

function ClaimLine({ message, space, messageChecks, reports, c, allowReport }: ClaimLineProps) {
  const { focusedClaim, actions, claimRefs } = messageChecks;
  const { spaceId, closed } = space;
  return (
    <ClaimRow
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
}

type UseProofOpeningOptions = {
  message: Message;
  space: { spaceId: string; me: string; closed?: boolean };
  scope: ScopeValue | null;
  messageChecks: ReturnType<typeof useMessageChecks>;
  state: AnswerVerification;
  setLoadingClaims: Dispatch<SetStateAction<boolean>>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
  reports: CitationReport[];
};

function useProofOpening({
  message,
  space,
  scope,
  messageChecks,
  state,
  setLoadingClaims,
  hasCheckedClaims,
  isWorking,
  isFailed,
  reports,
}: UseProofOpeningOptions) {
  const { inspector, refreshFull, panelOpen, setPanelOpen } = messageChecks;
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
    <ClaimLine
      key={c.n}
      message={message}
      space={space}
      messageChecks={messageChecks}
      reports={reports}
      c={c}
      allowReport={allowReport}
    />
  );
  return { openInspectorOrToggle, allPassed, inspectorOpenForThis, renderInlineClaim };
}

export function MessageVerification({ message }: { message: Message }) {
  const space = useSpace();
  const { spaceId, closed } = space;
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  const scope = useMessageVerificationScope();
  const messageChecks = useMessageChecks({ message, spaceId, canVerification, canDeskSignoff, scope });
  const { inspector, state, panelOpen, setPanelOpen, askedToCheck, actions } = messageChecks;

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
  const { openInspectorOrToggle, allPassed, inspectorOpenForThis, renderInlineClaim } = useProofOpening({
    message,
    space,
    scope,
    messageChecks,
    state,
    setLoadingClaims,
    hasCheckedClaims,
    isWorking,
    isFailed,
    reports,
  });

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
