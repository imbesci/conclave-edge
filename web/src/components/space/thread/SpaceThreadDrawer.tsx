import { type Dispatch, type RefObject, type SetStateAction, useState } from "react";

import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import { ThreadDrawerHead } from "./ThreadDrawerHead";
import { ThreadReplyForm } from "./ThreadReplyForm";
import { useThreadReplying } from "./hooks/useThreadReplying";
import type { PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import type { SourceRef } from "@/components/viewers/markdown/Markdown";
import type { SpaceThreadDrawerProps } from "./space-thread-drawer-props";
import { ThreadBody } from "./ThreadBody";
import { useThreadContent } from "./hooks/useThreadContent";

type DrawerHeadProps = {
  props: SpaceThreadDrawerProps;
  threadContent: ReturnType<typeof useThreadContent>;
  copyThreadLink: () => void;
};

function DrawerHead({ props, threadContent, copyThreadLink }: DrawerHeadProps) {
  const { isPersonal, threadNotice, threadMessages } = threadContent;
  const {
    me,
    spaceKind,
    spaceEpoch,
    rootMessage,
    files,
    approvals = [],
    taskStatuses = {},
    streams,
    onClose,
    onOpenTask,
    onCancelTask,
    onTaskLineage,
  } = props;
  return (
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
  );
}

type ReplyFormProps = {
  spaceId: string;
  threadContent: ReturnType<typeof useThreadContent>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  role: ReviewRole;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  threadReplying: {
    effectiveAudience: {
      to: AudienceMode;
      role: ReviewRole | null;
      triggeredByMention: boolean;
      mentions: string[];
    };
    threadMentions: {
      willAskAgent: boolean;
      mention: { start: number; query: string } | null;
      setMention: Dispatch<SetStateAction<{ start: number; query: string } | null>>;
      mentionCandidates: { key: string; label: string; detail: string }[];
      mentionIdx: number;
      setMentionIdx: Dispatch<SetStateAction<number>>;
      detectMention: (val: string, cursor: number) => void;
    };
    applyMention: (item: { label: string }) => void;
    dispatchReply: (entry: PendingThreadReply) => Promise<void>;
    checkAnswer: boolean;
    setCheckAnswer: Dispatch<SetStateAction<boolean>>;
    sendReply: () => Promise<void>;
    copyThreadLink: () => void;
    visiblePendingReplies: PendingThreadReply[];
    streamingTaskIds: Set<string>;
    unstreamedPendingIds: string[];
    showAgentSteps: boolean;
    showAnswering: boolean;
    isLongRoot: boolean;
    rootRef: (id: string) => SourceRef | null;
  };
};

function ReplyForm({ spaceId, threadContent, inputRef, role, setRole, threadReplying }: ReplyFormProps) {
  const { isPersonal, text, setText, threadAudience, threadNotice } = threadContent;
  const { chooseAudience, signalTyping } = threadAudience;
  return (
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
  );
}

export function SpaceThreadDrawer(props: SpaceThreadDrawerProps) {
  const threadContent = useThreadContent(props);
  const {
    isPersonal,
    draftKey,
    text,
    setText,
    showingOlderRef,
    threadAudience,
    setThreadNotice,
    threadMessages,
  } = threadContent;
  const {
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
    readOnly = false,
  } = props;
  const { inputRef, loadError } = threadMessages;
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
  const { copyThreadLink } = threadReplying;
  return (
    <aside className="aside thread-drawer" data-testid="conclave-thread-drawer" aria-label="Message thread">
      <DrawerHead props={props} threadContent={threadContent} copyThreadLink={copyThreadLink} />

      <ThreadBody
        props={props}
        threadContent={threadContent}
        setRole={setRole}
        threadReplying={threadReplying}
      />

      {!loadError && !readOnly && (
        <ReplyForm
          spaceId={spaceId}
          threadContent={threadContent}
          inputRef={inputRef}
          role={role}
          setRole={setRole}
          threadReplying={threadReplying}
        />
      )}
    </aside>
  );
}
