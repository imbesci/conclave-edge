import type { Message, Person, StreamDraft } from "@/lib/api";
import { loadRoomAudience } from "@/lib/review/audience";
import { type Dispatch, type SetStateAction, useRef, useState, useEffect, useCallback } from "react";
import { useThreadAudience } from "./useThreadAudience";
import { useThreadRefresh } from "./useThreadRefresh";
import { useThreadReplies } from "./useThreadReplies";

type UseThreadMessagesOptions = {
  spaceId: string;
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  rootMessage: Message;
  replyCountHint: number | undefined;
  liveMessageTick: number;
  people: Person[];
  streams: StreamDraft[];
  onThreadSeen: ((rootId: string, stamp?: string | null) => void) | undefined;
  isPersonal: boolean;
  effectiveFocusId: string | null;
  setShowingOlder: Dispatch<SetStateAction<boolean>>;
  threadAudience: ReturnType<typeof useThreadAudience>;
  setThreadNotice: Dispatch<SetStateAction<string>>;
};

export function useThreadMessages({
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
}: UseThreadMessagesOptions) {
  const { audience, setAudience, chooseAudience, scrollRef, scrollToBottom } = threadAudience;

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const latestReplyStampRef = useRef<string | null | undefined>(rootMessage.last_reply_at);
  const loadedRepliesRef = useRef(false);
  const [replies, setReplies] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [rootExpanded, setRootExpanded] = useState(false);
  const newestForRef = useRef<string | null>(null);
  const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
  useEffect(() => {
    setReplies([]);
    setPendingTaskIds([]);
    setLoading(true);
    setLoadError(null);
    setRootExpanded(false);
    setHiddenFrom([]);
    setThreadNotice("");
    setShowingOlder(false);
    newestForRef.current = null;
    loadedRepliesRef.current = false;
    latestReplyStampRef.current = rootMessage.last_reply_at;
    setAudience(loadRoomAudience(me, spaceId, spaceKind, people.length));
    inputRef.current?.focus();
  }, [me, spaceId, spaceKind, rootMessage.message_id]);
  useEffect(() => {
    if (isPersonal) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        chooseAudience(audience === "people" ? "agent" : "people");
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPersonal, audience, chooseAudience]);
  const fetchReplies = useThreadReplies({
    spaceId,
    rootMessage,
    onThreadSeen,
    effectiveFocusId,
    setShowingOlder,
    latestReplyStampRef,
    loadedRepliesRef,
    setReplies,
    setLoading,
    setLoadError,
    setPendingTaskIds,
    newestForRef,
  });
  const focusScrolledRef = useRef<string | null>(null);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(effectiveFocusId);
  const showNewest = useCallback(async () => {
    newestForRef.current = effectiveFocusId;
    focusScrolledRef.current = effectiveFocusId;
    setFocusedReplyId(null);
    await fetchReplies();
    scrollToBottom();
  }, [effectiveFocusId, fetchReplies, scrollToBottom]);
  const hasActiveRun = pendingTaskIds.length > 0 || streams.length > 0;
  useEffect(() => {
    void fetchReplies();
  }, [fetchReplies, replyCountHint, liveMessageTick]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => {
      if (document.visibilityState === "visible" && loadedRepliesRef.current) {
        onThreadSeen?.(rootMessage.message_id, latestReplyStampRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [onThreadSeen, rootMessage.message_id]);
  useThreadRefresh({
    streams,
    effectiveFocusId,
    scrollRef,
    scrollToBottom,
    replies,
    pendingTaskIds,
    setPendingTaskIds,
    fetchReplies,
    setFocusedReplyId,
    focusScrolledRef,
    hasActiveRun,
  });
  return {
    inputRef,
    replies,
    setReplies,
    loading,
    loadError,
    pendingTaskIds,
    setPendingTaskIds,
    rootExpanded,
    setRootExpanded,
    hiddenFrom,
    setHiddenFrom,
    focusedReplyId,
    showNewest,
  };
}
