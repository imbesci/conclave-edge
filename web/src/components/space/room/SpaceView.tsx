import { forwardRef, useEffect, useMemo, useRef, useState } from "react";

import { useFeature } from "@/lib/account/feature-flags";
import { SpaceContext } from "@/lib/rooms/space-context";
import { getCachedSpace, type ModelsCatalog, type Skill, type Space } from "@/lib/api";
import { type RoomUnread } from "@/lib/notifications/notification-types";
import "../../search/search.css";

import { ClosedBar } from "./ClosedBar";
import { ProofActionsContext, ProofActiveContext } from "../../verification/proof/ProofContext";
import type { SpaceViewHandle } from "./room-types";
import { STARTERS } from "./room-constants";
import { useRoomActions } from "./hooks/useRoomActions";
import { useTabVisible } from "./hooks/useTabVisible";
import { useModelPreference } from "./hooks/useModelPreference";
import { useRoomLoading } from "./hooks/useRoomLoading";
import { useThreadReadMarks } from "./hooks/useThreadReadMarks";
import { useOpenQuestions } from "./hooks/useOpenQuestions";
import { useTaskStreams } from "./hooks/useTaskStreams";
import { RoomHeader } from "./RoomHeader";
import { useRoomFocus } from "./hooks/useRoomFocus";
import { RoomComposer } from "./RoomComposer";
import { useRoomState } from "./hooks/useRoomState";
import { usePagingState } from "./hooks/usePagingState";
import { useUnreadMarks } from "./hooks/useUnreadMarks";
import { useLoadingState } from "./hooks/useLoadingState";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomWindowEvents } from "./hooks/useRoomWindowEvents";
import { useRowActions } from "./hooks/useRowActions";
import { RoomFeedStage } from "./RoomFeedStage";
import { RoomSidePanel } from "./RoomSidePanel";
import { RoomDialogs } from "./RoomDialogs";
import { RoomDropZone } from "./RoomDropZone";
import { RoomFocusNotice } from "./RoomFocusNotice";
import { useOpenArtifact, type ArtifactRouteChange } from "./hooks/useOpenArtifact";
import { usePendingSendRefreshes } from "./hooks/usePendingSendRefreshes";
import { useRoomPanelClosing } from "./hooks/useRoomPanelClosing";

type SpaceViewProps = {
  spaceId: string;
  initialArtifactId?: string;
  initialArtifactPage?: number;
  initialArtifactHighlight?: string;
  initialArtifactCommentId?: string;
  initialArtifactReviewId?: string;
  focusMessageId?: string;
  focusNoteId?: string;
  pendingPrompt?: { id: number; text: string; skill?: Skill; send?: boolean } | null;
  onConsumedPrompt?: () => void;
  me: string;
  allSpaces: Space[];
  modelsCatalog?: ModelsCatalog;
  roomUnread?: RoomUnread;
  hasUnreadOtherRooms?: boolean;
  notificationCount?: number;
  unreadCap?: number;
  onOpenMobileNav?: () => void;
  onOpenNotifications?: () => void;
  onMarkRoomRead?: (spaceId: string, messageId?: string) => void;
  onMarkRoomUnread?: (spaceId: string, messageId?: string) => void;
  onToggleRoomMute?: (spaceId: string, muted: boolean) => void;
  onMarkThreadRead?: (spaceId: string, threadRootId: string) => void;
  onRefreshSpaces: () => void;
  onApprovalsChanged?: () => void;
  onSelectSpace: (spaceId: string) => void;
  onArtifactRouteChange?: ArtifactRouteChange;
  onClearFocusMessage?: () => void;
  onOpenTask: (taskId: string) => void;
  onLeftSpace: () => void;
  onAuthExpired: () => void;
  onSpaceMissing?: () => void;
};

export const SpaceView = forwardRef<SpaceViewHandle, SpaceViewProps>(function SpaceView(
  {
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    focusMessageId,
    focusNoteId,
    pendingPrompt,
    onConsumedPrompt,
    me,
    allSpaces,
    modelsCatalog,
    roomUnread,
    hasUnreadOtherRooms = false,
    notificationCount = 0,
    unreadCap = 100,
    onOpenMobileNav,
    onOpenNotifications,
    onMarkRoomRead,
    onMarkRoomUnread,
    onToggleRoomMute,
    onMarkThreadRead,
    onRefreshSpaces,
    onApprovalsChanged,
    onSelectSpace,
    onArtifactRouteChange,
    onClearFocusMessage,
    onOpenTask,
    onLeftSpace,
    onAuthExpired,
    onSpaceMissing,
  },
  ref,
) {
  const canModelPicker = useFeature("model_picker");
  const canSandboxPython = useFeature("sandbox_python");
  const canVerification = useFeature("verification");
  const focusMessageIdRef = useRef<string | undefined>(focusMessageId);
  focusMessageIdRef.current = focusMessageId;
  const marks = useUnreadMarks(roomUnread);
  const { manualUnreadRef } = marks;

  const { tabVisible, callbacksRef } = useTabVisible({
    onConsumedPrompt,
    onRefreshSpaces,
    onClearFocusMessage,
    onAuthExpired,
    onSpaceMissing,
  });
  const initialCache = focusMessageId ? undefined : getCachedSpace(spaceId);
  const room = useRoomState(initialCache);
  const {
    messages,
    setMessages,
    messagesRef,
    memories,
    space,
    spaceEpochRef,
    memoriesLoaded,
    skills,
    typing,
  } = room;

  const paging = usePagingState(initialCache);
  const { olderCursor, newerCursor, newerCursorRef } = paging;

  const loading = useLoadingState(initialCache);
  const { sendFallbackTimersRef, lastSpaceIdRef, loadingSpace, loadError, spaceFetchSeqRef } = loading;

  const { cancelPendingSendRefresh, clearAllPendingSendRefreshes } =
    usePendingSendRefreshes(sendFallbackTimersRef);

  const panels = usePanelState();
  const {
    setAsideTab,
    threadRoot,
    setThreadRoot,
    focusNotice,
    setFocusNotice,
    citationTarget,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    artifactFull,
  } = panels;

  useEffect(() => {
    setAsideTab("overview");
  }, [spaceId]);

  useEffect(() => {
    spaceEpochRef.current = space?.current_epoch ?? null;
  }, [space?.current_epoch]);
  const modelPreference = useModelPreference({
    spaceId,
    pendingPrompt,
    me,
    modelsCatalog,
    ref,
    callbacksRef,
  });
  const {
    modelPref,
    composerRef,
    liveRef,
    setHighlightedMessageId,
    flashHighlight,
    feedListRef,
    scrollToBottom,
  } = modelPreference;

  const roomLoading = useRoomLoading({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    panels,
    flashHighlight,
    feedListRef,
  });
  const {
    activeArtifact,
    setActiveArtifact,
    shareMessage,
    setShareMessage,
    refreshSpaceData,
    handledFocusRef,
  } = roomLoading;
  const { markThreadSeen, isThreadUnread } = useThreadReadMarks(spaceId, me, onMarkThreadRead, threadRoot);

  const [liveReviewTick, setLiveReviewTick] = useState(0);
  const [liveMessageTick, setLiveMessageTick] = useState(0);

  const roomPanelClosing = useRoomPanelClosing({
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
  });
  const { closeArtifact, activeArtifactRef, initialArtifactIdRef, closeArtifactRef, closeProof } =
    roomPanelClosing;
  const { openQuestions, firstUnreadMessageId } = useOpenQuestions({
    spaceId,
    me,
    roomUnread,
    onMarkRoomRead,
    tabVisible,
    messages,
    olderCursor,
    newerCursor,
    space,
    marks,
  });
  const roomFocus = useRoomFocus({
    spaceId,
    focusMessageId,
    focusNoteId,
    callbacksRef,
    setMessages,
    messagesRef,
    paging,
    flashHighlight,
    feedListRef,
    lastSpaceIdRef,
    setActiveArtifact,
    panels,
    setShareMessage,
    handledFocusRef,
    markThreadSeen,
  });
  const { mobileAsideOpen, setMobileAsideOpen } = roomFocus;
  const openArtifact = useOpenArtifact({ panels, roomLoading, setMobileAsideOpen, onArtifactRouteChange });
  const focusNoteMissing =
    Boolean(focusNoteId) && memoriesLoaded && !memories.some((m) => m.memory_id === focusNoteId);
  useEffect(() => {
    if (focusNoteMissing) setFocusNotice("That pinned note is not available.");
  }, [spaceId, focusNoteId, focusNoteMissing]);
  useRoomWindowEvents({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    panels,
    composerRef,
    roomLoading,
    roomPanelClosing,
    mobileAsideOpen,
    setMobileAsideOpen,
  });
  const taskStreams = useTaskStreams({ room, threadRoot });
  const { mainStreams, liveThreadRoot, pinnedByMessageId } = taskStreams;
  const roomActions = useRoomActions({
    spaceId,
    pendingPrompt,
    me,
    onRefreshSpaces,
    onSelectSpace,
    onLeftSpace,
    canModelPicker,
    canSandboxPython,
    canVerification,
    callbacksRef,
    room,
    newerCursorRef,
    lastSpaceIdRef,
    spaceFetchSeqRef,
    panels,
    modelPref,
    liveRef,
    scrollToBottom,
    roomLoading,
    activeArtifactRef,
    closeArtifactRef,
    mainStreams,
    pinnedByMessageId,
  });
  const { roomMessaging, openDiverge, submitDiverge, closed, roomContext, roomLifecycle } = roomActions;
  const { closing, reopenRoom } = roomLifecycle;

  const rowActions = useRowActions({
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
  });
  const { proofActionsApi, liveProofTarget, openCitation } = rowActions;
  const stablePeople = useMemo(() => space?.people ?? [], [space?.people]);
  const mainTyping = useMemo(() => typing.filter((p) => !p.thread_root_id), [typing]);
  const threadTyping = useMemo(
    () => (liveThreadRoot ? typing.filter((p) => p.thread_root_id === liveThreadRoot.message_id) : []),
    [typing, liveThreadRoot],
  );
  const starters = STARTERS[space?.kind ?? "personal"];
  const enabledSkills = skills.filter((s) => s.enabled).slice(0, 5);
  const hasCustomRightDrawer = Boolean(
    proofTarget || citationTarget || activeArtifact || shareMessage || threadRoot,
  );
  const feedRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  return (
    <SpaceContext value={roomContext}>
      <ProofActionsContext value={proofActionsApi}>
        <ProofActiveContext value={liveProofTarget}>
          <RoomDropZone closed={closed} onFiles={(files) => composerRef.current?.stageFiles(files)}>
            <main className="space-main drop-host" inert={artifactFull || undefined}>
              <RoomHeader
                spaceId={spaceId}
                me={me}
                roomUnread={roomUnread}
                hasUnreadOtherRooms={hasUnreadOtherRooms}
                notificationCount={notificationCount}
                unreadCap={unreadCap}
                onOpenMobileNav={onOpenMobileNav}
                onOpenNotifications={onOpenNotifications}
                onMarkRoomUnread={onMarkRoomUnread}
                onToggleRoomMute={onToggleRoomMute}
                onOpenTask={onOpenTask}
                manualUnreadRef={manualUnreadRef}
                room={room}
                loadingSpace={loadingSpace}
                panels={panels}
                activeArtifact={activeArtifact}
                setShareMessage={setShareMessage}
                closeArtifact={closeArtifact}
                roomFocus={roomFocus}
                mainStreams={mainStreams}
                roomActions={roomActions}
                hasCustomRightDrawer={hasCustomRightDrawer}
              />

              {focusNotice && <RoomFocusNotice notice={focusNotice} onDismiss={() => setFocusNotice(null)} />}

              <RoomFeedStage
                spaceId={spaceId}
                me={me}
                modelsCatalog={modelsCatalog}
                onOpenTask={onOpenTask}
                room={room}
                paging={paging}
                loadingSpace={loadingSpace}
                loadError={loadError}
                modelPreference={modelPreference}
                scrollToBottom={scrollToBottom}
                roomLoading={roomLoading}
                isThreadUnread={isThreadUnread}
                firstUnreadMessageId={firstUnreadMessageId}
                taskStreams={taskStreams}
                roomMessaging={roomMessaging}
                closed={closed}
                rowActions={rowActions}
                stablePeople={stablePeople}
                mainTyping={mainTyping}
                starters={starters}
                enabledSkills={enabledSkills}
                feedRef={feedRef}
                following={following}
                setFollowing={setFollowing}
              />

              {space && closed ? (
                <ClosedBar space={space} busy={closing} onReopen={() => void reopenRoom()} />
              ) : (
                <RoomComposer
                  spaceId={spaceId}
                  me={me}
                  modelsCatalog={modelsCatalog}
                  room={room}
                  modelPreference={modelPreference}
                  lastSpaceIdRef={lastSpaceIdRef}
                  roomActions={roomActions}
                />
              )}
            </main>

            {(mobileAsideOpen ||
              Boolean(proofTarget || citationTarget || shareMessage || liveThreadRoot)) && (
              <div
                className="mobile-nav-scrim show-mobile-only"
                aria-hidden="true"
                onClick={() => {
                  setMobileAsideOpen(false);
                  setProofTarget(null);
                  setCitationTarget(null);
                  setShareMessage(null);
                  setThreadRoot(null);
                }}
              />
            )}

            <RoomSidePanel
              spaceId={spaceId}
              me={me}
              allSpaces={allSpaces}
              modelsCatalog={modelsCatalog}
              focusNoteId={focusNoteId}
              onRefreshSpaces={onRefreshSpaces}
              onApprovalsChanged={onApprovalsChanged}
              onOpenTask={onOpenTask}
              room={room}
              panels={panels}
              modelPreference={modelPreference}
              roomLoading={roomLoading}
              roomPanelClosing={roomPanelClosing}
              roomFocus={roomFocus}
              roomActions={roomActions}
              rowActions={rowActions}
              taskStreams={taskStreams}
              lastSpaceIdRef={lastSpaceIdRef}
              openArtifact={openArtifact}
              markThreadSeen={markThreadSeen}
              openQuestions={openQuestions}
              threadTyping={threadTyping}
              liveReviewTick={liveReviewTick}
              liveMessageTick={liveMessageTick}
            />

            <RoomDialogs
              space={space}
              panels={panels}
              submitDiverge={submitDiverge}
              onInvited={() => {
                void refreshSpaceData(spaceId);
                onRefreshSpaces();
              }}
              openArtifact={openArtifact}
              openCitation={openCitation}
            />
          </RoomDropZone>
        </ProofActiveContext>
      </ProofActionsContext>
    </SpaceContext>
  );
});
