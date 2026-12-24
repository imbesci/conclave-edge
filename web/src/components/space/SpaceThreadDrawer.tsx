import {
  Bot,
  ChevronDown,
  ChevronRight,
  FileSearch,
  FileText,
  Link2,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api,
  ApiError,
  type Artifact,
  type Message,
  type Person,
  type PresenceViewer,
  type SourceCitation,
  type StreamDraft,
  type ThreadModelPref,
} from "@/lib/api";
import { searchApi } from "@/lib/search";
import {
  loadRoomAudience,
  previewAudience,
  reviewApi,
  saveRoomAudience,
  type AudienceMode,
  type ReviewRole,
} from "@/lib/review";
import { cn, groupCitations, nameOf, time } from "@/lib/utils";
import { Avatar, Button } from "../ui/primitives";
import { CheckAnswerToggle } from "../verification/CheckAnswerToggle";
import type { CitationTarget } from "../viewers/CitationDrawer";
import { Markdown } from "../viewers/Markdown";
import { LiveStreamCard } from "./Feed";

type SpaceThreadDrawerProps = {
  spaceId: string;
  me: string;
  spaceKind?: "personal" | "private" | "division";
  rootMessage: Message;
  focusMessageId?: string | null;
  replyCountHint?: number;
  liveMessageTick?: number;
  focusReplyId?: string | null;
  people: Person[];
  files: Artifact[];
  typingInThread?: PresenceViewer[];
  modelPref: ThreadModelPref;
  streams: StreamDraft[];
  onTypingChange?: (typing: boolean) => void;
  onClose: () => void;
  onReplied: () => void;
  onThreadSeen?: (rootId: string, stamp?: string | null) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
};

export function SpaceThreadDrawer({
  spaceId,
  me,
  spaceKind,
  rootMessage,
  focusMessageId,
  replyCountHint,
  liveMessageTick = 0,
  focusReplyId = null,
  people,
  files,
  typingInThread = [],
  modelPref,
  streams,
  onTypingChange,
  onClose,
  onReplied,
  onThreadSeen,
  onOpenArtifact,
  onInspectCitation,
  onOpenTask,
  onCancelTask,
}: SpaceThreadDrawerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fetchSeqRef = useRef(0);
  const typingTimerRef = useRef<number | undefined>(undefined);
  const typingOnRef = useRef(false);

  const isPersonal = spaceKind === "personal";

  const [replies, setReplies] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [audience, setAudience] = useState<AudienceMode>(() =>
    loadRoomAudience(me, spaceId, spaceKind, people.length),
  );
  const [role, setRole] = useState<ReviewRole>("lead");
  const [checkAnswer, setCheckAnswer] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [rootExpanded, setRootExpanded] = useState(false);
  const effectiveFocusId = focusMessageId ?? focusReplyId ?? null;
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(effectiveFocusId);
  const focusScrolledRef = useRef<string | null>(null);

  // @mention autocomplete inside thread composer
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const rootText = String(rootMessage.body?.text ?? rootMessage.body?.prompt ?? "").trim();
  const rootAuthorName =
    rootMessage.kind === "agent"
      ? rootMessage.author && rootMessage.author !== "agent"
        ? `Agent · ${rootMessage.author}`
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
    setAudience(loadRoomAudience(me, spaceId, spaceKind, people.length));
    inputRef.current?.focus();
  }, [me, spaceId, spaceKind, people.length, rootMessage.message_id]);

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
      if (effectiveFocusId && !list.some((m) => m.message_id === effectiveFocusId)) {
        try {
          const around = await searchApi.messagesPage(spaceId, {
            around: effectiveFocusId,
            threadRootId: rootMessage.message_id,
            limit: 60,
          });
          if (fetchSeqRef.current !== seq) return;
          list = around.messages;
        } catch {
          /* keep default thread replies */
        }
      }
      const filtered = list.filter((m) => m.message_id !== rootMessage.message_id);
      setReplies(filtered);
      setLoadError(null);
      setLoading(false);
      const latest = filtered[filtered.length - 1]?.created_at ?? rootMessage.last_reply_at;
      onThreadSeen?.(rootMessage.message_id, latest);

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

  const hasActiveRun = pendingTaskIds.length > 0 || streams.length > 0;

  // Immediate refresh whenever room live updates arrive or reply_count changes
  useEffect(() => {
    void fetchReplies();
  }, [fetchReplies, replyCountHint, liveMessageTick]);

  useEffect(() => {
    const intervalMs = hasActiveRun ? 1500 : 8000;
    const timer = window.setInterval(() => {
      void fetchReplies();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [fetchReplies, hasActiveRun]);

  // Poll pending task statuses so failed/cancelled runs stop spinning cleanly
  useEffect(() => {
    if (pendingTaskIds.length === 0) return;
    let active = true;
    const check = async () => {
      const doneIds = new Set<string>();
      const failedIds: string[] = [];
      await Promise.allSettled(
        pendingTaskIds.map(async (tid) => {
          try {
            const st = await api.run(tid);
            if (["done", "completed", "failed", "cancelled", "canceled"].includes(st.status)) {
              doneIds.add(tid);
              if (st.status === "failed") failedIds.push(tid);
            }
          } catch {
            /* ignore transient */
          }
        }),
      );
      if (active && doneIds.size > 0) {
        setPendingTaskIds((prev) => prev.filter((id) => !doneIds.has(id)));
        await fetchReplies();
        if (failedIds.length > 0) toast.error("Agent run in thread failed");
      }
    };
    const timer = window.setInterval(() => void check(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pendingTaskIds, fetchReplies]);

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

  const mentionCandidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    const items = [
      ...people
        .filter((p) => p.principal_id !== me)
        .map((p) => ({ key: p.principal_id, label: `@${p.principal_id}`, detail: p.display_name })),
      { key: "agent", label: "@agent", detail: "Ask the agent to answer" },
      { key: "analyst", label: "@analyst", detail: "Sandbox & models" },
      { key: "researcher", label: "@researcher", detail: "Search & docs" },
      { key: "reviewer", label: "@reviewer", detail: "Audit & checks" },
    ];
    return items
      .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mention, people, me]);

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

  const sendReply = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    signalTyping(false);
    try {
      const res = await reviewApi.sendMessage(spaceId, {
        text: trimmed,
        to: isPersonal ? "agent" : audience,
        role: willAskAgent ? (effectiveAudience.role ?? role) : null,
        thread_root_id: rootMessage.message_id,
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
        check_answer: willAskAgent ? checkAnswer : false,
      });
      setText("");
      setCheckAnswer(false);
      setMention(null);
      if (res.to === "agent" && res.run?.task_id) {
        setPendingTaskIds((prev) =>
          prev.includes(res.run.task_id) ? prev : [...prev, res.run.task_id],
        );
      }
      await fetchReplies();
      onReplied();
      scrollToBottom();
    } catch (err) {
      toast.error((err as Error).message || "Could not send reply");
    } finally {
      setSending(false);
    }
  };

  const copyThreadLink = () => {
    const url = `${window.location.origin}/spaces/${encodeURIComponent(spaceId)}/messages/${encodeURIComponent(rootMessage.message_id)}?thread=${encodeURIComponent(rootMessage.message_id)}`;
    void navigator.clipboard
      ?.writeText(url)
      .then(() => toast.success("Thread link copied"))
      .catch(() => toast.error("Could not copy link"));
  };

  const streamingTaskIds = useMemo(() => new Set(streams.map((s) => s.task_id)), [streams]);
  const unstreamedPendingIds = useMemo(
    () => pendingTaskIds.filter((id) => !streamingTaskIds.has(id)),
    [pendingTaskIds, streamingTaskIds],
  );

  const isLongRoot = rootText.length > 240;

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
              : "Replies stay here · agent sees context up to this message"}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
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
              content={
                isLongRoot && !rootExpanded
                  ? `${rootText.slice(0, 240).trimEnd()}…`
                  : rootText
              }
            />
          </div>
        </div>

        {loading && <div className="lbl">Loading replies…</div>}
        {loadError && (
          <div className="alert-box" role="alert">
            {loadError}
          </div>
        )}

        {!loading && !loadError && replies.length === 0 && streams.length === 0 && unstreamedPendingIds.length === 0 && (
          <div className="thread-empty-hint">
            <MessageSquare size={14} className="text-blue-500 shrink-0" />
            <div>
              {isPersonal
                ? "Ask a follow-up here without cluttering the main session. The agent sees the conversation up to this message."
                : "Discuss this with teammates or ask the agent a follow-up without cluttering the main room."}
            </div>
          </div>
        )}

        {replies.map((m) => {
          const isAgent = m.kind === "agent";
          const isTaskPrompt = m.kind === "task";
          const msgText = isTaskPrompt
            ? String(m.body?.prompt ?? m.body?.text ?? "")
            : String(m.body?.text ?? "");
          const thinking =
            isAgent && typeof m.body?.thinking === "string" && m.body.thinking.trim()
              ? m.body.thinking
              : null;
          const sources: SourceCitation[] =
            isAgent && Array.isArray(m.body?.sources) ? m.body.sources : [];
          const groupedCites = sources.length > 0 ? groupCitations(sources, files) : [];
          const arts = Array.isArray(m.body?.artifacts)
            ? (m.body.artifacts as { artifact_id: string; name: string; title?: string }[])
            : [];
          const authorLabel = isAgent
            ? m.author && m.author !== "agent"
              ? `Agent · ${m.author}`
              : "Conclave Agent"
            : String(m.body?.author_name || nameOf(people, m.author));

          return (
            <div
              key={m.message_id}
              id={`thread-msg-${m.message_id}`}
              data-message-id={m.message_id}
              data-highlighted={focusedReplyId === m.message_id ? "true" : undefined}
              className={cn(
                isAgent ? "thread-msg is-agent" : "thread-msg is-user",
                focusedReplyId === m.message_id && "is-search-focus msg-focus-ring",
              )}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                {isAgent && (
                  <span className="ai-avatar" style={{ width: 18, height: 18 }}>
                    <Sparkles size={10} />
                  </span>
                )}
                <strong style={{ fontSize: 12.5 }}>{authorLabel}</strong>
                {isTaskPrompt && (
                  <span className="lbl" style={{ fontSize: 10.5 }}>
                    asked agent
                  </span>
                )}
                <span className="lbl">{time(m.created_at)}</span>
              </div>

              {thinking && (
                <details className="thinking-box" style={{ marginBottom: 6 }}>
                  <summary>
                    <Sparkles size={11} />
                    Reasoning ({thinking.length.toLocaleString()} chars)
                  </summary>
                  <div className="thinking-md">
                    <Markdown content={thinking} />
                  </div>
                </details>
              )}

              <div style={{ fontSize: 13 }}>
                <Markdown content={msgText} />
              </div>

              {arts.length > 0 && onOpenArtifact && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6, minWidth: 0, maxWidth: "100%" }}>
                  {arts.map((a) => (
                    <button
                      key={a.artifact_id}
                      type="button"
                      className="chip"
                      title={a.title || a.name}
                      onClick={() => onOpenArtifact(a.artifact_id)}
                    >
                      <FileText size={11} />
                      <span>{a.title || a.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {groupedCites.length > 0 && onInspectCitation && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6, minWidth: 0, maxWidth: "100%" }}>
                  {groupedCites.map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      className="chip"
                      title={g.label}
                      onClick={() =>
                        onInspectCitation({
                          source: g.items[0]!,
                          allSources: g.items,
                          label: g.label,
                          artifactId: g.artifactId,
                          messageId: m.message_id,
                          taskId: m.task_id,
                        })
                      }
                    >
                      <FileSearch size={11} />
                      <span>{g.label}</span>
                      <span className="lbl">{g.badge}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {streams.map((draft) => (
          <LiveStreamCard
            key={draft.task_id}
            draft={draft}
            onOpenTask={onOpenTask ?? (() => undefined)}
            onCancel={onCancelTask ?? (() => undefined)}
          />
        ))}

        {unstreamedPendingIds.length > 0 && (
          <div className="thread-msg is-agent" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Loader2 size={13} className="animate-spin text-blue-500" />
            <span className="lbl">Agent is answering in this thread…</span>
          </div>
        )}

        {typingInThread.length > 0 && (
          <div className="lbl" style={{ padding: "2px 4px", fontSize: 11.5 }} data-testid="thread-typing">
            {typingInThread.map((p) => p.display_name).join(", ")}{" "}
            {typingInThread.length === 1 ? "is" : "are"} typing…
          </div>
        )}
      </div>

      {!loadError && (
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
              <div className="audience-switch" role="radiogroup" aria-label="Thread recipient">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!willAskAgent}
                  className={cn("audience-btn is-people", !willAskAgent && "is-on")}
                  onClick={() => chooseAudience("people")}
                >
                  <Users size={11} />
                  <span>Message people</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={willAskAgent}
                  className={cn("audience-btn", willAskAgent && "is-on")}
                  onClick={() => chooseAudience("agent")}
                >
                  <Bot size={11} />
                  <span>Ask the agent</span>
                </button>
              </div>
              {willAskAgent && (
                <select
                  aria-label="Thread agent role"
                  className="version-select"
                  style={{ height: 26, fontSize: 11.5 }}
                  value={effectiveAudience.role ?? role}
                  onChange={(e) => setRole(e.target.value as ReviewRole)}
                >
                  <option value="lead">@lead</option>
                  <option value="analyst">@analyst</option>
                  <option value="researcher">@researcher</option>
                  <option value="reviewer">@reviewer</option>
                </select>
              )}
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
                ? "Ask the agent using context up to this message…"
                : "Reply to teammates in this thread (type @agent to ask the agent)…"
            }
            aria-label={willAskAgent ? "Ask the agent in thread" : "Reply to teammates in thread"}
            className="thread-composer-input"
          />

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="lbl" style={{ fontSize: 11 }}>
              {effectiveAudience.triggeredByMention
                ? `Will ask @${effectiveAudience.role}`
                : willAskAgent
                  ? `Agent (@${effectiveAudience.role ?? role}) will answer`
                  : "Teammates only · agent won't answer"}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {willAskAgent && (
                <CheckAnswerToggle
                  spaceId={spaceId}
                  checked={checkAnswer}
                  onChange={setCheckAnswer}
                  disabled={sending}
                />
              )}
              <Button type="submit" size="sm" variant={willAskAgent ? "accent" : "default"} disabled={!text.trim() || sending}>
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
