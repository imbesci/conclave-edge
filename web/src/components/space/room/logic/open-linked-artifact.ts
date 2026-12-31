import type { Message } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction } from "react";
import { usePanelState } from "../hooks/usePanelState";

type OpenLinkedArtifactOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  panels: ReturnType<typeof usePanelState>;
};

export function openLinkedArtifact({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  setActiveArtifact,
  setShareMessage,
  panels,
}: OpenLinkedArtifactOptions) {
  const {
    setThreadRoot,
    setCitationTarget,
    setProofTarget,
    setLineageReq,
    setRenaming,
    setDivergeMessage,
    setDivergePrompt,
    setDivergeName,
    setInviteOpen,
    setDiffReq,
  } = panels;

  const urlParams = new URLSearchParams(window.location.search);
  setActiveArtifact(
    initialArtifactId
      ? {
          id: initialArtifactId,
          page: initialArtifactPage ?? null,
          highlight: initialArtifactHighlight ?? null,
          commentId: initialArtifactCommentId ?? urlParams.get("comment"),
          reviewId: initialArtifactReviewId ?? urlParams.get("review"),
        }
      : null,
  );
  setCitationTarget(null);
  setProofTarget(null);
  setShareMessage(null);
  setThreadRoot(null);
  setDivergeMessage(null);
  setDivergePrompt("");
  setDivergeName("");
  setInviteOpen(false);
  setDiffReq(null);
  setLineageReq(null);
  setRenaming(false);
}
