import {
  api,
  getCacheEpoch,
  invalidateArtifactDetail,
  live,
  type LiveHandle,
  type LiveUpdate,
  type StreamEvent,
} from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useEffect } from "react";
import { useUnreadMarks } from "./useUnreadMarks";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { usePanelState } from "./usePanelState";
import { useRoomLoading } from "./useRoomLoading";
import { useRoomState } from "./useRoomState";
import { clearRecentRoomTask } from "@/lib/rooms/pending-sends/room-sends";
import { clearRevokedRoom } from "../logic/clear-revoked-room";
import { openLinkedArtifact } from "../logic/open-linked-artifact";
import { showCachedRoom } from "../logic/show-cached-room";
import { applyRoomUpdate } from "../logic/apply-room-update";
import { applySpaceEvent } from "../logic/apply-space-event";
import { reduceStreamEvent } from "../logic/reduce-stream-event";
import { mergeIncrementalMessages, mergeIncomingMessages, clearAnsweredStreams } from "../room-helpers";

export type UseRoomSessionOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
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
  closeArtifactRef: RefObject<() => void>;
};
export function useRoomSession({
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
}: UseRoomSessionOptions) {
  const {
    refreshTasks,
    setActiveArtifact,
    setShareMessage,
    loadSpaceInitial,
    refreshSpaceData,
    handledFocusRef,
  } = roomLoading;

  const { setMessages, messagesRef, setStreams, setSpace, spaceEpochRef } = room;
  const { olderCursorRef, newerCursorRef, setPendingLiveCount } = paging;
  const { lastSpaceIdRef, spaceFetchSeqRef, probeTimesRef } = loading;

  useEffect(() => {
    const initialFocus = showCachedRoom({
      spaceId,
      focusMessageIdRef,
      setHighlightedMessageId,
      handledFocusRef,
      marks,
      room,
      paging,
      loading,
      panels,
    });
    openLinkedArtifact({
      initialArtifactId,
      initialArtifactPage,
      initialArtifactHighlight,
      initialArtifactCommentId,
      initialArtifactReviewId,
      setActiveArtifact,
      setShareMessage,
      panels,
    });

    void loadSpaceInitial(spaceId, initialFocus);

    let firstBatchSeen = false;
    const liveIds = new Set<string>();
    let reconnectSyncing = false;
    let skippedReconnectSnap = false;
    let sawLiveDuringReconnect = false;
    const heardOf = new Set<string>();
    let forgetEnded: number | undefined;
    let streamRaf: number | undefined;
    let streamTimer: number | undefined;
    let pendingStreamEvents: StreamEvent[] = [];
    let lastStreamFlushAt = 0;
    let lastStreamKind: string | null = null;
    const seenStreamTasks = new Set<string>();

    const cancelPendingStreams = () => {
      if (streamRaf !== undefined) {
        window.cancelAnimationFrame(streamRaf);
        streamRaf = undefined;
      }
      if (streamTimer !== undefined) {
        window.clearTimeout(streamTimer);
        streamTimer = undefined;
      }
      pendingStreamEvents = [];
      lastStreamKind = null;
      seenStreamTasks.clear();
    };

    const flushPendingStreams = () => {
      if (streamRaf !== undefined) {
        window.cancelAnimationFrame(streamRaf);
        streamRaf = undefined;
      }
      if (streamTimer !== undefined) {
        window.clearTimeout(streamTimer);
        streamTimer = undefined;
      }
      if (pendingStreamEvents.length === 0) return;
      const batch = pendingStreamEvents;
      pendingStreamEvents = [];
      lastStreamFlushAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      setStreams((prev) => {
        let next = prev;
        for (const ev of batch) next = reduceStreamEvent(next, ev);
        return next;
      });
      if (newerCursorRef.current === null) scrollToBottom();
    };

    const handle = live(spaceId, (u: LiveUpdate) => {
      if (lastSpaceIdRef.current !== spaceId) return;
      const ep = getCacheEpoch();
      if (u.closedCode === 4401) {
        const now = Date.now();
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10000);
        if (probeTimesRef.current.length >= 2) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        probeTimesRef.current.push(now);
        void api
          .me()
          .then(() => {
            if (lastSpaceIdRef.current === spaceId) handle.reconnect();
          })
          .catch(() => callbacksRef.current.onAuthExpired());
        return;
      }
      const clearRevokedSpace = () => {
        cancelPendingStreams();
        window.clearTimeout(forgetEnded);
        clearRevokedRoom({
          spaceId,
          setActiveArtifact,
          setShareMessage,
          room,
          panels,
        });
        callbacksRef.current.onSpaceMissing?.();
      };
      if (u.closedCode === 4403 || u.closedCode === 4404) {
        clearRevokedSpace();
        return;
      }
      if (u.reconnected) {
        cancelPendingStreams();
        heardOf.clear();
        window.clearTimeout(forgetEnded);
        reconnectSyncing = true;
        skippedReconnectSnap = false;
        sawLiveDuringReconnect = false;
        void refreshSpaceData(spaceId).finally(() => {
          reconnectSyncing = false;
          if (lastSpaceIdRef.current !== spaceId) return;
          forgetEnded = window.setTimeout(
            () =>
              setStreams((prev) =>
                Object.fromEntries(Object.entries(prev).filter(([id]) => heardOf.has(id))),
              ),
            1000,
          );
          if (sawLiveDuringReconnect && lastSpaceIdRef.current === spaceId) {
            sawLiveDuringReconnect = false;
            void refreshSpaceData(spaceId);
          }
        });
        return;
      }
      if (u.messages && u.messages.length > 0) {
        flushPendingStreams();
        for (const m of u.messages) {
          if (m.task_id) cancelPendingSendRefresh(m.task_id);
        }
        setLiveMessageTick((n) => n + 1);
        const arrived = firstBatchSeen ? u.messages.filter((m) => !liveIds.has(m.message_id)) : [];
        firstBatchSeen = true;
        for (const m of u.messages) liveIds.add(m.message_id);
        if (reconnectSyncing) {
          if (!skippedReconnectSnap) {
            skippedReconnectSnap = true;
          } else {
            sawLiveDuringReconnect = true;
          }
        } else if (newerCursorRef.current !== null) {
          if (arrived.length > 0) setPendingLiveCount((c) => c + arrived.length);
          setMessages((prev) => {
            const byId = new Set(prev.map((m) => m.message_id));
            const overlapping = u.messages!.filter((m) => byId.has(m.message_id));
            return overlapping.length > 0 ? mergeIncrementalMessages(prev, overlapping) : prev;
          });
        } else {
          mergeIncomingMessages({
            spaceId,
            messagesRef,
            setMessages,
            olderCursorRef,
            scrollToBottom,
            refreshSpaceData,
            u,
            ep,
          });
        }
        clearAnsweredStreams({ spaceId, me, callbacksRef, setStreams, refreshTasks, u });
      }
      applyRoomUpdate({
        spaceId,
        me,
        callbacksRef,
        activeArtifactRef,
        closeArtifactRef,
        room,
        u,
        ep,
      });
      if (u.stream) {
        const ev = u.stream;
        heardOf.add(ev.task_id);
        cancelPendingSendRefresh(ev.task_id);
        const isThrottleableDelta = ev.kind === "token" || ev.kind === "thinking" || ev.kind === "writing";
        const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
        const isFirstForTask = !seenStreamTasks.has(ev.task_id);
        seenStreamTasks.add(ev.task_id);
        const phaseChanged = ev.kind !== lastStreamKind;
        lastStreamKind = ev.kind ?? null;
        pendingStreamEvents.push(ev);
        if (!isThrottleableDelta || isFirstForTask || phaseChanged || nowMs - lastStreamFlushAt >= 16) {
          flushPendingStreams();
        } else {
          if (streamRaf === undefined) {
            streamRaf = window.requestAnimationFrame(flushPendingStreams);
          }
          if (streamTimer === undefined) {
            streamTimer = window.setTimeout(flushPendingStreams, 100);
          }
        }
        if (ev.kind === "clear") {
          seenStreamTasks.delete(ev.task_id);
          setLiveMessageTick((n) => n + 1);
          clearRecentRoomTask(me, spaceId, ev.task_id);
          refreshTasks(spaceId);
        }
      }
      if (u.event === "comment" || u.event === "review") {
        invalidateArtifactDetail();
        setLiveReviewTick((n) => n + 1);
      }
      if (u.space_event?.kind === "question") {
        setLiveMessageTick((n) => n + 1);
        refreshTasks(spaceId);
        callbacksRef.current.onRefreshSpaces();
      }
      applySpaceEvent({
        spaceId,
        callbacksRef,
        spaceEpochRef,
        setSpace,
        lastSpaceIdRef,
        spaceFetchSeqRef,
        u,
        ep,
        clearRevokedSpace,
      });
    });

    liveRef.current = handle;
    return () => {
      cancelPendingStreams();
      window.clearTimeout(forgetEnded);
      clearAllPendingSendRefreshes();
      handle.close();
      if (liveRef.current === handle) liveRef.current = null;
    };
  }, [spaceId, me, loadSpaceInitial, refreshSpaceData, scrollToBottom]);
}
