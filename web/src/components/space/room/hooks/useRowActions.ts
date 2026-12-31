import { type Message, api } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useCallback } from "react";
import { useEvidenceOpening } from "./useEvidenceOpening";
import { usePanelState } from "./usePanelState";
import { useRoomMessaging } from "./useRoomMessaging";
import { useRoomState } from "./useRoomState";

type UseRowActionsOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  closeArtifact: () => void;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  initialArtifactIdRef: RefObject<string | undefined>;
  closeArtifactRef: RefObject<() => void>;
  closeProof: () => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  openDiverge: (m: Message) => void;
};

export function useRowActions({
  spaceId,
  initialArtifactId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  room,
  lastSpaceIdRef,
  panels,
  activeArtifact,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  closeArtifact,
  activeArtifactRef,
  initialArtifactIdRef,
  closeArtifactRef,
  closeProof,
  setMobileAsideOpen,
  roomMessaging,
  openDiverge,
}: UseRowActionsOptions) {
  const { setApprovals } = room;
  const { setLineageReq, proofActionsApi, liveProofTarget, openCitation, rowActionRef } = useEvidenceOpening({
    spaceId,
    initialArtifactId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    lastSpaceIdRef,
    panels,
    activeArtifact,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    setMobileAsideOpen,
    roomMessaging,
    openDiverge,
    room,
  });
  const stableInspectCitation = useCallback((t: CitationTarget) => rowActionRef.current.openCitation(t), []);
  const stableOpenArtifact = useCallback((id: string) => rowActionRef.current.openArtifact(id), []);
  const stableOpenThread = useCallback((m: Message) => rowActionRef.current.openThread(m), []);
  const stableOpenTask = useCallback((tid: string) => rowActionRef.current.onOpenTask(tid), []);
  const stableCancelTask = useCallback((tid: string) => void rowActionRef.current.handleCancelTask(tid), []);
  const stablePin = useCallback((m: Message) => void rowActionRef.current.handlePinMessage(m), []);
  const stableUnpin = useCallback((memId: string) => void rowActionRef.current.handleUnpinMemory(memId), []);
  const stableShare = useCallback((m: Message) => rowActionRef.current.openShare(m), []);
  const stableDiverge = useCallback((m: Message) => rowActionRef.current.openDiverge(m), []);
  const stableLineage = useCallback((m: Message) => setLineageReq({ messageId: m.message_id }), []);
  const stableApprovalDecided = useCallback(() => {
    const sid = rowActionRef.current.spaceId;
    void api.approvals().then((a) => {
      if (lastSpaceIdRef.current !== sid) return;
      setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
    });
    (rowActionRef.current.onApprovalsChanged ?? rowActionRef.current.onRefreshSpaces)();
  }, []);
  const stableQuestionAnswered = useCallback(() => {
    (rowActionRef.current.onApprovalsChanged ?? rowActionRef.current.onRefreshSpaces)();
  }, []);
  const stableRerun = useCallback((m: Message) => void rowActionRef.current.handleRerun(m), []);
  return {
    proofActionsApi,
    liveProofTarget,
    openCitation,
    stableInspectCitation,
    stableOpenArtifact,
    stableOpenThread,
    stableOpenTask,
    stableCancelTask,
    stablePin,
    stableUnpin,
    stableShare,
    stableDiverge,
    stableLineage,
    stableApprovalDecided,
    stableQuestionAnswered,
    stableRerun,
  };
}
