import { Hash, Lock, Upload, User, X } from "lucide-react";
import { forwardRef, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useFeature } from "@/lib/account/feature-flags";
import { SpaceContext } from "@/lib/rooms/space-context";
import { getCachedSpace, type Message, type ModelsCatalog, type Skill, type Space } from "@/lib/api";
import { type RoomUnread } from "@/lib/notifications/notification-types";
import { type ReviewAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import "../../search/search.css";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";

const LineageModal = lazy(() =>
  import("../../viewers/lineage/LineageModal").then((m) => ({ default: m.LineageModal })),
);

import { ClosedBar } from "./ClosedBar";
import { SpaceInviteModal } from "../invite/SpaceInviteModal";
import { SpaceShareDrawer } from "../sharing/SpaceShareDrawer";
import { ProofActionsContext, ProofActiveContext } from "../../verification/proof/ProofContext";
import { ProofDrawer } from "../../verification/proof/ProofDrawer";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { RoomDocumentDrawer } from "./RoomDocumentDrawer";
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
import { RoomCitationDrawer } from "./RoomCitationDrawer";
import { DivergeDialog } from "./DivergeDialog";
import { RoomDiffDrawer } from "./RoomDiffDrawer";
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
import { RoomThreadPanel } from "./RoomThreadPanel";
import { RoomAside } from "./RoomAside";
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
  onArtifactRouteChange?: (
    artifactId: string | undefined,
    page?: number | null,
    highlight?: string | null,
    opts?: { confirmed?: boolean },
  ) => void;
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

  const cancelPendingSendRefresh = useCallback((taskId: string) => {
    const t = sendFallbackTimersRef.current.get(taskId);
    if (t !== undefined) {
      window.clearTimeout(t);
      sendFallbackTimersRef.current.delete(taskId);
    }
  }, []);
  const clearAllPendingSendRefreshes = useCallback(() => {
    for (const t of sendFallbackTimersRef.current.values()) window.clearTimeout(t);
    sendFallbackTimersRef.current.clear();
  }, []);

  const panels = usePanelState();
  const {
    setAsideTab,
    threadRoot,
    setThreadRoot,
    focusNotice,
    setFocusNotice,
    setFocusThreadReplyId,
    citationTarget,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    setInviteOpen,
    diffReq,
    setDiffReq,
    artifactFull,
    returnThreadRef,
    citationSeqRef,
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

  const openArtifact = (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => {
    const nextPage = page ?? null;
    const nextHighlight = highlight ?? null;
    const nextOrd = ord ?? null;
    const sameTarget =
      Boolean(activeArtifact) &&
      activeArtifact!.id === id &&
      (activeArtifact!.page ?? null) === nextPage &&
      (activeArtifact!.highlight ?? null) === nextHighlight &&
      (activeArtifact!.ord ?? null) === nextOrd &&
      JSON.stringify(activeArtifact!.anchor ?? null) === JSON.stringify(opts?.anchor ?? null);
    if (sameTarget && !nextHighlight && !opts?.anchor) {
      if (!opts?.confirmed && !closeEvidencePanel()) return;
      return;
    }
    const show = () => {
      citationSeqRef.current++;
      closeEvidencePanel({ force: true });
      setCitationTarget(null);
      setProofTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      returnThreadRef.current = opts?.fromThread ?? null;
      setActiveArtifact((prev) => ({
        id,
        page: nextPage,
        ord: nextOrd,
        highlight: nextHighlight,
        anchor: opts?.anchor ?? null,
        jump: (prev?.jump ?? 0) + 1,
      }));
      onArtifactRouteChange?.(id, nextPage, nextHighlight, { confirmed: true });
    };
    if (opts?.confirmed) show();
    else ifDiscardable(show);
  };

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
  const {
    returnToThread,
    closeArtifact,
    activeArtifactRef,
    initialArtifactIdRef,
    closeArtifactRef,
    closeProof,
    closeCitation,
  } = roomPanelClosing;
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
  const { mobileAsideOpen, setMobileAsideOpen, asideOpen } = roomFocus;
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
  const { roomMessaging, handleCancelTask, openDiverge, submitDiverge, closed, roomContext, roomLifecycle } =
    roomActions;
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
  const kindIcon =
    space?.kind === "personal" ? (
      <User size={15} className="text-muted-foreground" />
    ) : space?.kind === "division" ? (
      <Hash size={15} className="text-muted-foreground" />
    ) : (
      <Lock size={15} className="text-muted-foreground" />
    );
  const starters = STARTERS[space?.kind ?? "personal"];
  const enabledSkills = skills.filter((s) => s.enabled).slice(0, 5);
  const hasCustomRightDrawer = Boolean(
    proofTarget || citationTarget || activeArtifact || shareMessage || threadRoot,
  );
  const [dragOver, setDragOver] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);

  return (
    <SpaceContext value={roomContext}>
      <ProofActionsContext value={proofActionsApi}>
        <ProofActiveContext value={liveProofTarget}>
          <div
            className={cn("space-shell", dragOver && "is-dragover")}
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragOver && !closed) setDragOver(true);
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                composerRef.current?.stageFiles(e.dataTransfer.files);
              }
            }}
          >
            {dragOver && (
              <div className="drop-scrim">
                <div className="drop-scrim-card">
                  <Upload size={24} className="text-blue-500" />
                  <strong>Drop files to attach &amp; index in this space</strong>
                  <span className="lbl">PDF, DOCX, XLSX, PPTX, CSV, Markdown, images</span>
                </div>
              </div>
            )}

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
                kindIcon={kindIcon}
                hasCustomRightDrawer={hasCustomRightDrawer}
              />

              {focusNotice && (
                <div className="feed-notice-bar" role="status" data-testid="conclave-focus-notice">
                  <span>{focusNotice}</span>
                  <button
                    type="button"
                    className="icon-tiny"
                    aria-label="Dismiss notice"
                    onClick={() => setFocusNotice(null)}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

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

            {liveProofTarget ? (
              <ProofDrawer
                target={liveProofTarget}
                onClose={closeProof}
                onSelectClaim={proofActionsApi.selectProofClaim}
                onOpenArtifact={(id, opts) =>
                  openArtifact(id, opts?.page ?? null, opts?.highlight ?? null, opts?.ord ?? null)
                }
              />
            ) : citationTarget ? (
              <RoomCitationDrawer
                citationTarget={citationTarget}
                panels={panels}
                openArtifact={openArtifact}
                closeCitation={closeCitation}
              />
            ) : activeArtifact ? (
              <RoomDocumentDrawer
                spaceId={spaceId}
                onRefreshSpaces={onRefreshSpaces}
                room={room}
                lastSpaceIdRef={lastSpaceIdRef}
                citationTarget={citationTarget}
                panels={panels}
                modelPref={modelPref}
                activeArtifact={activeArtifact}
                shareMessage={shareMessage}
                refreshSpaceData={refreshSpaceData}
                liveReviewTick={liveReviewTick}
                openArtifact={openArtifact}
                returnToThread={returnToThread}
                closeArtifact={closeArtifact}
                liveThreadRoot={liveThreadRoot}
              />
            ) : shareMessage ? (
              <SpaceShareDrawer
                message={shareMessage}
                currentSpaceId={spaceId}
                allSpaces={allSpaces}
                onClose={() => setShareMessage(null)}
                onShared={() => {
                  onRefreshSpaces();
                }}
              />
            ) : liveThreadRoot ? (
              <RoomThreadPanel
                spaceId={spaceId}
                me={me}
                modelsCatalog={modelsCatalog}
                onOpenTask={onOpenTask}
                room={room}
                panels={panels}
                modelPref={modelPref}
                liveRef={liveRef}
                refreshSpaceData={refreshSpaceData}
                markThreadSeen={markThreadSeen}
                liveMessageTick={liveMessageTick}
                openArtifact={openArtifact}
                taskStreams={taskStreams}
                liveThreadRoot={liveThreadRoot}
                handleCancelTask={handleCancelTask}
                closed={closed}
                rowActions={rowActions}
                threadTyping={threadTyping}
              />
            ) : space && (asideOpen || mobileAsideOpen) ? (
              <RoomAside
                spaceId={spaceId}
                focusNoteId={focusNoteId}
                onRefreshSpaces={onRefreshSpaces}
                onApprovalsChanged={onApprovalsChanged}
                onOpenTask={onOpenTask}
                room={room}
                space={space}
                lastSpaceIdRef={lastSpaceIdRef}
                panels={panels}
                modelPreference={modelPreference}
                openArtifact={openArtifact}
                openQuestions={openQuestions}
                mobileAsideOpen={mobileAsideOpen}
                setMobileAsideOpen={setMobileAsideOpen}
                roomActions={roomActions}
              />
            ) : null}

            {divergeMessage && (
              <DivergeDialog
                space={space}
                divergeMessage={divergeMessage}
                panels={panels}
                submitDiverge={submitDiverge}
              />
            )}
            {inviteOpen && space && (
              <SpaceInviteModal
                space={space}
                onClose={() => setInviteOpen(false)}
                onInvited={() => {
                  void refreshSpaceData(spaceId);
                  onRefreshSpaces();
                }}
              />
            )}

            {diffReq && (
              <RoomDiffDrawer
                diffReq={diffReq}
                setDiffReq={setDiffReq}
                openArtifact={openArtifact}
                openCitation={openCitation}
              />
            )}

            {lineageReq && (
              <Suspense fallback={null}>
                <LineageModal
                  messageId={lineageReq.messageId}
                  artifactId={lineageReq.artifactId}
                  taskId={lineageReq.taskId}
                  onClose={() => setLineageReq(null)}
                />
              </Suspense>
            )}
          </div>
        </ProofActiveContext>
      </ProofActionsContext>
    </SpaceContext>
  );
});
