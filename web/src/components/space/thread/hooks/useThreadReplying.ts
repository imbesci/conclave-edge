import type { Message, Person, Artifact, ThreadModelPref, StreamDraft } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { saveDraft } from "@/lib/rooms/drafts";
import { useThreadPendingReplies, addThreadPendingReply } from "@/lib/rooms/pending-sends/thread-replies";
import { nextClientId } from "@/lib/rooms/pending-sends/pending-store";
import { type PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import { previewAudience } from "@/lib/review/audience";
import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useMemo, useState } from "react";
import { useReplyDispatch } from "./useReplyDispatch";
import { useThreadAudience } from "./useThreadAudience";
import { useThreadDisplay } from "./useThreadDisplay";
import { useThreadMentions } from "./useThreadMentions";
import { useThreadMessages } from "./useThreadMessages";

type UseThreadReplyingOptions = {
  spaceId: string;
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  spaceEpoch: number | undefined;
  rootMessage: Message;
  people: Person[];
  files: Artifact[];
  modelPref: ThreadModelPref;
  streams: StreamDraft[];
  onReplied: () => void;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  isPersonal: boolean;
  draftKey: string;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  showingOlderRef: RefObject<boolean>;
  threadAudience: ReturnType<typeof useThreadAudience>;
  setThreadNotice: Dispatch<SetStateAction<string>>;
  threadMessages: ReturnType<typeof useThreadMessages>;
  role: ReviewRole;
};

type UseReplySendingOptions = {
  spaceId: string;
  me: string;
  rootMessage: Message;
  modelPref: ThreadModelPref;
  onReplied: () => void;
  isPersonal: boolean;
  draftKey: string;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  showingOlderRef: RefObject<boolean>;
  threadAudience: UseThreadReplyingOptions["threadAudience"];
  threadMessages: UseThreadReplyingOptions["threadMessages"];
  role: ReviewRole;
  effectiveAudience: {
    to: AudienceMode;
    role: ReviewRole | null;
    triggeredByMention: boolean;
    mentions: string[];
  };
  threadMentions: ReturnType<typeof useThreadMentions>;
};

function useReplySending({
  spaceId,
  me,
  rootMessage,
  modelPref,
  onReplied,
  isPersonal,
  draftKey,
  text,
  setText,
  showingOlderRef,
  threadAudience,
  threadMessages,
  role,
  effectiveAudience,
  threadMentions,
}: UseReplySendingOptions) {
  const { mountedRef, audience, signalTyping, scrollToBottom } = threadAudience;
  const { inputRef, replies } = threadMessages;
  const { willAskAgent, mention, setMention } = threadMentions;
  const applyMention = (item: { label: string }) => {
    if (!mention) return;
    const cursor = inputRef.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}${item.label} ${text.slice(cursor)}`;
    setText(next);
    setMention(null);
    window.setTimeout(() => {
      const pos = mention.start + item.label.length + 1;
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(pos, pos);
    }, 0);
  };
  const pendingReplies = useThreadPendingReplies(me, rootMessage.message_id);
  const dispatchReply = useReplyDispatch({
    me,
    rootMessage,
    modelPref,
    onReplied,
    showingOlderRef,
    mountedRef,
    scrollToBottom,
    threadMessages,
  });
  const [checkAnswer, setCheckAnswer] = useState(false);
  const sendReply = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const entry: PendingThreadReply = {
      clientId: nextClientId("topt"),
      me,
      spaceId,
      rootMessageId: rootMessage.message_id,
      text: trimmed,
      to: isPersonal ? "agent" : audience,
      asAgent: willAskAgent,
      role: willAskAgent ? (effectiveAudience.role ?? role) : null,
      checkAnswer: willAskAgent ? checkAnswer : false,
      createdAt: new Date().toISOString(),
      preExistingIds: new Set(replies.map((r) => r.message_id)),
      status: "sending",
    };
    setText("");
    saveDraft(draftKey, { text: "", files: [], artifacts: [] });
    setCheckAnswer(false);
    setMention(null);
    signalTyping(false);
    addThreadPendingReply(entry);
    scrollToBottom();
    void dispatchReply(entry);
  };
  return { applyMention, pendingReplies, dispatchReply, checkAnswer, setCheckAnswer, sendReply };
}

function useThreadSending({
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
}: UseThreadReplyingOptions) {
  const { rootText, audience } = threadAudience;
  const { replies, pendingTaskIds, hiddenFrom, setHiddenFrom } = threadMessages;

  const effectiveAudience = useMemo(
    () => previewAudience(text, isPersonal ? "agent" : audience, role, spaceKind, people),
    [text, isPersonal, audience, role, spaceKind, people],
  );
  const threadMentions = useThreadMentions({
    spaceId,
    me,
    spaceKind,
    spaceEpoch,
    rootMessage,
    people,
    files,
    hiddenFrom,
    setHiddenFrom,
    setThreadNotice,
    role,
    effectiveAudience,
  });
  const { applyMention, pendingReplies, dispatchReply, checkAnswer, setCheckAnswer, sendReply } =
    useReplySending({
      spaceId,
      me,
      rootMessage,
      modelPref,
      onReplied,
      isPersonal,
      draftKey,
      text,
      setText,
      showingOlderRef,
      threadAudience,
      threadMessages,
      role,
      effectiveAudience,
      threadMentions,
    });

  const threadDisplay = useThreadDisplay({
    spaceId,
    rootMessage,
    files,
    streams,
    onOpenArtifact,
    onInspectCitation,
    rootText,
    replies,
    pendingTaskIds,
    pendingReplies,
  });
  return {
    effectiveAudience,
    threadMentions,
    applyMention,
    dispatchReply,
    checkAnswer,
    setCheckAnswer,
    sendReply,
    threadDisplay,
  };
}

export function useThreadReplying(options: UseThreadReplyingOptions) {
  const {
    effectiveAudience,
    threadMentions,
    applyMention,
    dispatchReply,
    checkAnswer,
    setCheckAnswer,
    sendReply,
    threadDisplay,
  } = useThreadSending(options);

  const {
    copyThreadLink,
    visiblePendingReplies,
    streamingTaskIds,
    unstreamedPendingIds,
    showAgentSteps,
    showAnswering,
    isLongRoot,
    rootRef,
  } = threadDisplay;
  return {
    effectiveAudience,
    threadMentions,
    applyMention,
    dispatchReply,
    checkAnswer,
    setCheckAnswer,
    sendReply,
    copyThreadLink,
    visiblePendingReplies,
    streamingTaskIds,
    unstreamedPendingIds,
    showAgentSteps,
    showAnswering,
    isLongRoot,
    rootRef,
  };
}
