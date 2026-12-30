import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { Message } from "@/lib/api";
import type { CitationIndex } from "@/lib/citations";
import { useFeature } from "@/lib/feature-flags";
import { claimRanges, type ClaimRange } from "@/lib/text-marks";
import { useSpace } from "@/lib/space-context";
import { cn } from "@/lib/utils";
import {
  useAnswerVerification,
  VERDICT_LABELS,
  type AnswerVerification,
  type ClaimSpan,
  type FlaggedClaim,
} from "@/lib/verification";
import {
  useProofActions,
  useProofActive,
  type OutdatedSourceNotice,
} from "./ProofContext";

type ScopeValue = {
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
  openSources: () => void;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
};

const VerificationScopeContext = createContext<ScopeValue | null>(null);

export const useMessageVerificationScope = () => useContext(VerificationScopeContext);

/** Shares an agent answer's verification state between the rendered answer text (for click-anywhere proof marks) and the controls below it. */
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
  const [panelOpen, setPanelOpen] = useState(false);
  const [focusedClaim, setFocusedClaim] = useState<number | null>(null);

  const isInspecting = Boolean(
    activeProof && activeProof.message.message_id === message.message_id,
  );
  const activeClaim = isInspecting ? (activeProof?.focusedClaim ?? null) : focusedClaim;

  const focusClaim = useCallback(
    (n: number | null) => {
      if (proofActions) {
        proofActions.openProof({
          message,
          tab: "proof",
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

  const openSources = useCallback(() => {
    if (proofActions) {
      proofActions.openProof({
        message,
        tab: "sources",
        citations,
        outdatedFiles,
      });
    }
  }, [proofActions, message, citations, outdatedFiles]);

  const flagged = useMemo(
    () => (canVerification && state?.status === "done" ? (state.flagged ?? []) : []),
    [canVerification, state],
  );

  const spans = useMemo<ClaimSpan[]>(() => {
    if (!canVerification || !state) return [];
    if (state.status !== "done" && state.status !== "checking") return [];
    if (state.spans && state.spans.length > 0) {
      // While checking, only highlight already-settled passing spans (avoid premature failure marks while checker runs).
      return state.status === "checking"
        ? state.spans.filter((s) => s.passes && !s.waiting)
        : state.spans;
    }
    // Backwards-compatible fallback when only `flagged` is populated (e.g. legacy payloads / unit tests).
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
      openSources,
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
      openSources,
      refreshFull,
      startCheck,
      updateLocal,
    ],
  );

  return (
    <VerificationScopeContext.Provider value={value}>
      {children}
    </VerificationScopeContext.Provider>
  );
}

// ---------------------------------------------------------------- marks in the answer's text

/** A flagged claim in the answer: visually distinct by risk (contradiction vs nuance vs unchecked). */
export function ClaimMark({ n, isFirst = true, children }: { n: number; isFirst?: boolean; children: ReactNode }) {
  const scope = useContext(VerificationScopeContext);
  const claim =
    scope?.flagged.find((c) => c.n === n) ??
    scope?.spans.find((c) => c.n === n && !c.passes && !c.waiting);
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

/** A verified or calculated claim in the answer: quiet at rest, clickable to jump straight to source proof & math trail. */
export function VerifiedClaimSpan({ n, isFirst = true, children }: { n: number; isFirst?: boolean; children: ReactNode }) {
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
      className={cn(
        "verif-claim-pass",
        scope.isInspecting && "is-inspecting",
        active && "is-active-claim",
      )}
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

/** Where the checked claims are in ``content``, or nothing when this isn't the text that was checked (its reasoning, say). */
export function useClaimRanges(content: string): ClaimRange[] {
  const scope = useContext(VerificationScopeContext);
  const spans = scope && scope.text === content ? scope.spans : null;
  return useMemo(() => (spans ? claimRanges(content, spans) : []), [content, spans]);
}
