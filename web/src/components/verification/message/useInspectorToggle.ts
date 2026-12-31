import type { Message } from "@/lib/api";
import type { AnswerVerification } from "@/lib/verification/verification-types";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import type { ScopeValue } from "../highlight/ClaimHighlightContext";
import type { ProofInspectorApi } from "../proof/ProofContext";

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
export function useInspectorToggle({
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
