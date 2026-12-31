import { threadDraftKey, readDraft, saveDraft } from "@/lib/rooms/drafts";
import { useState, useEffect, useRef } from "react";
import type { SpaceThreadDrawerProps } from "../space-thread-drawer-props";
import { useThreadAudience } from "./useThreadAudience";
import { useThreadMessages } from "./useThreadMessages";

export function useThreadContent({
  spaceId,
  me,
  spaceKind,
  rootMessage,
  focusMessageId,
  replyCountHint,
  liveMessageTick = 0,
  focusReplyId = null,
  people,
  streams,
  onTypingChange,
  onThreadSeen,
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
  return {
    isPersonal,
    draftKey,
    text,
    setText,
    showingOlder,
    showingOlderRef,
    threadAudience,
    threadNotice,
    setThreadNotice,
    threadMessages,
  };
}
