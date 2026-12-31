import {
  createContext,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { Message } from "@/lib/api";
import type { CitationIndex } from "@/lib/citations/citation-index";
import { useFeature } from "@/lib/account/feature-flags";
import { claimRanges, type ClaimRange } from "@/lib/citations/text-marks";
import { useSpace } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import { useAnswerVerification } from "@/lib/verification/use-answer-verification";
import { VERDICT_LABELS } from "@/lib/verification/verification-labels";
import {
  type AnswerVerification,
  type ClaimSpan,
  type FlaggedClaim,
} from "@/lib/verification/verification-types";
import {
  type ProofActionsApi,
  useProofActions,
  useProofActive,
  type OutdatedSourceNotice,
} from "../proof/ProofContext";

export type ScopeValue = {
  message: Message;
  messageId: string;
  text: string;
  state: AnswerVerification | undefined;
  flagged: FlaggedClaim[];
  spans: ClaimSpan[];
  citations?: CitationIndex;
  outdatedFiles?: OutdatedSourceNotice[];
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  focusedClaim: number | null;
  activeClaim: number | null;
  isInspecting: boolean;
  focusClaim: (n: number | null) => void;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
};

const VerificationScopeContext = createContext<ScopeValue | null>(null);

export const useMessageVerificationScope = () => useContext(VerificationScopeContext);

type UseClaimFocusOptions = {
  message: Message;
  citations: CitationIndex | undefined;
  outdatedFiles: OutdatedSourceNotice[] | undefined;
  canVerification: boolean;
  proofActions: ProofActionsApi | null;
  state: AnswerVerification | undefined;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  setFocusedClaim: Dispatch<SetStateAction<number | null>>;
  setPanelOpen: Dispatch<SetStateAction<boolean>>;
};

function useClaimFocus({
  message,
  citations,
  outdatedFiles,
  canVerification,
  proofActions,
  state,
  refreshFull,
  setFocusedClaim,
  setPanelOpen,
}: UseClaimFocusOptions) {
  const focusClaim = useCallback(
    (n: number | null) => {
      if (proofActions) {
        proofActions.openProof({
          message,
          focusedClaim: n,
          citations,
          outdatedFiles,
        });
      } else {
        setFocusedClaim(n);
        setPanelOpen(true);
      }
      if (!state?.claims) {
        void refreshFull().catch(() => undefined);
      }
    },
    [proofActions, message, citations, outdatedFiles, state?.claims, refreshFull],
  );
  const flagged = useMemo(
    () => (canVerification && state?.status === "done" ? (state.flagged ?? []) : []),
    [canVerification, state],
  );
  const spans = useMemo<ClaimSpan[]>(() => {
    if (!canVerification || !state) return [];
    if (state.status !== "done" && state.status !== "checking") return [];
    if (state.spans && state.spans.length > 0) {
      return state.status === "checking" ? state.spans.filter((s) => s.passes && !s.waiting) : state.spans;
    }
    if (state.status === "done" && state.flagged?.length) {
      return state.flagged.map((f) => ({
        n: f.n,
        start: f.start,
        end: f.end,
        verdict: f.verdict,
        method: null,
        passes: false,
        waiting: false,
        text: f.text,
      }));
    }
    return [];
  }, [state]);
  return { focusClaim, flagged, spans };
}

export function MessageVerificationScope({
  message,
  citations,
  outdatedFiles,
  children,
}: {
  message: Message;
  citations?: CitationIndex;
  outdatedFiles?: OutdatedSourceNotice[];
  children: ReactNode;
}) {
  const { spaceId } = useSpace();
  const canVerification = useFeature("verification");
  const canDeskSignoff = useFeature("desk_signoff");
  const proofActions = useProofActions();
  const activeProof = useProofActive();
  const contentKey = String(message.body?.text ?? "");
  const shouldLoad = canVerification || canDeskSignoff;
  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    shouldLoad ? spaceId : "",
    shouldLoad ? message.message_id : "",
    shouldLoad ? contentKey : "",
  );
  const isInspecting = Boolean(activeProof && activeProof.message.message_id === message.message_id);
  const [focusedClaim, setFocusedClaim] = useState<number | null>(null);
  const activeClaim = isInspecting ? (activeProof?.focusedClaim ?? null) : focusedClaim;
  const [panelOpen, setPanelOpen] = useState(false);
  const { focusClaim, flagged, spans } = useClaimFocus({
    message,
    citations,
    outdatedFiles,
    canVerification,
    proofActions,
    state,
    refreshFull,
    setFocusedClaim,
    setPanelOpen,
  });
  const value = useMemo<ScopeValue>(
    () => ({
      message,
      messageId: message.message_id,
      text: contentKey,
      state,
      flagged,
      spans,
      citations,
      outdatedFiles,
      panelOpen,
      setPanelOpen,
      focusedClaim,
      activeClaim,
      isInspecting,
      focusClaim,
      refreshFull,
      startCheck,
      updateLocal,
    }),
    [
      message,
      contentKey,
      state,
      flagged,
      spans,
      citations,
      outdatedFiles,
      panelOpen,
      focusedClaim,
      activeClaim,
      isInspecting,
      focusClaim,
      refreshFull,
      startCheck,
      updateLocal,
    ],
  );
  return <VerificationScopeContext.Provider value={value}>{children}</VerificationScopeContext.Provider>;
}

export function ClaimMark({
  n,
  isFirst = true,
  children,
}: {
  n: number;
  isFirst?: boolean;
  children: ReactNode;
}) {
  const scope = useContext(VerificationScopeContext);
  const claim =
    scope?.flagged.find((c) => c.n === n) ?? scope?.spans.find((c) => c.n === n && !c.passes && !c.waiting);
  if (!scope || !claim) return <>{children}</>;
  const active = scope.activeClaim === n;
  const open = () => scope.focusClaim(n);
  const hint =
    claim.verdict === "unsupported"
      ? "Not supported by sources — click to inspect"
      : claim.verdict === "partial"
        ? "Partly supported — click to check context"
        : "Couldn't verify automatically — click for details";
  const label = VERDICT_LABELS[claim.verdict] ?? "Needs a look";
  return (
    <mark
      className={cn("verif-claim-mark", active && "is-active-claim")}
      data-claim-n={n}
      data-verdict={claim.verdict}
      role={isFirst ? "button" : undefined}
      tabIndex={isFirst ? 0 : undefined}
      aria-label={isFirst ? `${label} claim ${n}: ${hint}` : undefined}
      title={`${label}: ${hint}`}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
      onKeyDown={
        isFirst
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                open();
              }
            }
          : undefined
      }
    >
      {children}
    </mark>
  );
}

export function VerifiedClaimSpan({
  n,
  isFirst = true,
  children,
}: {
  n: number;
  isFirst?: boolean;
  children: ReactNode;
}) {
  const scope = useContext(VerificationScopeContext);
  const span = scope?.spans.find((c) => c.n === n && c.passes && !c.waiting);
  if (!scope || !span) return <>{children}</>;
  const active = scope.activeClaim === n;
  const open = () => scope.focusClaim(n);
  const title =
    span.verdict === "calculated" || span.has_calc
      ? "Calculated from verified inputs — click to see formula & sources"
      : "Verified against source — click to inspect";
  return (
    <span
      className={cn("verif-claim-pass", scope.isInspecting && "is-inspecting", active && "is-active-claim")}
      data-claim-n={n}
      data-verdict={span.verdict}
      role={isFirst ? "button" : undefined}
      tabIndex={isFirst ? 0 : undefined}
      aria-label={isFirst ? `Verified claim ${n}: ${title}` : undefined}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
      onKeyDown={
        isFirst
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                open();
              }
            }
          : undefined
      }
    >
      {children}
    </span>
  );
}

export function useClaimRanges(content: string): ClaimRange[] {
  const scope = useContext(VerificationScopeContext);
  const spans = scope && scope.text === content ? scope.spans : null;
  return useMemo(() => (spans ? claimRanges(content, spans) : []), [content, spans]);
}
