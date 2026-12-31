import type { LiveHandle } from "@/lib/api";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useRef } from "react";
import { useUnreadMarks } from "./useUnreadMarks";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { usePanelState } from "./usePanelState";
import { useRoomLoading } from "./useRoomLoading";
import { useRoomSession } from "./useRoomSession";
import { useRoomState } from "./useRoomState";

type UseRoomPanelClosingOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
  onArtifactRouteChange:
    | ((
        artifactId: string | undefined,
        page?: number | null,
        highlight?: string | null,
        opts?: { confirmed?: boolean },
      ) => void)
    | undefined;
  focusMessageIdRef: RefObject<string | undefined>;
  marks: ReturnType<typeof useUnreadMarks>;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  clearAllPendingSendRefreshes: () => void;
  panels: ReturnType<typeof usePanelState>;
  liveRef: RefObject<LiveHandle | null>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  setLiveReviewTick: Dispatch<SetStateAction<number>>;
  setLiveMessageTick: Dispatch<SetStateAction<number>>;
};

export function useRoomPanelClosing({
  spaceId,
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  me,
  onArtifactRouteChange,
  focusMessageIdRef,
  marks,
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  clearAllPendingSendRefreshes,
  panels,
  liveRef,
  setHighlightedMessageId,
  scrollToBottom,
  roomLoading,
  setLiveReviewTick,
  setLiveMessageTick,
}: UseRoomPanelClosingOptions) {
  const { setThreadRoot, setCitationTarget, setProofTarget, returnThreadRef, proofReturnFocusRef } = panels;
  const { activeArtifact, setActiveArtifact } = roomLoading;

  const returnToThread = useCallback(() => {
    const thread = returnThreadRef.current;
    returnThreadRef.current = null;
    if (thread) setThreadRoot(thread);
  }, []);
  const closeArtifact = () => {
    setActiveArtifact(null);
    onArtifactRouteChange?.(undefined, undefined, undefined, { confirmed: true });
  };
  const activeArtifactRef = useRef(activeArtifact);
  activeArtifactRef.current = activeArtifact;
  const initialArtifactIdRef = useRef(initialArtifactId);
  initialArtifactIdRef.current = initialArtifactId;
  const closeArtifactRef = useRef(closeArtifact);
  closeArtifactRef.current = closeArtifact;
  const closeProof = useCallback(() => {
    setProofTarget(null);
    const prev = proofReturnFocusRef.current;
    proofReturnFocusRef.current = null;
    if (prev && prev.isConnected) {
      window.requestAnimationFrame(() => prev.focus({ preventScroll: true }));
    }
  }, []);
  const closeCitation = useCallback(() => {
    setCitationTarget(null);
    returnToThread();
  }, [returnToThread]);
  useRoomSession({
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    focusMessageIdRef,
    marks,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    clearAllPendingSendRefreshes,
    panels,
    liveRef,
    setHighlightedMessageId,
    scrollToBottom,
    roomLoading,
    setLiveReviewTick,
    setLiveMessageTick,
    activeArtifactRef,
    closeArtifactRef,
  });
  return {
    returnToThread,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    closeCitation,
  };
}
