import { MessageSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import {
  type Approval,
  type Artifact,
  type Message,
  type ModelsCatalog,
  type Person,
  type PresenceViewer,
  type RoomMemory,
  type StreamDraft,
  type ThreadModelPref,
} from "@/lib/api";
import { readDraft, saveDraft, threadDraftKey } from "@/lib/rooms/drafts";
import { type ReviewRole } from "@/lib/review/review-types";
import type { CitationTarget } from "../../viewers/citation/CitationDrawer";
import { LiveStreamCard } from "../feed/LiveStreamCard";
import { useThreadAudience } from "./hooks/useThreadAudience";
import { ThreadDrawerHead } from "./ThreadDrawerHead";
import { ThreadAnchorCard } from "./ThreadAnchorCard";
import { PendingReplyRow } from "./PendingReplyRow";
import { ThreadReplyForm } from "./ThreadReplyForm";
import { useThreadMessages } from "./hooks/useThreadMessages";
import { ThreadReplyRow } from "./ThreadReplyRow";
import { useThreadReplying } from "./hooks/useThreadReplying";

type SpaceThreadDrawerProps = {
  spaceId: string;
  me: string;
  spaceKind?: "personal" | "private" | "division";
  spaceEpoch?: number;
  rootMessage: Message;
  focusMessageId?: string | null;
  replyCountHint?: number;
  liveMessageTick?: number;
  focusReplyId?: string | null;
  people: Person[];
  files: Artifact[];
  approvals?: Approval[];
  taskStatuses?: Record<string, string>;
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId?: Map<string, RoomMemory>;
  typingInThread?: PresenceViewer[];
  modelPref: ThreadModelPref;
  streams: StreamDraft[];
  startOf?: (taskId: string) => string | undefined;
  onTypingChange?: (typing: boolean) => void;
  onClose: () => void;
  onReplied: () => void;
  onThreadSeen?: (rootId: string, stamp?: string | null) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  readOnly?: boolean;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onTaskLineage?: (taskId: string) => void;
  onApprovalDecided?: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
};

type ThreadAnsweringRowProps = { showAgentSteps: boolean };

function ThreadAnsweringRow({ showAgentSteps }: ThreadAnsweringRowProps) {
  return (
    <div className="thread-msg is-agent">
      <ThinkingState
        status="thinking"
        title={showAgentSteps ? "Thinking" : "Working"}
        showTimer={false}
        collapsible={false}
        steps={
          showAgentSteps
            ? [
                {
                  id: "thread-answering",
                  label: "Agent is answering in this thread…",
                  status: "active",
                },
              ]
            : []
        }
      />
    </div>
  );
}

export function SpaceThreadDrawer({
  spaceId,
  me,
  spaceKind,
  spaceEpoch,
  rootMessage,
  focusMessageId,
  replyCountHint,
  liveMessageTick = 0,
  focusReplyId = null,
  people,
  files,
  approvals = [],
  taskStatuses = {},
  modelsCatalog,
  pinnedByMessageId,
  typingInThread = [],
  modelPref,
  streams,
  startOf,
  onTypingChange,
  onClose,
  onReplied,
  onThreadSeen,
  onOpenArtifact,
  onInspectCitation,
  onOpenTask,
  onCancelTask,
  readOnly = false,
  onPin,
  onUnpin,
  onShare,
  onLineage,
  onTaskLineage,
  onApprovalDecided,
  onQuestionAnswered,
}: SpaceThreadDrawerProps) {
  const isPersonal = spaceKind === "personal";
  const draftKey = threadDraftKey(me, rootMessage.message_id);
  const [text, setText] = useState(() => readDraft(draftKey).text);
  useEffect(() => {
    saveDraft(draftKey, { text, files: [], artifacts: [] });
  }, [draftKey, text]);
  const effectiveFocusId = focusMessageId ?? focusReplyId ?? null;
  const [showingOlder, setShowingOlder] = useState(false);
  const showingOlderRef = useRef(false);
  showingOlderRef.current = showingOlder;
  const threadAudience = useThreadAudience({
    spaceId,
    me,
    spaceKind,
    rootMessage,
    people,
    onTypingChange,
    isPersonal,
    draftKey,
    setText,
  });
  const { rootText, rootAuthorName, chooseAudience, signalTyping, scrollRef } = threadAudience;
  const [threadNotice, setThreadNotice] = useState("");
  const threadMessages = useThreadMessages({
    spaceId,
    me,
    spaceKind,
    rootMessage,
    replyCountHint,
    liveMessageTick,
    people,
    streams,
    onThreadSeen,
    isPersonal,
    effectiveFocusId,
    setShowingOlder,
    threadAudience,
    setThreadNotice,
  });
  const { inputRef, replies, loading, loadError, rootExpanded, setRootExpanded, focusedReplyId, showNewest } =
    threadMessages;
  const [role, setRole] = useState<ReviewRole>("lead");
  const threadReplying = useThreadReplying({
    spaceId,
    me,
    spaceKind,
    spaceEpoch,
    rootMessage,
    people,
    files,
    modelPref,
    streams,
    onReplied,
    onOpenArtifact,
    onInspectCitation,
    isPersonal,
    draftKey,
    text,
    setText,
    showingOlderRef,
    threadAudience,
    setThreadNotice,
    threadMessages,
    role,
  });
  const {
    copyThreadLink,
    visiblePendingReplies,
    unstreamedPendingIds,
    showAgentSteps,
    showAnswering,
    isLongRoot,
    rootRef,
  } = threadReplying;
  return (
    <aside className="aside thread-drawer" data-testid="conclave-thread-drawer" aria-label="Message thread">
      <ThreadDrawerHead
        me={me}
        spaceKind={spaceKind}
        spaceEpoch={spaceEpoch}
        rootMessage={rootMessage}
        files={files}
        approvals={approvals}
        taskStatuses={taskStatuses}
        streams={streams}
        onClose={onClose}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        onTaskLineage={onTaskLineage}
        isPersonal={isPersonal}
        threadNotice={threadNotice}
        threadMessages={threadMessages}
        copyThreadLink={copyThreadLink}
      />

      <div ref={scrollRef} className="thread-drawer-scroll">
        <ThreadAnchorCard
          rootMessage={rootMessage}
          rootText={rootText}
          rootAuthorName={rootAuthorName}
          rootExpanded={rootExpanded}
          setRootExpanded={setRootExpanded}
          isLongRoot={isLongRoot}
          rootRef={rootRef}
        />

        {loading && <div className="lbl">Loading replies…</div>}
        {loadError && (
          <div className="alert-box" role="alert">
            {loadError}
          </div>
        )}

        {!loading &&
          !loadError &&
          replies.length === 0 &&
          visiblePendingReplies.length === 0 &&
          streams.length === 0 &&
          unstreamedPendingIds.length === 0 && (
            <div className="thread-empty-hint">
              <MessageSquare size={14} className="text-blue-500 shrink-0" />
              <div>
                {isPersonal
                  ? "Ask a follow-up here without cluttering the main session. The agent sees the conversation up to this message."
                  : "Discuss this with teammates or ask the agent a follow-up without cluttering the main room."}
              </div>
            </div>
          )}

        {replies.map((m) => (
          <ThreadReplyRow
            key={m.message_id}
            me={me}
            people={people}
            files={files}
            approvals={approvals}
            taskStatuses={taskStatuses}
            modelsCatalog={modelsCatalog}
            pinnedByMessageId={pinnedByMessageId}
            streams={streams}
            onOpenArtifact={onOpenArtifact}
            onInspectCitation={onInspectCitation}
            onOpenTask={onOpenTask}
            onCancelTask={onCancelTask}
            onPin={onPin}
            onUnpin={onUnpin}
            onShare={onShare}
            onLineage={onLineage}
            onApprovalDecided={onApprovalDecided}
            onQuestionAnswered={onQuestionAnswered}
            focusedReplyId={focusedReplyId}
            m={m}
          />
        ))}

        {showingOlder && (
          <button
            type="button"
            className="link-btn"
            style={{ alignSelf: "center", padding: "6px 0" }}
            onClick={() => void showNewest()}
          >
            There are newer replies · Show the newest
          </button>
        )}

        {visiblePendingReplies.map((p) => (
          <PendingReplyRow
            key={p.clientId}
            me={me}
            people={people}
            isPersonal={isPersonal}
            setText={setText}
            chooseAudience={chooseAudience}
            inputRef={inputRef}
            setRole={setRole}
            threadReplying={threadReplying}
            p={p}
          />
        ))}

        {streams.map((draft) => (
          <LiveStreamCard
            key={draft.task_id}
            draft={draft}
            files={files}
            startedAt={startOf?.(draft.task_id)}
            showSteps={!replies.some((m) => m.kind === "task" && m.task_id === draft.task_id)}
            onOpenTask={onOpenTask}
            onCancel={onCancelTask}
          />
        ))}

        {showAnswering && <ThreadAnsweringRow showAgentSteps={showAgentSteps} />}

        {typingInThread.length > 0 && (
          <div className="lbl" style={{ padding: "2px 4px", fontSize: 11.5 }} data-testid="thread-typing">
            {typingInThread.map((p) => p.display_name).join(", ")}{" "}
            {typingInThread.length === 1 ? "is" : "are"} typing…
          </div>
        )}
      </div>

      {!loadError && !readOnly && (
        <ThreadReplyForm
          spaceId={spaceId}
          isPersonal={isPersonal}
          text={text}
          setText={setText}
          chooseAudience={chooseAudience}
          signalTyping={signalTyping}
          threadNotice={threadNotice}
          inputRef={inputRef}
          role={role}
          setRole={setRole}
          threadReplying={threadReplying}
        />
      )}
    </aside>
  );
}
