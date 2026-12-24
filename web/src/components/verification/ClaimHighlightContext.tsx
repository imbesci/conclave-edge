import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { Message } from "@/lib/api";
import { claimRanges, type ClaimRange } from "@/lib/claim-marks";
import { useSpace } from "@/lib/space-context";
import {
  useAnswerVerification,
  VERDICT_LABELS,
  type AnswerVerification,
  type FlaggedClaim,
} from "@/lib/verification";

type ScopeValue = {
  messageId: string;
  text: string;
  state: AnswerVerification | undefined;
  flagged: FlaggedClaim[];
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  focusedClaim: number | null;
  focusClaim: (n: number) => void;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
};

const VerificationScopeContext = createContext<ScopeValue | null>(null);

export const useMessageVerificationScope = () => useContext(VerificationScopeContext);

/** Shares an agent answer's verification state between the rendered answer text (for marking unsupported claims) and the slot below it. */
export function MessageVerificationScope({
  message,
  children,
}: {
  message: Message;
  children: ReactNode;
}) {
  const { spaceId } = useSpace();
  const contentKey = String(message.body?.text ?? "");
  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    spaceId,
    message.message_id,
    contentKey,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [focusedClaim, setFocusedClaim] = useState<number | null>(null);

  const focusClaim = useCallback(
    (n: number) => {
      setFocusedClaim(n);
      setPanelOpen(true);
      if (!state?.claims) {
        void refreshFull().catch(() => undefined);
      }
    },
    [state?.claims, refreshFull],
  );

  const flagged = useMemo(
    () => (state?.status === "done" ? (state.flagged ?? []) : []),
    [state],
  );

  const value = useMemo<ScopeValue>(
    () => ({
      messageId: message.message_id,
      text: contentKey,
      state,
      flagged,
      panelOpen,
      setPanelOpen,
      focusedClaim,
      focusClaim,
      refreshFull,
      startCheck,
      updateLocal,
    }),
    [
      message.message_id,
      contentKey,
      state,
      flagged,
      panelOpen,
      focusedClaim,
      focusClaim,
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

/** An unsupported claim in the answer: click it to see what the check found. */
export function ClaimMark({ n, children }: { n: number; children: ReactNode }) {
  const scope = useContext(VerificationScopeContext);
  const claim = scope?.flagged.find((c) => c.n === n);
  if (!scope || !claim) return <>{children}</>;
  const open = () => scope.focusClaim(n);
  return (
    <mark
      className="verif-claim-mark"
      data-claim-n={n}
      data-verdict={claim.verdict}
      role="button"
      tabIndex={0}
      title={`${VERDICT_LABELS[claim.verdict] ?? "Needs a look"} — click to inspect claim #${n}`}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          open();
        }
      }}
    >
      {children}
    </mark>
  );
}

/** Where the unsupported claims are in ``content``, or nothing when this isn't the text that was checked (its reasoning, say). */
export function useClaimRanges(content: string): ClaimRange[] {
  const scope = useContext(VerificationScopeContext);
  const flagged = scope && scope.text === content ? scope.flagged : null;
  return useMemo(() => (flagged ? claimRanges(content, flagged) : []), [content, flagged]);
}
