import { clearRecentRoomTask } from "@/lib/rooms/pending-sends/room-sends";
import { api, getCacheEpoch, invalidateArtifactDetail, type LiveUpdate, type StreamEvent } from "@/lib/api";
import type { UseRoomSessionOptions } from "../hooks/useRoomSession";
import { clearAnsweredStreams, mergeIncomingMessages, mergeIncrementalMessages } from "../room-helpers";
import { applyRoomUpdate } from "./apply-room-update";
import { applySpaceEvent } from "./apply-space-event";
import { clearRevokedRoom } from "./clear-revoked-room";
import type { StreamBatches } from "./stream-batches";

export type RoomFeedState = {
  streams: StreamBatches;
  firstBatchSeen: boolean;
  liveIds: Set<string>;
  reconnectSyncing: boolean;
  skippedReconnectSnap: boolean;
  sawLiveDuringReconnect: boolean;
  heardOf: Set<string>;
  forgetEnded: number | undefined;
};
type NewMessages = NonNullable<LiveUpdate["messages"]>;

export function newRoomFeedState(streams: StreamBatches): RoomFeedState {
  return {
    streams,
    firstBatchSeen: false,
    liveIds: new Set(),
    reconnectSyncing: false,
    skippedReconnectSnap: false,
    sawLiveDuringReconnect: false,
    heardOf: new Set(),
    forgetEnded: undefined,
  };
}

function checkSignInThenReconnect(options: UseRoomSessionOptions, reconnect: () => void) {
  const { spaceId, callbacksRef, loading } = options;
  const { lastSpaceIdRef, probeTimesRef } = loading;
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
      if (lastSpaceIdRef.current === spaceId) reconnect();
    })
    .catch(() => callbacksRef.current.onAuthExpired());
}

function clearRevokedSpace(options: UseRoomSessionOptions, feed: RoomFeedState) {
  const { spaceId, callbacksRef, room, panels, roomLoading } = options;
  const { setActiveArtifact, setShareMessage } = roomLoading;
  feed.streams.cancel();
  window.clearTimeout(feed.forgetEnded);
  clearRevokedRoom({ spaceId, setActiveArtifact, setShareMessage, room, panels });
  callbacksRef.current.onSpaceMissing?.();
}

function catchUpAfterReconnect(options: UseRoomSessionOptions, feed: RoomFeedState) {
  const { spaceId, room, loading, roomLoading } = options;
  const { refreshSpaceData } = roomLoading;
  const { lastSpaceIdRef } = loading;
  feed.streams.cancel();
  feed.heardOf.clear();
  window.clearTimeout(feed.forgetEnded);
  feed.reconnectSyncing = true;
  feed.skippedReconnectSnap = false;
  feed.sawLiveDuringReconnect = false;
  void refreshSpaceData(spaceId).finally(() => {
    feed.reconnectSyncing = false;
    if (lastSpaceIdRef.current !== spaceId) return;
    feed.forgetEnded = window.setTimeout(
      () =>
        room.setStreams((prev) =>
          Object.fromEntries(Object.entries(prev).filter(([id]) => feed.heardOf.has(id))),
        ),
      1000,
    );
    if (feed.sawLiveDuringReconnect && lastSpaceIdRef.current === spaceId) {
      feed.sawLiveDuringReconnect = false;
      void refreshSpaceData(spaceId);
    }
  });
}

function countMessagesBelow(options: UseRoomSessionOptions, messages: NewMessages, arrived: number) {
  const { room, paging } = options;
  if (arrived > 0) paging.setPendingLiveCount((c) => c + arrived);
  room.setMessages((prev) => {
    const byId = new Set(prev.map((m) => m.message_id));
    const overlapping = messages.filter((m) => byId.has(m.message_id));
    return overlapping.length > 0 ? mergeIncrementalMessages(prev, overlapping) : prev;
  });
}

function takeMessages(
  options: UseRoomSessionOptions,
  feed: RoomFeedState,
  u: LiveUpdate,
  messages: NewMessages,
  ep: number,
) {
  const { spaceId, me, callbacksRef, room, paging, scrollToBottom, roomLoading } = options;
  const { refreshTasks, refreshSpaceData } = roomLoading;
  const { setMessages, messagesRef, setStreams } = room;
  const { olderCursorRef, newerCursorRef } = paging;
  feed.streams.flush();
  for (const m of messages) {
    if (m.task_id) options.cancelPendingSendRefresh(m.task_id);
  }
  options.setLiveMessageTick((n) => n + 1);
  const arrived = feed.firstBatchSeen ? messages.filter((m) => !feed.liveIds.has(m.message_id)) : [];
  feed.firstBatchSeen = true;
  for (const m of messages) feed.liveIds.add(m.message_id);
  if (feed.reconnectSyncing) {
    if (!feed.skippedReconnectSnap) feed.skippedReconnectSnap = true;
    else feed.sawLiveDuringReconnect = true;
  } else if (newerCursorRef.current !== null) {
    countMessagesBelow(options, messages, arrived.length);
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

function takeStreamEvent(options: UseRoomSessionOptions, feed: RoomFeedState, ev: StreamEvent) {
  const { spaceId, me, cancelPendingSendRefresh, setLiveMessageTick, roomLoading } = options;
  feed.heardOf.add(ev.task_id);
  cancelPendingSendRefresh(ev.task_id);
  feed.streams.add(ev);
  if (ev.kind === "clear") {
    feed.streams.forgetTask(ev.task_id);
    setLiveMessageTick((n) => n + 1);
    clearRecentRoomTask(me, spaceId, ev.task_id);
    roomLoading.refreshTasks(spaceId);
  }
}

function countOtherChanges(options: UseRoomSessionOptions, u: LiveUpdate) {
  const { spaceId, callbacksRef, setLiveReviewTick, setLiveMessageTick, roomLoading } = options;
  if (u.event === "comment" || u.event === "review") {
    invalidateArtifactDetail();
    setLiveReviewTick((n) => n + 1);
  }
  if (u.space_event?.kind === "question") {
    setLiveMessageTick((n) => n + 1);
    roomLoading.refreshTasks(spaceId);
    callbacksRef.current.onRefreshSpaces();
  }
}

export function takeLiveUpdate(
  options: UseRoomSessionOptions,
  feed: RoomFeedState,
  u: LiveUpdate,
  reconnect: () => void,
) {
  const { spaceId, me, callbacksRef, room, loading, activeArtifactRef, closeArtifactRef } = options;
  const { setSpace, spaceEpochRef } = room;
  const { lastSpaceIdRef, spaceFetchSeqRef } = loading;
  if (lastSpaceIdRef.current !== spaceId) return;
  const ep = getCacheEpoch();
  if (u.closedCode === 4401) return checkSignInThenReconnect(options, reconnect);
  if (u.closedCode === 4403 || u.closedCode === 4404) return clearRevokedSpace(options, feed);
  if (u.reconnected) return catchUpAfterReconnect(options, feed);
  if (u.messages && u.messages.length > 0) takeMessages(options, feed, u, u.messages, ep);
  applyRoomUpdate({ spaceId, me, callbacksRef, activeArtifactRef, closeArtifactRef, room, u, ep });
  if (u.stream) takeStreamEvent(options, feed, u.stream);
  countOtherChanges(options, u);
  applySpaceEvent({
    spaceId,
    callbacksRef,
    spaceEpochRef,
    setSpace,
    lastSpaceIdRef,
    spaceFetchSeqRef,
    u,
    ep,
    clearRevokedSpace: () => clearRevokedSpace(options, feed),
  });
}
