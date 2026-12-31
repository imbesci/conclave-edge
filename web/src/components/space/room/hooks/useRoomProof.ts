import { computeOutdatedSources, type ProofTarget } from "@/components/verification/proof/ProofContext";
import type { Artifact, Message } from "@/lib/api";
import { indexCitations } from "@/lib/citations/citation-index";
import { type Dispatch, type SetStateAction, useMemo } from "react";

type UseRoomProofOptions = {
  messages: Message[];
  files: Artifact[];
  proofTarget: ProofTarget | null;
  setProofTarget: Dispatch<SetStateAction<ProofTarget | null>>;
  closeProof: () => void;
  openProof: (next: ProofTarget) => void;
};
export function useRoomProof({
  messages,
  files,
  proofTarget,
  setProofTarget,
  closeProof,
  openProof,
}: UseRoomProofOptions) {
  const proofActionsApi = useMemo(
    () => ({
      openProof,
      closeProof,
      selectProofClaim: (n: number | null) =>
        setProofTarget((prev) => (prev ? { ...prev, focusedClaim: n } : null)),
    }),
    [openProof, closeProof],
  );
  const liveProofTarget = useMemo<ProofTarget | null>(() => {
    if (!proofTarget) return null;
    const liveMsg =
      messages.find((m) => m.message_id === proofTarget.message.message_id) ?? proofTarget.message;
    const liveText = String(liveMsg.body?.text ?? "");
    const liveSources = Array.isArray(liveMsg.body?.sources) ? liveMsg.body.sources : [];
    const liveCitations = indexCitations(liveText, liveSources, files);
    const liveOutdated = computeOutdatedSources(liveCitations, files, liveMsg.created_at);
    return {
      ...proofTarget,
      message: liveMsg,
      citations: liveCitations,
      outdatedFiles: liveOutdated,
    };
  }, [proofTarget, messages, files]);
  return { proofActionsApi, liveProofTarget };
}
