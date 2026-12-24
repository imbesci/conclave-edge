import {
  Bot,
  ChevronDown,
  ChevronRight,
  FileSearch,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type Artifact,
  type Message,
  type Person,
  type SourceCitation,
  type StreamDraft,
  type ThreadModelPref,
} from "@/lib/api";
import { searchApi } from "@/lib/search";
import { cn, groupCitations, nameOf, time } from "@/lib/utils";
import { Avatar, Button } from "../ui/primitives";
import type { CitationTarget } from "../viewers/CitationDrawer";
import { Markdown } from "../viewers/Markdown";
import { LiveStreamCard } from "./Feed";

type SpaceThreadDrawerProps = {
  spaceId: string;
  spaceKind?: "personal" | "private" | "division";
  rootMessage: Message;
  focusMessageId?: string | null;
  replyCountHint?: number;
  people: Person[];
  files: Artifact[];
  modelPref: ThreadModelPref;
  streams: StreamDraft[];
  onClose: () => void;
  onReplied: () => void;
  onOpenArtifact?: (artifactId: string) => void;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
};

export function SpaceThreadDrawer({
  spaceId,
  spaceKind,
  rootMessage,
  focusMessageId,
  replyCountHint,
  people,
  files,
  modelPref,
  streams,
  onClose,
  onReplied,
  onOpenArtifact,
  onInspectCitation,
  onOpenTask,
  onCancelTask,
}: SpaceThreadDrawerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fetchSeqRef = useRef(0);
  const [replies, setReplies] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const [rootExpanded, setRootExpanded] = useState(false);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(focusMessageId ?? null);
  const focusScrolledRef = useRef<string | null>(null);

  const rootText = String(
    rootMessage.body?.text ?? rootMessage.body?.prompt ?? "",
  ).trim();
  const rootAuthorName =
    rootMessage.kind === "agent"
      ? rootMessage.author && rootMessage.author !== "agent"
        ? `Agent · ${rootMessage.author}`
        : "Conclave Agent"
      : String(rootMessage.body?.author_name || nameOf(people, rootMessage.author));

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
    setRootExpanded(false);
    inputRef.current?.focus();
  }, [spaceId, rootMessage.message_id]);

  const fetchReplies = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      let list = await api.messages(spaceId, rootMessage.message_id);
      if (fetchSeqRef.current !== seq) return;
      if (focusMessageId && !list.some((m) => m.message_id === focusMessageId)) {
        try {
          const around = await searchApi.messagesPage(spaceId, {
            around: focusMessageId,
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
      setLoading(false);

      // Clear any pending task IDs once their agent answer has landed in this thread
      const answeredTasks = new Set(
        filtered
          .filter((m) => m.kind === "agent" && m.task_id)
          .map((m) => m.task_id!),
      );
      if (answeredTasks.size > 0) {
        setPendingTaskIds((prev) => {
          const next = prev.filter((id) => !answeredTasks.has(id));
          return next.length === prev.length ? prev : next;
        });
      }
    } catch {
      if (fetchSeqRef.current === seq) setLoading(false);
    }
  }, [spaceId, rootMessage.message_id]);

  const hasActiveRun = pendingTaskIds.length > 0 || streams.length > 0;

  useEffect(() => {
    void fetchReplies();
    const intervalMs = hasActiveRun ? 1200 : 4000;
    const timer = window.setInterval(() => {
      void fetchReplies();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [fetchReplies, hasActiveRun, replyCountHint]);

  // Also check task status for pendingTaskIds so failed/cancelled runs stop spinning and surface errors cleanly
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
        if (failedIds.length > 0) {
          toast.error("Side-chat agent run failed");
        }
      }
    };
    const timer = window.setInterval(() => void check(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pendingTaskIds, fetchReplies]);

  useEffect(() => {
    if (focusMessageId && focusScrolledRef.current !== focusMessageId) {
      const target = scrollRef.current?.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(focusMessageId)}"]`,
      );
      if (target) {
        focusScrolledRef.current = focusMessageId;
        setFocusedReplyId(focusMessageId);
        target.scrollIntoView({ block: "center" });
        const timer = window.setTimeout(() => setFocusedReplyId(null), 3500);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    scrollToBottom();
  }, [replies.length, streams.length, scrollToBottom, focusMessageId]);

  const askAgent = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const res = await api.startRun(
        spaceId,
        trimmed,
        rootMessage.message_id,
        undefined,
        undefined,
        {
          model_id: modelPref.modelId,
          thinking_level: modelPref.thinkingLevel,
        },
      );
      setText("");
      if (res?.task_id) {
        setPendingTaskIds((prev) =>
          prev.includes(res.task_id) ? prev : [...prev, res.task_id],
        );
      }
      await fetchReplies();
      onReplied();
      scrollToBottom();
    } catch (err) {
      toast.error((err as Error).message || "Could not ask agent in side chat");
    } finally {
      setSending(false);
    }
  };

  const postNote = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await api.post(spaceId, trimmed, rootMessage.message_id);
      setText("");
      await fetchReplies();
      onReplied();
      scrollToBottom();
    } catch (err) {
      toast.error((err as Error).message || "Could not post note");
    } finally {
      setSending(false);
    }
  };

  const streamingTaskIds = useMemo(
    () => new Set(streams.map((s) => s.task_id)),
    [streams],
  );
  const unstreamedPendingIds = useMemo(
    () => pendingTaskIds.filter((id) => !streamingTaskIds.has(id)),
    [pendingTaskIds, streamingTaskIds],
  );

  const isLongRoot = rootText.length > 240;

  return (
    <aside
      className="aside thread-drawer"
      data-testid="conclave-thread-drawer"
      aria-label="Side-panel agent chat"
    >
      <div className="drawer-head">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Bot size={14} className="text-blue-500 shrink-0" />
            <strong>Side chat</strong>
            {replies.length > 0 && (
              <span className="lbl">
                {replies.length} {replies.length === 1 ? "msg" : "msgs"}
              </span>
            )}
          </div>
          <div className="lbl" style={{ fontSize: 11, marginTop: 1 }}>
            Agent uses session context up to this point
          </div>
        </div>
        <Button size="icon" variant="ghost" aria-label="Close side chat" onClick={onClose}>
          <X size={14} />
        </Button>
      </div>

      <div ref={scrollRef} className="thread-drawer-scroll">
        {/* Anchored cutoff message */}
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

        {loading && <div className="lbl">Loading side chat…</div>}

        {!loading && replies.length === 0 && streams.length === 0 && unstreamedPendingIds.length === 0 && (
          <div className="thread-empty-hint">
            <Sparkles size={14} className="text-blue-500 shrink-0" />
            <div>
              Ask a follow-up or clarification here without cluttering the main session. The
              agent sees the conversation up to this message.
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
              data-message-id={m.message_id}
              data-highlighted={focusedReplyId === m.message_id ? "true" : undefined}
              className={cn(
                isAgent ? "thread-msg is-agent" : "thread-msg is-user",
                focusedReplyId === m.message_id && "is-search-focus",
              )}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                {isAgent && (
                  <span className="ai-avatar" style={{ width: 18, height: 18 }}>
                    <Sparkles size={10} />
                  </span>
                )}
                <strong style={{ fontSize: 12.5 }}>{authorLabel}</strong>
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
            <span className="lbl">Agent is analyzing context up to this message…</span>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askAgent();
        }}
        className="thread-composer"
      >
        <textarea
          ref={inputRef}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void askAgent();
            }
          }}
          placeholder="Ask the agent using context up to this point…"
          aria-label="Ask the agent in side chat"
          className="thread-composer-input"
        />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
          <span className="lbl" style={{ fontSize: 11 }}>
            Enter to ask · Shift+Enter for newline
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            {spaceKind && spaceKind !== "personal" && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!text.trim() || sending}
                title="Post a plain comment without invoking the agent"
                onClick={() => void postNote()}
              >
                <MessageSquare size={12} />
                Note
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              variant="accent"
              disabled={!text.trim() || sending}
            >
              <Send size={12} />
              Ask agent
            </Button>
          </div>
        </div>
      </form>
    </aside>
  );
}
