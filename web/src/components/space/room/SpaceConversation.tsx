import { Button } from "@/components/ui/Button";
import type { Message, ModelsCatalog, Person, PresenceViewer, Skill, StreamDraft } from "@/lib/api";
import { hasMatchingCanonicalMessage } from "@/lib/rooms/pending-sends/matching-message";
import { Loader2, ArrowDown } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { MessageFeedList } from "../feed/MessageFeedList";
import { LiveStreamCard } from "../feed/LiveStreamCard";
import type { AgentRole } from "../composer/composer-types";
import { useRowActions } from "./hooks/useRowActions";
import { useRoomMessaging } from "./hooks/useRoomMessaging";
import { usePagingState } from "./hooks/usePagingState";
import { useRoomState } from "./hooks/useRoomState";
import { EmptyRoomLaunchpad } from "./EmptyRoomLaunchpad";
import { useModelPreference } from "./hooks/useModelPreference";
import { useRoomLoading } from "./hooks/useRoomLoading";
import { useTaskStreams } from "./hooks/useTaskStreams";
import { PagingErrorNotice } from "./PagingErrorNotice";
import { PendingMessageRow } from "./PendingMessageRow";

type FeedJumpBarProps = {
  newerCursor: string | null;
  scrollToBottom: (force?: boolean) => void;
  pendingLiveCount: number;
  jumpToLatest: () => Promise<void>;
  mainStreams: StreamDraft[];
};
export function FeedJumpBar({
  newerCursor,
  scrollToBottom,
  pendingLiveCount,
  jumpToLatest,
  mainStreams,
}: FeedJumpBarProps) {
  return (
    <div className="feed-jump-bar">
      <button
        type="button"
        className="feed-jump-btn"
        data-testid="conclave-jump-latest"
        onClick={() => (newerCursor !== null ? void jumpToLatest() : scrollToBottom(true))}
      >
        <ArrowDown size={14} />
        <span>
          {mainStreams.length > 0
            ? "Agent is replying · Jump to latest"
            : pendingLiveCount > 0
              ? `New messages · Jump to latest`
              : "Jump to latest"}
        </span>
      </button>
    </div>
  );
}
type SpaceConversationProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  loadingSpace: boolean;
  loadError: string | undefined;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  isThreadUnread: (m: Message) => boolean;
  firstUnreadMessageId: string | null;
  closed: boolean;
  stablePeople: Person[];
  mainTyping: PresenceViewer[];
  starters: { title: string; subtitle: string; role: AgentRole; prompt: string }[];
  enabledSkills: Skill[];
  feedRef: RefObject<HTMLDivElement | null>;
  following: boolean;
  setFollowing: Dispatch<SetStateAction<boolean>>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  taskStreams: ReturnType<typeof useTaskStreams>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  rowActions: ReturnType<typeof useRowActions>;
};
export function SpaceConversation({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  loadingSpace,
  loadError,
  scrollToBottom,
  roomLoading,
  isThreadUnread,
  firstUnreadMessageId,
  closed,
  stablePeople,
  mainTyping,
  starters,
  enabledSkills,
  feedRef,
  following,
  setFollowing,
  room,
  paging,
  modelPreference,
  taskStreams,
  roomMessaging,
  rowActions,
}: SpaceConversationProps) {
  const { loadOlder, loadNewer, jumpToLatest } = roomLoading;
  const { messages, files, approvals, streams, space } = room;
  const {
    olderCursor,
    olderCursorRef,
    newerCursor,
    newerCursorRef,
    loadingOlder,
    loadingNewer,
    loadingPage,
    pagingError,
    pendingLiveCount,
  } = paging;
  const { composerRef, highlightedMessageId, feedListRef } = modelPreference;
  const { taskStatusMap, taskDurations, startOf, mainStreams, pinnedByMessageId } = taskStreams;
  const { optimisticSends, runOptimisticSend, handleCancelTask } = roomMessaging;
  const {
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
  } = rowActions;

  return (
    <>
      <section ref={feedRef} className="feed" aria-label="Space conversation">
        {loadError && (
          <div className="alert-box" style={{ margin: "16px auto", maxWidth: 640 }}>
            {loadError}
          </div>
        )}

        {!loadingSpace &&
          !loadingPage &&
          !loadError &&
          messages.length === 0 &&
          mainStreams.length === 0 &&
          !optimisticSends.some((o) => o.spaceId === spaceId) &&
          space &&
          !closed && (
            <EmptyRoomLaunchpad
              space={space}
              composerRef={composerRef}
              starters={starters}
              enabledSkills={enabledSkills}
            />
          )}

        <div className="feed-inner">
          {loadingPage && messages.length === 0 && !loadError && (
            <div className="feed-page-edge">
              <Loader2 size={14} className="animate-spin" />
              <span>Loading conversation…</span>
            </div>
          )}

          {!loadingPage && messages.length > 0 && olderCursor === null && (
            <div className="feed-beginning" data-testid="conclave-feed-beginning">
              Beginning of the conversation
            </div>
          )}

          {olderCursor !== null && (
            <div className="feed-page-edge" data-testid="conclave-load-older">
              {loadingOlder ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Loading older messages…</span>
                </>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => void loadOlder()}>
                  Load older messages
                </Button>
              )}
            </div>
          )}

          {pagingError && (
            <PagingErrorNotice
              olderCursorRef={olderCursorRef}
              newerCursorRef={newerCursorRef}
              pagingError={pagingError}
              roomLoading={roomLoading}
            />
          )}

          <MessageFeedList
            ref={feedListRef}
            spaceId={spaceId}
            feedRef={feedRef}
            messages={messages}
            highlightedMessageId={highlightedMessageId}
            firstUnreadMessageId={firstUnreadMessageId}
            isThreadUnread={isThreadUnread}
            me={me}
            people={stablePeople}
            files={files}
            approvals={approvals}
            taskStatuses={taskStatusMap}
            taskDurations={taskDurations}
            drafts={streams}
            modelsCatalog={modelsCatalog}
            pinnedByMessageId={pinnedByMessageId}
            onNearTop={() => void loadOlder()}
            onNearBottom={() => void loadNewer()}
            onFollowChange={setFollowing}
            onInspectCitation={stableInspectCitation}
            onOpenArtifact={stableOpenArtifact}
            onOpenThread={stableOpenThread}
            onOpenTask={stableOpenTask}
            onCancelTask={stableCancelTask}
            onPin={closed ? undefined : stablePin}
            onUnpin={closed ? undefined : stableUnpin}
            onShare={stableShare}
            onDiverge={stableDiverge}
            onLineage={stableLineage}
            onApprovalDecided={stableApprovalDecided}
            onQuestionAnswered={stableQuestionAnswered}
            onRerun={closed ? undefined : stableRerun}
          />

          {newerCursor !== null && (
            <div className="feed-page-edge" data-testid="conclave-load-newer">
              {loadingNewer ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Loading newer messages…</span>
                </>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => void loadNewer()}>
                  Load newer messages
                </Button>
              )}
            </div>
          )}

          {newerCursor === null &&
            optimisticSends
              .filter((o) => !hasMatchingCanonicalMessage(o, messages))
              .map((opt) => (
                <PendingMessageRow
                  key={opt.clientId}
                  me={me}
                  streams={streams}
                  composerRef={composerRef}
                  runOptimisticSend={runOptimisticSend}
                  stablePeople={stablePeople}
                  opt={opt}
                />
              ))}

          {newerCursor === null &&
            mainStreams.map((draft) => (
              <LiveStreamCard
                key={draft.task_id}
                draft={draft}
                files={files}
                startedAt={startOf(draft.task_id)}
                showSteps={!messages.some((m) => m.kind === "task" && m.task_id === draft.task_id)}
                onOpenTask={onOpenTask}
                onCancel={(tid) => void handleCancelTask(tid)}
              />
            ))}

          {newerCursor === null && mainTyping.length > 0 && (
            <div className="lbl" style={{ padding: "4px 6px" }}>
              {mainTyping.map((p) => p.display_name).join(", ")} {mainTyping.length === 1 ? "is" : "are"}{" "}
              typing…
            </div>
          )}
        </div>
      </section>
      {(newerCursor !== null || (!following && messages.length > 0)) && (
        <FeedJumpBar
          newerCursor={newerCursor}
          scrollToBottom={scrollToBottom}
          pendingLiveCount={pendingLiveCount}
          jumpToLatest={jumpToLatest}
          mainStreams={mainStreams}
        />
      )}
    </>
  );
}
