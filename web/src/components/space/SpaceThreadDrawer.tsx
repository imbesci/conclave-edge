import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  Link2,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ThinkingState } from "@/components/affectui/thinking-state";
import {
  api,
  ApiError,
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
import { calculationsOf } from "@/lib/calculations";
import { startVisibleInterval } from "@/lib/visibility-poll";
import { onDraftSent, readDraft, saveDraft, threadDraftKey } from "@/lib/drafts";
import { useShowAgentSteps } from "@/lib/preferences";
import { getRunSnapshot, isRunOver, isRunUnavailable, subscribeRunState } from "@/lib/run-store";
import {
  addThreadPendingReply,
  failThreadPendingReply,
  hasMatchingCanonicalMessage,
  mountThreadOwner,
  nextClientId,
  pruneThreadPendingReplies,
  removeThreadPendingReply,
  updateThreadPendingReply,
  useThreadPendingReplies,
  type PendingThreadReply,
} from "@/lib/pending-sends";
import { searchApi } from "@/lib/search";
import {
  loadRoomAudience,
  previewAudience,
  reviewApi,
  saveRoomAudience,
  type AudienceMode,
  type ReviewRole,
} from "@/lib/review";
import { cn, nameOf, time } from "@/lib/utils";
import { Avatar, Button } from "../ui/primitives";
import { ModeSelect } from "../ui/ModeSelect";
import { CheckAnswerToggle } from "../verification/CheckAnswerToggle";
import type { CitationTarget } from "../viewers/CitationDrawer";
import { Markdown } from "../viewers/Markdown";
import { indexCitations, startOf as shortenAnswer } from "@/lib/citations";
import { useAnswerRefs } from "./useAnswerRefs";
import { HouseFigureNotes } from "./CalculationProof";
import { ChatRunSwimlane } from "./ChatRunSwimlane";
import { LiveStreamCard, MessageRow, OptimisticMessageRow } from "./Feed";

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
  /** The room is closed: read, but don't write. */
  readOnly?: boolean;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onTaskLineage?: (taskId: string) => void;
  onApprovalDecided?: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
};

const NO_FILES: Artifact[] = [];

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
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fetchSeqRef = useRef(0);
  const typingTimerRef = useRef<number | undefined>(undefined);
  const typingOnRef = useRef(false);
  const latestReplyStampRef = useRef<string | null | undefined>(rootMessage.last_reply_at);
  const loadedRepliesRef = useRef(false);

  const isPersonal = spaceKind === "personal";

  const [replies, setReplies] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Kept while another panel covers the thread.
  const draftKey = threadDraftKey(me, rootMessage.message_id);
  const [text, setText] = useState(() => readDraft(draftKey).text);
  useEffect(() => {
    saveDraft(draftKey, { text, files: [], artifacts: [] });
  }, [draftKey, text]);
  const [audience, setAudience] = useState<AudienceMode>(() =>
    loadRoomAudience(me, spaceId, spaceKind, people.length),
  );
  const [role, setRole] = useState<ReviewRole>("lead");
  const [checkAnswer, setCheckAnswer] = useState(false);
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [rootExpanded, setRootExpanded] = useState(false);
  const effectiveFocusId = focusMessageId ?? focusReplyId ?? null;
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(effectiveFocusId);
  const focusScrolledRef = useRef<string | null>(null);
  /** Opened at an old reply of a long thread: the list ends before the newest replies. */
  const [showingOlder, setShowingOlder] = useState(false);
  const showingOlderRef = useRef(false);
  showingOlderRef.current = showingOlder;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(
    () =>
      onDraftSent((key) => {
        if (key !== draftKey) return;
        setText(readDraft(key).text);
      }),
    [draftKey],
  );
  /** The linked reply the reader has moved on from, to the newest ones. */
  const newestForRef = useRef<string | null>(null);

  // @mention autocomplete inside thread composer
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
  const [threadNotice, setThreadNotice] = useState("");

  const rootText = String(rootMessage.body?.text ?? rootMessage.body?.prompt ?? "").trim();
  const rootAuthorName =
    rootMessage.kind === "agent"
      ? rootMessage.author && rootMessage.author !== "agent"
        ? "Agent"
        : "Conclave Agent"
      : String(rootMessage.body?.author_name || nameOf(people, rootMessage.author));

  const chooseAudience = useCallback(
    (next: AudienceMode) => {
      if (isPersonal) return;
      setAudience(next);
      saveRoomAudience(me, spaceId, next);
    },
    [isPersonal, me, spaceId],
  );

  const signalTyping = useCallback(
    (active: boolean) => {
      if (!onTypingChange) return;
      if (active) {
        if (!typingOnRef.current) {
          typingOnRef.current = true;
          onTypingChange(true);
        }
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => {
          typingOnRef.current = false;
          onTypingChange(false);
        }, 3000);
      } else if (typingOnRef.current) {
        window.clearTimeout(typingTimerRef.current);
        typingOnRef.current = false;
        onTypingChange(false);
      }
    },
    [onTypingChange],
  );

  useEffect(() => {
    return () => {
      window.clearTimeout(typingTimerRef.current);
      if (typingOnRef.current) onTypingChange?.(false);
    };
  }, [onTypingChange]);

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, spaceId, spaceKind, rootMessage.message_id]);

  // Keyboard shortcut ⌘⇧M / Ctrl+Shift+M inside thread drawer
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

  const fetchReplies = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      let list = await api.messages(spaceId, rootMessage.message_id);
      if (fetchSeqRef.current !== seq) return;
      let older = false;
      if (
        effectiveFocusId &&
        newestForRef.current !== effectiveFocusId &&
        !list.some((m) => m.message_id === effectiveFocusId)
      ) {
        try {
          const around = await searchApi.messagesPage(spaceId, {
            around: effectiveFocusId,
            threadRootId: rootMessage.message_id,
            limit: 60,
          });
          if (fetchSeqRef.current !== seq) return;
          list = around.messages;
          older = around.newer !== null;
        } catch {
          /* keep default thread replies */
        }
      }
      const filtered = list.filter((m) => m.message_id !== rootMessage.message_id);
      setReplies(filtered);
      setShowingOlder(older);
      setLoadError(null);
      setLoading(false);
      const latest = filtered[filtered.length - 1]?.created_at ?? rootMessage.last_reply_at;
      loadedRepliesRef.current = true;
      latestReplyStampRef.current = latest;
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        onThreadSeen?.(rootMessage.message_id, latest);
      }

      const answeredTasks = new Set(
        filtered.filter((m) => m.kind === "agent" && m.task_id).map((m) => m.task_id!),
      );
      if (answeredTasks.size > 0) {
        setPendingTaskIds((prev) => {
          const next = prev.filter((id) => !answeredTasks.has(id));
          return next.length === prev.length ? prev : next;
        });
      }
    } catch (err) {
      if (fetchSeqRef.current !== seq) return;
      setLoading(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
        setLoadError("This thread isn't available.");
      } else {
        setLoadError((err as Error).message || "Could not load replies.");
      }
    }
  }, [spaceId, rootMessage.message_id, rootMessage.last_reply_at, effectiveFocusId, onThreadSeen]);

  const showNewest = useCallback(async () => {
    newestForRef.current = effectiveFocusId;
    focusScrolledRef.current = effectiveFocusId;
    setFocusedReplyId(null);
    await fetchReplies();
    scrollToBottom();
  }, [effectiveFocusId, fetchReplies, scrollToBottom]);

  const hasActiveRun = pendingTaskIds.length > 0 || streams.length > 0;

  // Immediate refresh whenever room live updates arrive or reply_count changes
  useEffect(() => {
    void fetchReplies();
  }, [fetchReplies, replyCountHint, liveMessageTick]);

  // Mark thread read when the browser tab becomes visible again (A59)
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

  useEffect(() => {
    const intervalMs = hasActiveRun ? 1500 : 8000;
    return startVisibleInterval(() => {
      void fetchReplies();
    }, intervalMs);
  }, [fetchReplies, hasActiveRun]);

  const streamingIds = streams.map((s) => s.task_id).join(" ");
  // Keep up with pending runs so failed/cancelled ones stop spinning cleanly
  useEffect(() => {
    if (pendingTaskIds.length === 0) return;
    const settled = new Set<string>();
    const check = (tid: string) => {
      const status = getRunSnapshot(tid)?.status;
      // One that can't be had never says that it ended.
      if (settled.has(tid) || !(isRunOver(status) || isRunUnavailable(tid))) return;
      settled.add(tid);
      setPendingTaskIds((prev) => prev.filter((id) => id !== tid));
      void fetchReplies();
      if (status === "failed") toast.error("Agent run in thread failed");
    };
    const live = new Set(streamingIds.split(" "));
    const stops = pendingTaskIds.map((tid) =>
      subscribeRunState(tid, { active: true, streaming: live.has(tid) }, () => check(tid)),
    );
    pendingTaskIds.forEach(check); // it may be known already
    return () => stops.forEach((stop) => stop());
  }, [pendingTaskIds, streamingIds, fetchReplies]);

  // Scroll to deep-linked reply if present, otherwise bottom on new replies
  useEffect(() => {
    if (effectiveFocusId && focusScrolledRef.current !== effectiveFocusId) {
      const target =
        scrollRef.current?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(effectiveFocusId)}"]`,
        ) ?? document.getElementById(`thread-msg-${effectiveFocusId}`);
      if (target) {
        focusScrolledRef.current = effectiveFocusId;
        setFocusedReplyId(effectiveFocusId);
        target.scrollIntoView({ block: "center" });
        const timer = window.setTimeout(() => setFocusedReplyId(null), 3500);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    scrollToBottom();
  }, [replies.length, streams.length, scrollToBottom, effectiveFocusId]);

  const effectiveAudience = useMemo(
    () => previewAudience(text, isPersonal ? "agent" : audience, role, spaceKind, people),
    [text, isPersonal, audience, role, spaceKind, people],
  );
  const willAskAgent = effectiveAudience.to === "agent";
  const effectiveRole: ReviewRole = effectiveAudience.role ?? role;
  const peopleKey = useMemo(
    () => people.map((p) => `${p.principal_id}:${p.display_name}`).join(","),
    [people],
  );
  const filesKey = useMemo(
    () => files.map((f) => f.artifact_id).join(","),
    [files],
  );

  // Ask core before sending whether this thread is hidden from any current room members
  // (private pre-join epoch OR restricted thread-root labels in private/division rooms).
  useEffect(() => {
    if (!spaceId || spaceKind === "personal" || !rootMessage.message_id) {
      setHiddenFrom([]);
      setThreadNotice("");
      return;
    }
    let cancelled = false;
    void reviewApi
      .address(spaceId, {
        text: "",
        to: willAskAgent ? "agent" : "people",
        role: willAskAgent ? effectiveRole : null,
        thread_root_id: rootMessage.message_id,
      })
      .then((res) => {
        if (cancelled) return;
        setHiddenFrom(res.hidden_from ?? []);
        setThreadNotice(res.attachment_notice || "");
      })
      .catch(() => {
        if (cancelled) return;
        setHiddenFrom([]);
        setThreadNotice("");
      });
    return () => {
      cancelled = true;
    };
  }, [
    spaceId,
    spaceKind,
    spaceEpoch,
    peopleKey,
    filesKey,
    rootMessage.message_id,
    willAskAgent,
    effectiveRole,
  ]);

  const hiddenIds = useMemo(
    () => new Set(hiddenFrom.map((p) => p.principal_id)),
    [hiddenFrom],
  );

  const mentionCandidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    const items = [
      ...people
        .filter((p) => p.principal_id !== me && !hiddenIds.has(p.principal_id))
        .map((p) => ({ key: p.principal_id, label: `@${p.principal_id}`, detail: p.display_name })),
      { key: "agent", label: "@agent", detail: "Ask the agent to answer" },
    ];
    return items
      .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mention, people, me, hiddenIds]);

  const detectMention = (val: string, cursor: number) => {
    const before = val.slice(0, cursor);
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(before);
    if (!m) {
      setMention(null);
      return;
    }
    setMention({ start: cursor - (m[1]?.length ?? 0) - 1, query: m[1] ?? "" });
    setMentionIdx(0);
  };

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
  useEffect(() => mountThreadOwner(me, rootMessage.message_id), [me, rootMessage.message_id]);

  useEffect(() => {
    pruneThreadPendingReplies(me, rootMessage.message_id, (p) => {
      if (p.status !== "sent") return false;
      return hasMatchingCanonicalMessage(p, replies);
    });
  }, [me, rootMessage.message_id, replies]);

  const dispatchReply = async (entry: PendingThreadReply) => {
    updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
      status: "sending",
      error: undefined,
    });
    try {
      const res = await reviewApi.sendMessage(entry.spaceId, {
        text: entry.text,
        to: entry.to,
        role: entry.asAgent ? entry.role : null,
        thread_root_id: entry.rootMessageId,
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
        check_answer: entry.asAgent ? entry.checkAnswer : false,
      });
      if (res.to === "people" && res.message) {
        const created = res.message;
        updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
          status: "sent",
          resolvedMessageId: created.message_id,
        });
        if (mountedRef.current) {
          if (showingOlderRef.current) {
            await showNewest();
          } else {
            setReplies((prev) =>
              prev.some((r) => r.message_id === created.message_id) ? prev : [...prev, created],
            );
            scrollToBottom();
          }
        }
        removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
      } else if (res.to === "agent" && res.run?.task_id) {
        const tid = res.run.task_id;
        if (mountedRef.current) {
          updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
            status: "sent",
            resolvedTaskId: tid,
          });
          setPendingTaskIds((prev) => (prev.includes(tid) ? prev : [...prev, tid]));
          await showNewest();
        } else {
          removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
        }
      } else {
        removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
        if (mountedRef.current) await showNewest();
      }
      onReplied();
    } catch (err) {
      const msg = (err as Error).message || "Could not send reply";
      failThreadPendingReply(entry, msg);
    }
  };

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

  const copyThreadLink = () => {
    const url = `${window.location.origin}/spaces/${encodeURIComponent(spaceId)}/messages/${encodeURIComponent(rootMessage.message_id)}?thread=${encodeURIComponent(rootMessage.message_id)}`;
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success("Thread link copied"))
      .catch(() => toast.error("Could not copy link"));
  };

  const visiblePendingReplies = useMemo(
    () => pendingReplies.filter((p) => !hasMatchingCanonicalMessage(p, replies)),
    [pendingReplies, replies],
  );
  const streamingTaskIds = useMemo(() => new Set(streams.map((s) => s.task_id)), [streams]);
  const pendingOptimisticTaskIds = useMemo(
    () =>
      new Set(
        visiblePendingReplies
          .filter((p) => p.status !== "failed" && p.resolvedTaskId)
          .map((p) => p.resolvedTaskId!),
      ),
    [visiblePendingReplies],
  );
  const unstreamedPendingIds = useMemo(
    () =>
      pendingTaskIds.filter(
        (id) => !streamingTaskIds.has(id) && !pendingOptimisticTaskIds.has(id),
      ),
    [pendingTaskIds, streamingTaskIds, pendingOptimisticTaskIds],
  );

  const showAgentSteps = useShowAgentSteps();
  // Without steps, one line for a run is enough: a prompt that is there has its own.
  const showAnswering = unstreamedPendingIds.some(
    (id) => showAgentSteps || !replies.some((m) => m.kind === "task" && m.task_id === id),
  );
  const isLongRoot = rootText.length > 240;
  // Numbered from the whole answer, so a source has the same number here as in the room.
  const rootSources = rootMessage.body?.sources;
  const rootCitations = useMemo(
    () => indexCitations(rootText, Array.isArray(rootSources) ? rootSources : [], files),
    [rootText, rootSources, files],
  );
  const { refOf: rootRef } = useAnswerRefs(rootMessage, rootCitations, files, NO_FILES, onInspectCitation, onOpenArtifact);

  return (
    <aside
      className="aside thread-drawer"
      data-testid="conclave-thread-drawer"
      aria-label="Message thread"
    >
      <div className="drawer-head">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <MessageSquare size={14} className="text-blue-500 shrink-0" />
            <strong>Thread</strong>
            {replies.length > 0 && (
              <span className="lbl">
                {replies.length} {replies.length === 1 ? "reply" : "replies"}
              </span>
            )}
          </div>
          <div className="lbl" style={{ fontSize: 11, marginTop: 1 }}>
            {isPersonal
              ? "Agent sees context up to this message"
              : hiddenFrom.length > 0 ||
                  Boolean(threadNotice) ||
                  (spaceKind === "private" && spaceEpoch != null && rootMessage.epoch < spaceEpoch)
                ? "Replies stay here · started before a room membership change"
                : "Replies stay here · agent sees context up to this message"}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          {!loadError && (
            <ChatRunSwimlane
              inThread
              me={me}
              messages={replies}
              streams={streams}
              taskStatuses={taskStatuses}
              approvals={approvals}
              files={files}
              onOpenTask={onOpenTask}
              onCancelTask={onCancelTask}
              onLineage={onTaskLineage}
            />
          )}
          <Button
            size="icon"
            variant="ghost"
            title="Copy thread link"
            aria-label="Copy thread link"
            onClick={copyThreadLink}
          >
            <Link2 size={13} />
          </Button>
          <Button size="icon" variant="ghost" aria-label="Close thread" onClick={onClose}>
            <X size={14} />
          </Button>
        </div>
      </div>

      <div ref={scrollRef} className="thread-drawer-scroll">
        {/* Anchored parent message */}
        <div className="thread-anchor-card">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              marginBottom: 6,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              {rootMessage.kind === "agent" ? (
                <span className="ai-avatar" style={{ width: 20, height: 20 }}>
                  <Sparkles size={11} />
                </span>
              ) : (
                <Avatar pid={rootMessage.author} name={rootAuthorName} />
              )}
              <strong className="truncate" style={{ fontSize: 12.5 }}>
                {rootAuthorName}
              </strong>
              <span className="lbl">{time(rootMessage.created_at)}</span>
            </div>
            {isLongRoot && (
              <button
                type="button"
                className="link-btn"
                style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 2 }}
                onClick={() => setRootExpanded((v) => !v)}
              >
                {rootExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                {rootExpanded ? "Collapse" : "Full"}
              </button>
            )}
          </div>
          <div style={{ fontSize: 12.5 }}>
            <Markdown
              content={isLongRoot && !rootExpanded ? shortenAnswer(rootText, 240) : rootText}
              refs={rootMessage.kind === "agent" ? rootRef : undefined}
              hideIds={rootMessage.kind === "agent"}
            />
            <HouseFigureNotes figures={calculationsOf(rootMessage.body).figures} />
          </div>
        </div>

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
          <div
            key={m.message_id}
            id={`thread-msg-${m.message_id}`}
            data-message-id={m.message_id}
            data-highlighted={focusedReplyId === m.message_id ? "true" : undefined}
            className={cn(
              "thread-msg-slot",
              focusedReplyId === m.message_id && "is-search-focus",
            )}
          >
            <MessageRow
              inThread
              message={m}
              me={me}
              people={people}
              files={files}
              approvals={approvals}
              taskStatuses={taskStatuses}
              draft={m.kind === "task" ? streams.find((d) => d.task_id === m.task_id) : undefined}
              modelsCatalog={modelsCatalog}
              pinnedMemory={pinnedByMessageId?.get(m.message_id)}
              focused={focusedReplyId === m.message_id}
              onInspectCitation={onInspectCitation}
              onOpenArtifact={onOpenArtifact}
              onOpenTask={onOpenTask}
              onCancelTask={onCancelTask}
              onPin={onPin}
              onUnpin={onUnpin}
              onShare={onShare}
              onLineage={onLineage}
              onApprovalDecided={onApprovalDecided}
              onQuestionAnswered={onQuestionAnswered}
            />
          </div>
        ))}

        {showingOlder && (
          <button type="button" className="link-btn" style={{ alignSelf: "center", padding: "6px 0" }} onClick={() => void showNewest()}>
            There are newer replies · Show the newest
          </button>
        )}

        {visiblePendingReplies.map((p) => (
          <div key={p.clientId} className="thread-msg-slot">
            <OptimisticMessageRow
              inThread
              me={me}
              displayName={nameOf(people, me)}
              text={p.text}
              createdAt={p.createdAt}
              asAgent={p.asAgent}
              status={p.status === "sent" ? "sending" : p.status}
              showStartingIndicator={!p.resolvedTaskId || !streamingTaskIds.has(p.resolvedTaskId)}
              error={p.error}
              onRetry={() => void dispatchReply(p)}
              onEdit={() => {
                removeThreadPendingReply(p.me, p.rootMessageId, p.clientId);
                if (!isPersonal) chooseAudience(p.to);
                if (p.role) setRole(p.role);
                setCheckAnswer(p.checkAnswer);
                setText((prev) => {
                  if (!prev.trim()) return p.text;
                  if (prev.trim() === p.text.trim()) return prev;
                  return `${p.text}\n${prev}`;
                });
                window.setTimeout(() => inputRef.current?.focus(), 0);
              }}
              onDismiss={() => removeThreadPendingReply(p.me, p.rootMessageId, p.clientId)}
            />
          </div>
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

        {showAnswering && (
          <div className="thread-msg is-agent">
            <ThinkingState
              status="thinking"
              title={showAgentSteps ? "Thinking" : "Working"}
              showTimer={false}
              collapsible={false}
              steps={showAgentSteps ? [{ id: "thread-answering", label: "Agent is answering in this thread…", status: "active" }] : []}
            />
          </div>
        )}

        {typingInThread.length > 0 && (
          <div className="lbl" style={{ padding: "2px 4px", fontSize: 11.5 }} data-testid="thread-typing">
            {typingInThread.map((p) => p.display_name).join(", ")}{" "}
            {typingInThread.length === 1 ? "is" : "are"} typing…
          </div>
        )}
      </div>

      {!loadError && !readOnly && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendReply();
          }}
          className="thread-composer"
          style={{ position: "relative" }}
        >
          {mention && mentionCandidates.length > 0 && (
            <div className="review-mention-pop" role="listbox" aria-label="Mention suggestions">
              {mentionCandidates.map((item, i) => (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={i === mentionIdx}
                  className={cn("suggest-item", i === mentionIdx && "is-active")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyMention(item);
                  }}
                >
                  <span className="suggest-lbl">{item.label}</span>
                  <span className="suggest-det">{item.detail}</span>
                </button>
              ))}
            </div>
          )}

          {!isPersonal && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
              <div className="seg" role="radiogroup" aria-label="Thread recipient">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!willAskAgent}
                  className={cn(!willAskAgent && "on")}
                  onClick={() => chooseAudience("people")}
                >
                  <span>Message people</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={willAskAgent}
                  className={cn(willAskAgent && "on")}
                  onClick={() => chooseAudience("agent")}
                >
                  <span>Ask the agent</span>
                </button>
              </div>
              {willAskAgent && (
                <ModeSelect
                  className="version-select"
                  value={effectiveAudience.role ?? role}
                  onChange={setRole}
                />
              )}
            </div>
          )}

          {threadNotice && (
            <div
              className="composer-attachment-notice"
              role="status"
              data-testid="thread-visibility-notice"
            >
              <AlertTriangle size={13} className="shrink-0" />
              <span>{threadNotice}</span>
            </div>
          )}

          <textarea
            ref={inputRef}
            rows={2}
            value={text}
            onChange={(e) => {
              const v = e.target.value;
              setText(v);
              detectMention(v, e.target.selectionStart ?? v.length);
              signalTyping(v.trim().length > 0);
            }}
            onKeyDown={(e) => {
              if (mention && mentionCandidates.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setMentionIdx((i) => (i + 1) % mentionCandidates.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                  return;
                }
                if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                  e.preventDefault();
                  applyMention(mentionCandidates[mentionIdx] ?? mentionCandidates[0]!);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMention(null);
                  return;
                }
              }
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendReply();
              }
            }}
            placeholder={
              willAskAgent
                ? threadNotice
                  ? "Ask the agent (include any context it needs from earlier in this thread)…"
                  : "Ask the agent using context up to this message…"
                : "Reply to teammates, or @agent to ask the agent…"
            }
            aria-label={willAskAgent ? "Ask the agent in thread" : "Reply to teammates in thread"}
            className="thread-composer-input"
          />

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="lbl" style={{ fontSize: 11 }}>
              {effectiveAudience.triggeredByMention
                ? "The agent will answer"
                : willAskAgent
                  ? "The agent will answer"
                  : "The agent won't answer"}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {willAskAgent && (
                <CheckAnswerToggle
                  spaceId={spaceId}
                  checked={checkAnswer}
                  onChange={setCheckAnswer}
                />
              )}
              <Button type="submit" size="sm" variant={willAskAgent ? "accent" : "default"} disabled={!text.trim()}>
                {willAskAgent ? <Bot size={12} /> : <Send size={12} />}
                {willAskAgent ? "Ask agent" : "Send reply"}
              </Button>
            </div>
          </div>
        </form>
      )}
    </aside>
  );
}
