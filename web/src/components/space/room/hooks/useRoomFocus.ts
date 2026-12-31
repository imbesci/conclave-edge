import type { Message } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { searchApi } from "@/lib/search/search-api";
import { type RefObject, type Dispatch, type SetStateAction, useEffect, useState } from "react";
import type { MessageFeedHandle } from "../../feed/feed-types";
import { usePanelState } from "./usePanelState";
import { usePagingState } from "./usePagingState";

type UseRoomFocusOptions = {
  spaceId: string;
  focusMessageId: string | undefined;
  focusNoteId: string | undefined;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  messagesRef: RefObject<Message[]>;
  paging: ReturnType<typeof usePagingState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
  lastSpaceIdRef: RefObject<string>;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  panels: ReturnType<typeof usePanelState>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  handledFocusRef: RefObject<string | null>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
};

export function useRoomFocus({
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
}: UseRoomFocusOptions) {
  const { setOlderCursor, setNewerCursor, pageSeqRef, setLoadingPage, setPagingError, setPendingLiveCount } =
    paging;
  const { setThreadRoot, setFocusNotice, setFocusThreadReplyId, setCitationTarget, setProofTarget } = panels;

  useEffect(() => {
    if (!focusMessageId) {
      handledFocusRef.current = null;
      return;
    }
    if (handledFocusRef.current === focusMessageId) return;
    handledFocusRef.current = focusMessageId;
    if (messagesRef.current.some((m) => m.message_id === focusMessageId)) {
      setFocusNotice(null);
      flashHighlight(focusMessageId);
      feedListRef.current?.scrollToMessage(focusMessageId);
      const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
      if (wantThread) {
        const targetMsg = messagesRef.current.find((m) => m.message_id === focusMessageId);
        if (targetMsg) {
          setActiveArtifact(null);
          setCitationTarget(null);
          setProofTarget(null);
          setShareMessage(null);
          setThreadRoot(targetMsg);
          setFocusThreadReplyId(null);
          markThreadSeen(targetMsg.message_id, targetMsg.last_reply_at);
        }
      }
      return;
    }
    const sid = spaceId;
    const seq = ++pageSeqRef.current;
    setLoadingPage(true);
    setFocusNotice(null);
    setPagingError(null);
    void searchApi
      .messagesPage(sid, { around: focusMessageId, limit: 60 })
      .then((page) => {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setMessages(page.messages);
        setOlderCursor(page.older);
        setNewerCursor(page.newer);
        setPendingLiveCount(0);
        setLoadingPage(false);
        const feedTarget = page.thread_root_id ?? page.focus_id ?? focusMessageId;
        flashHighlight(feedTarget);
        feedListRef.current?.scrollToMessage(feedTarget);
        const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
        if (page.thread_root_id) {
          const rootMsg = page.messages.find((m) => m.message_id === page.thread_root_id);
          if (rootMsg) {
            setActiveArtifact(null);
            setCitationTarget(null);
            setProofTarget(null);
            setShareMessage(null);
            setThreadRoot(rootMsg);
            setFocusThreadReplyId(page.focus_id ?? focusMessageId);
            markThreadSeen(rootMsg.message_id, rootMsg.last_reply_at);
          }
        } else if (wantThread) {
          const rootMsg = page.messages.find((m) => m.message_id === feedTarget);
          if (rootMsg) {
            setActiveArtifact(null);
            setCitationTarget(null);
            setProofTarget(null);
            setShareMessage(null);
            setThreadRoot(rootMsg);
            setFocusThreadReplyId(null);
            markThreadSeen(rootMsg.message_id, rootMsg.last_reply_at);
          }
        }
      })
      .catch((err: any) => {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setLoadingPage(false);
        if (err?.status === 401) callbacksRef.current.onAuthExpired();
        else if (err?.status === 404) setFocusNotice("That message is not available.");
        else setPagingError((err as Error).message || "Could not jump to that message.");
      });
  }, [spaceId, focusMessageId, flashHighlight]);
  const [mobileAsideOpen, setMobileAsideOpen] = useState(false);
  const [asideOpen, setAsideOpen] = useState(true);
  useEffect(() => {
    if (!focusNoteId) return;
    setActiveArtifact(null);
    setCitationTarget(null);
    setProofTarget(null);
    setShareMessage(null);
    setThreadRoot(null);
    setAsideOpen(true);
    if (window.innerWidth <= 960) setMobileAsideOpen(true);
  }, [spaceId, focusNoteId]);
  return { mobileAsideOpen, setMobileAsideOpen, asideOpen, setAsideOpen };
}
