import { Button } from "@/components/ui/Button";
import type { Artifact, Message, ModelsCatalog, Person, PresenceViewer, Skill, StreamDraft } from "@/lib/api";
import { hasMatchingCanonicalMessage } from "@/lib/rooms/pending-sends/matching-message";
import { Loader2, ArrowDown } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { MessageFeedList } from "../feed/MessageFeedList";
import { LiveStreamCard } from "../feed/LiveStreamCard";
import type { AgentRole, SpaceComposerHandle } from "../composer/composer-types";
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
import type { PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";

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
type ConversationFeedProps = { props: SpaceConversationProps };

type OlderMessagesEdgeProps = { loadOlder: () => Promise<void>; loadingOlder: boolean };

function OlderMessagesEdge({ loadOlder, loadingOlder }: OlderMessagesEdgeProps) {
  return (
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
  );
}

type ConversationMessagesProps = { props: ConversationFeedProps["props"] };

function ConversationMessages({ props }: ConversationMessagesProps) {
  const {
    spaceId,
    me,
    modelsCatalog,
    isThreadUnread,
    firstUnreadMessageId,
    closed,
    stablePeople,
    feedRef,
    setFollowing,
    roomLoading,
    room,
    modelPreference,
    taskStreams,
    rowActions,
  } = props;
  const { loadOlder, loadNewer } = roomLoading;
  const { messages, files, approvals, streams } = room;
  const { highlightedMessageId, feedListRef } = modelPreference;
  const { taskStatusMap, taskDurations, pinnedByMessageId } = taskStreams;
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
  );
}

type NewerMessagesEdgeProps = { loadNewer: () => Promise<void>; loadingNewer: boolean };

function NewerMessagesEdge({ loadNewer, loadingNewer }: NewerMessagesEdgeProps) {
  return (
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
  );
}

type PendingSendProps = {
  me: string;
  stablePeople: Person[];
  streams: Record<string, StreamDraft>;
  composerRef: RefObject<SpaceComposerHandle | null>;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
  opt: PendingRoomSend;
};

function PendingSend({ me, stablePeople, streams, composerRef, runOptimisticSend, opt }: PendingSendProps) {
  return (
    <PendingMessageRow
      me={me}
      streams={streams}
      composerRef={composerRef}
      runOptimisticSend={runOptimisticSend}
      stablePeople={stablePeople}
      opt={opt}
    />
  );
}

type LiveDraftCardProps = {
  onOpenTask: (taskId: string) => void;
  messages: Message[];
  files: Artifact[];
  startOf: (taskId: string) => string | undefined;
  handleCancelTask: (taskId: string) => Promise<void>;
  draft: StreamDraft;
};

function LiveDraftCard({
  onOpenTask,
  messages,
  files,
  startOf,
  handleCancelTask,
  draft,
}: LiveDraftCardProps) {
  return (
    <LiveStreamCard
      draft={draft}
      files={files}
      startedAt={startOf(draft.task_id)}
      showSteps={!messages.some((m) => m.kind === "task" && m.task_id === draft.task_id)}
      onOpenTask={onOpenTask}
      onCancel={(tid) => void handleCancelTask(tid)}
    />
  );
}

type LiveMessagesProps = {
  props: ConversationFeedProps["props"];
  newerCursor: string | null;
  composerRef: RefObject<SpaceComposerHandle | null>;
};

function LiveMessages({ props, newerCursor, composerRef }: LiveMessagesProps) {
  const { me, onOpenTask, stablePeople, mainTyping, room, taskStreams, roomMessaging } = props;
  const { messages, files, streams } = room;
  const { startOf, mainStreams } = taskStreams;
  const { optimisticSends, runOptimisticSend, handleCancelTask } = roomMessaging;
  return (
    <>
      {newerCursor === null &&
        optimisticSends
          .filter((o) => !hasMatchingCanonicalMessage(o, messages))
          .map((opt) => (
            <PendingSend
              key={opt.clientId}
              me={me}
              stablePeople={stablePeople}
              streams={streams}
              composerRef={composerRef}
              runOptimisticSend={runOptimisticSend}
              opt={opt}
            />
          ))}

      {newerCursor === null &&
        mainStreams.map((draft) => (
          <LiveDraftCard
            key={draft.task_id}
            onOpenTask={onOpenTask}
            messages={messages}
            files={files}
            startOf={startOf}
            handleCancelTask={handleCancelTask}
            draft={draft}
          />
        ))}

      {newerCursor === null && mainTyping.length > 0 && (
        <div className="lbl" style={{ padding: "4px 6px" }}>
          {mainTyping.map((p) => p.display_name).join(", ")} {mainTyping.length === 1 ? "is" : "are"} typing…
        </div>
      )}
    </>
  );
}

function ConversationFeed({ props }: ConversationFeedProps) {
  const { loadError, scrollToBottom, roomLoading, following, room, paging, modelPreference, taskStreams } =
    props;
  const { loadOlder, loadNewer, jumpToLatest } = roomLoading;
  const { messages } = room;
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
  const { composerRef } = modelPreference;
  const { mainStreams } = taskStreams;
  return (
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

      {olderCursor !== null && <OlderMessagesEdge loadOlder={loadOlder} loadingOlder={loadingOlder} />}

      {pagingError && (
        <PagingErrorNotice
          olderCursorRef={olderCursorRef}
          newerCursorRef={newerCursorRef}
          pagingError={pagingError}
          roomLoading={roomLoading}
        />
      )}

      <ConversationMessages props={props} />

      {newerCursor !== null && <NewerMessagesEdge loadNewer={loadNewer} loadingNewer={loadingNewer} />}

      <LiveMessages props={props} newerCursor={newerCursor} composerRef={composerRef} />

      {(newerCursor !== null || (!following && messages.length > 0)) && (
        <FeedJumpBar
          newerCursor={newerCursor}
          scrollToBottom={scrollToBottom}
          pendingLiveCount={pendingLiveCount}
          jumpToLatest={jumpToLatest}
          mainStreams={mainStreams}
        />
      )}
    </div>
  );
}

export function SpaceConversation(props: SpaceConversationProps) {
  const {
    spaceId,
    loadingSpace,
    loadError,
    closed,
    starters,
    enabledSkills,
    feedRef,
    room,
    paging,
    modelPreference,
    taskStreams,
    roomMessaging,
  } = props;
  const { messages, space } = room;
  const { loadingPage } = paging;
  const { composerRef } = modelPreference;
  const { mainStreams } = taskStreams;
  const { optimisticSends } = roomMessaging;

  return (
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

      <ConversationFeed props={props} />
    </section>
  );
}
