import {
  Check,
  Code2,
  FileSearch,
  GitBranch,
  Hash,
  Lock,
  PanelRight,
  Pencil,
  ShieldCheck,
  Sparkles,
  Upload,
  User,
  UserPlus,
  Wand2,
  X,
} from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  api,
  getCachedSpace,
  getCacheEpoch,
  live,
  loadThreadModelPref,
  saveThreadModelPref,
  setCachedSpace,
  type Approval,
  type Artifact,
  type ChannelBinding,
  type LiveHandle,
  type LiveUpdate,
  type Message,
  type ModelsCatalog,
  type PresenceViewer,
  type RoomMemory,
  type Skill,
  type Space,
  type SpaceDetail,
  type SpaceTaskSummary,
  type StreamDraft,
  type StreamEvent,
  type ThreadModelPref,
} from "@/lib/api";
import { reviewApi, type AudienceMode } from "@/lib/review";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { ArtifactDrawer, type ArtifactDrawerHandle } from "../viewers/ArtifactDrawer";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";
import { LiveStreamCard, MessageRow } from "./Feed";
import { SpaceAside } from "./SpaceAside";
import {
  SpaceComposer,
  type AgentRole,
  type SpaceComposerHandle,
} from "./SpaceComposer";
import { SpaceInviteModal } from "./SpaceInviteModal";
import { SpaceShareDrawer } from "./SpaceShareDrawer";
import { SpaceThreadDrawer } from "./SpaceThreadDrawer";

export type SpaceViewHandle = {
  confirmDiscardIfDirty: () => boolean;
  reconnectLive: () => void;
};

type SpaceViewProps = {
  spaceId: string;
  initialArtifactId?: string;
  /** Open the feed at this message (a link from search, a notification or a monitor). */
  focusMessageId?: string;
  me: string;
  allSpaces: Space[];
  modelsCatalog?: ModelsCatalog;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  onArtifactRouteChange?: (artifactId: string | undefined) => void;
  onOpenTask: (taskId: string) => void;
  onLeftSpace: () => void;
  onAuthExpired: () => void;
  onSpaceMissing?: () => void;
};

function reduceStreamEvent(
  prev: Record<string, StreamDraft>,
  ev: StreamEvent,
): Record<string, StreamDraft> {
  const id = ev.task_id;
  if (!id) return prev;
  if (ev.kind === "clear") {
    if (!(id in prev)) return prev;
    const next = { ...prev };
    delete next[id];
    return next;
  }
  const cur: StreamDraft = prev[id] ?? {
    task_id: id,
    role: ev.role || "lead",
    thread_root_id: ev.thread_root_id ?? null,
    text: "",
    thinking: "",
    activities: [],
    steers: [],
    seq: 0,
    updatedAt: Date.now(),
  };
  const threadRootId = ev.thread_root_id ?? cur.thread_root_id ?? null;
  if (ev.kind === "snapshot") {
    return {
      ...prev,
      [id]: {
        task_id: id,
        role: ev.role || cur.role,
        thread_root_id: threadRootId,
        text: ev.text ?? cur.text,
        thinking: ev.thinking ?? cur.thinking,
        activities: ev.activities ?? cur.activities,
        steers: ev.steers ?? cur.steers,
        seq: ev.seq ?? cur.seq,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "token") {
    if (ev.seq && ev.seq <= cur.seq && !ev.reset) return prev;
    return {
      ...prev,
      [id]: {
        ...cur,
        role: ev.role || cur.role,
        thread_root_id: threadRootId,
        text: ev.reset ? (ev.delta ?? "") : cur.text + (ev.delta ?? ""),
        seq: ev.seq ?? cur.seq,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "thinking") {
    return {
      ...prev,
      [id]: {
        ...cur,
        thread_root_id: threadRootId,
        thinking: ev.reset ? (ev.delta ?? "") : cur.thinking + (ev.delta ?? ""),
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "activity" && ev.step_id) {
    const idx = cur.activities.findIndex((a) => a.step_id === ev.step_id);
    const item = {
      step_id: ev.step_id,
      tool: ev.tool ?? "",
      label: ev.label ?? "",
      role: ev.role ?? cur.role,
      status: ev.status ?? "running",
      args_preview: ev.args_preview,
      detail: ev.detail,
      error: ev.error,
    };
    const nextActs =
      idx >= 0
        ? cur.activities.map((a, i) => (i === idx ? { ...a, ...item } : a))
        : [...cur.activities, item];
    return {
      ...prev,
      [id]: { ...cur, activities: nextActs, updatedAt: Date.now() },
    };
  }
  if (ev.kind === "steer" && ev.steer_id) {
    const idx = cur.steers.findIndex((s) => s.steer_id === ev.steer_id);
    const item = {
      steer_id: ev.steer_id,
      author: ev.author ?? "",
      text: ev.text ?? "",
      mode: ev.mode,
      applied: Boolean(ev.applied),
    };
    const nextSteers =
      idx >= 0
        ? cur.steers.map((s, i) => (i === idx ? { ...s, ...item } : s))
        : [...cur.steers, item];
    return {
      ...prev,
      [id]: { ...cur, steers: nextSteers, updatedAt: Date.now() },
    };
  }
  return prev;
}

function mergeIncrementalMessages(
  prev: Message[],
  incoming: Message[],
): Message[] {
  if (incoming.length === 0) return prev;
  const byId = new Map<string, Message>();
  for (const m of prev) byId.set(m.message_id, m);
  let changed = false;
  for (const m of incoming) {
    const existing = byId.get(m.message_id);
    if (!existing) {
      byId.set(m.message_id, m);
      changed = true;
    } else if (
      existing.reply_count !== m.reply_count ||
      existing.last_reply_at !== m.last_reply_at ||
      existing.last_reply_by !== m.last_reply_by ||
      existing.created_at !== m.created_at ||
      existing.body !== m.body
    ) {
      byId.set(m.message_id, { ...existing, ...m });
      changed = true;
    }
  }
  if (!changed) return prev;
  return Array.from(byId.values()).sort((a, b) => {
    if (a.created_at < b.created_at) return -1;
    if (a.created_at > b.created_at) return 1;
    return a.message_id.localeCompare(b.message_id);
  });
}

const STARTERS: Record<
  "personal" | "private" | "division",
  { title: string; subtitle: string; role: AgentRole; prompt: string }[]
> = {
  personal: [
    {
      title: "Synthesize uploaded filings",
      subtitle: "Cross-check PDFs & spreadsheets with cited passages",
      role: "researcher",
      prompt:
        "Summarize the key financial highlights, risks, and open questions across the files and warehouse records available to me, citing each source.",
    },
    {
      title: "Run sandbox sensitivity model",
      subtitle: "Build a Python scenario table & interactive chart",
      role: "analyst",
      prompt:
        "Using the Python sandbox, build a base / downside / upside sensitivity table and render a comparison chart artifact.",
    },
    {
      title: "Draft executive memo",
      subtitle: "Create a structured DOCX brief ready for review",
      role: "lead",
      prompt:
        "Draft an executive decision memo covering thesis, key metrics, downside risks, and recommended next steps with citations.",
    },
  ],
  private: [
    {
      title: "Room deal briefing",
      subtitle: "Pull warehouse & research facts cleared for every member",
      role: "researcher",
      prompt:
        "@researcher Compile a briefing using only sources permitted for everyone in this space, highlighting key exposures and open risks.",
    },
    {
      title: "Model & chart in sandbox",
      subtitle: "Produce shareable interactive charts or Excel workbooks",
      role: "analyst",
      prompt:
        "@analyst Analyze our uploaded room files in the Python sandbox and generate an interactive chart artifact.",
    },
    {
      title: "Audit claims & citations",
      subtitle: "Verify numbers against live sources before sharing",
      role: "reviewer",
      prompt:
        "@reviewer Audit our pinned notes and latest files for unsupported claims, missing citations, or calculation discrepancies.",
    },
  ],
  division: [
    {
      title: "Division exposure snapshot",
      subtitle: "Aggregate live division metrics and flag anomalies",
      role: "researcher",
      prompt:
        "@researcher Summarize current division exposures and flag any material changes or policy alerts with citations.",
    },
    {
      title: "Scenario stress test",
      subtitle: "Quantify tail-risk impact in Python sandbox",
      role: "analyst",
      prompt:
        "@analyst Run a stress-test comparison in the Python sandbox and output a chart plus structured findings.",
    },
    {
      title: "Compliance & policy check",
      subtitle: "Review deliverables before external export",
      role: "reviewer",
      prompt:
        "@reviewer Check our latest division artifacts for citation coverage and export-readiness.",
    },
  ],
};

export const SpaceView = forwardRef<SpaceViewHandle, SpaceViewProps>(
  function SpaceView(
    {
      spaceId,
      initialArtifactId,
      focusMessageId,
      me,
      allSpaces,
      modelsCatalog,
      onRefreshSpaces,
      onSelectSpace,
      onArtifactRouteChange,
      onOpenTask,
      onLeftSpace,
      onAuthExpired,
      onSpaceMissing,
    },
    ref,
  ) {
    const feedRef = useRef<HTMLDivElement>(null);
    const composerRef = useRef<SpaceComposerHandle>(null);
    const artifactDrawerRef = useRef<ArtifactDrawerHandle>(null);
    const liveRef = useRef<LiveHandle | null>(null);
    const probeTimesRef = useRef<number[]>([]);
    const lastSpaceIdRef = useRef<string>("");
    const pinningIdsRef = useRef<Set<string>>(new Set());
    const callbacksRef = useRef({
      onRefreshSpaces,
      onAuthExpired,
      onSpaceMissing,
    });
    callbacksRef.current = { onRefreshSpaces, onAuthExpired, onSpaceMissing };

    const initialCache = getCachedSpace(spaceId);

    const [space, setSpace] = useState<SpaceDetail | undefined>(initialCache?.space);
    const [messages, setMessages] = useState<Message[]>(initialCache?.messages ?? []);
    const [files, setFiles] = useState<Artifact[]>(initialCache?.files ?? []);
    const [memories, setMemories] = useState<RoomMemory[]>(initialCache?.memories ?? []);
    const [tasks, setTasks] = useState<SpaceTaskSummary[]>(initialCache?.tasks ?? []);
    const [approvals, setApprovals] = useState<Approval[]>([]);
    const [presence, setPresence] = useState<PresenceViewer[]>(initialCache?.presence ?? []);
    const [typing, setTyping] = useState<PresenceViewer[]>([]);
    const [bindings, setBindings] = useState<ChannelBinding[]>(initialCache?.bindings ?? []);
    const [skills, setSkills] = useState<Skill[]>(initialCache?.skills ?? []);
    const [streams, setStreams] = useState<Record<string, StreamDraft>>({});

    const [loadingSpace, setLoadingSpace] = useState(!initialCache?.space);
    const [loadError, setLoadError] = useState<string | undefined>(undefined);
    const [sending, setSending] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [dragOver, setDragOver] = useState(false);

    // Inline personal session rename
    const [renaming, setRenaming] = useState(false);
    const [renameDraft, setRenameDraft] = useState("");

    // Right panels & modals
    const [asideOpen, setAsideOpen] = useState(true);
    const [mobileAsideOpen, setMobileAsideOpen] = useState(false);
    const [activeArtifact, setActiveArtifact] = useState<{
      id: string;
      page?: number | null;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>(null);
    const [citationTarget, setCitationTarget] = useState<CitationTarget | null>(null);
    const [shareMessage, setShareMessage] = useState<Message | null>(null);
    const [threadRoot, setThreadRoot] = useState<Message | null>(null);
    const [focusReplyId, setFocusReplyId] = useState<string | null>(null);
    const [focusedFeedMessageId, setFocusedFeedMessageId] = useState<string | null>(null);
    const [liveReviewTick, setLiveReviewTick] = useState(0);
    const [liveMessageTick, setLiveMessageTick] = useState(0);
    const [threadSeen, setThreadSeen] = useState<Record<string, string>>(() => {
      try {
        const raw = localStorage.getItem(`conclave.threadSeen.${me}`);
        return raw ? (JSON.parse(raw) as Record<string, string>) : {};
      } catch {
        return {};
      }
    });
    const [divergeMessage, setDivergeMessage] = useState<Message | null>(null);
    const [divergePrompt, setDivergePrompt] = useState("");
    const [divergeName, setDivergeName] = useState("");
    const [diverging, setDiverging] = useState(false);
    const [inviteOpen, setInviteOpen] = useState(false);
    const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
    const [lineageReq, setLineageReq] = useState<{
      messageId?: string;
      artifactId?: string;
      taskId?: string;
    } | null>(null);

    // Per-thread model & thinking preference
    const provider = modelsCatalog?.provider ?? "openrouter";
    const [modelPref, setModelPref] = useState<ThreadModelPref>(() =>
      loadThreadModelPref(me, spaceId, provider),
    );

    useEffect(() => {
      setModelPref(loadThreadModelPref(me, spaceId, provider));
    }, [me, spaceId, provider]);

    const handleModelPrefChange = (next: ThreadModelPref) => {
      setModelPref(next);
      saveThreadModelPref(me, spaceId, next);
    };

    const confirmDiscardIfDirty = useCallback((): boolean => {
      if (artifactDrawerRef.current) {
        return artifactDrawerRef.current.confirmDiscardIfDirty();
      }
      return true;
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        confirmDiscardIfDirty,
        reconnectLive: () => liveRef.current?.reconnect(),
      }),
      [confirmDiscardIfDirty],
    );

    // Auto-scroll feed when messages/streams arrive if already near bottom
    const scrollToBottom = useCallback((force = false) => {
      const el = feedRef.current;
      if (!el) return;
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (force || dist < 160) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      }
    }, []);

    const refreshSpaceData = useCallback(
      async (sid: string) => {
        const ep = getCacheEpoch();
        try {
          const [sp, msgs] = await Promise.all([api.space(sid), api.messages(sid)]);
          if (lastSpaceIdRef.current !== sid) return;
          setSpace(sp);
          setMessages(msgs);
          setLoadingSpace(false);
          setLoadError(undefined);
          setCachedSpace(sid, { space: sp, messages: msgs }, ep);
        } catch (err: any) {
          if (lastSpaceIdRef.current !== sid) return;
          setLoadingSpace(false);
          if (err?.status === 401) {
            callbacksRef.current.onAuthExpired();
            return;
          }
          if (err?.status === 404 || err?.status === 403) {
            setLoadError((err as Error).message || "Space unavailable.");
            callbacksRef.current.onSpaceMissing?.();
            return;
          }
          setLoadError((err as Error).message || "Could not load space.");
        }

        // Secondary data in parallel (non-blocking)
        void Promise.allSettled([
          api.artifacts(sid).then((f) => {
            if (lastSpaceIdRef.current !== sid) return;
            setFiles(f);
            setCachedSpace(sid, { files: f }, ep);
          }),
          api.memories(sid).then((m) => {
            if (lastSpaceIdRef.current !== sid) return;
            setMemories(m);
            setCachedSpace(sid, { memories: m }, ep);
          }),
          api.spaceTasks(sid).then((t) => {
            if (lastSpaceIdRef.current !== sid) return;
            setTasks(t);
            setCachedSpace(sid, { tasks: t }, ep);
          }),
          api.approvals().then((a) => {
            if (lastSpaceIdRef.current !== sid) return;
            setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
          }),
          api.channelBindings(sid).then((b) => {
            if (lastSpaceIdRef.current !== sid) return;
            setBindings(b);
            setCachedSpace(sid, { bindings: b }, ep);
          }),
          api.skills(sid).then((sk) => {
            if (lastSpaceIdRef.current !== sid) return;
            setSkills(sk);
            setCachedSpace(sid, { skills: sk }, ep);
          }),
        ]);
      },
      [],
    );

    const markThreadSeen = useCallback(
      (rootId: string, stamp?: string | null) => {
        const ts = stamp || new Date().toISOString();
        setThreadSeen((prev) => {
          if (prev[rootId] && prev[rootId]! >= ts) return prev;
          const next = { ...prev, [rootId]: ts };
          try {
            localStorage.setItem(`conclave.threadSeen.${me}`, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          return next;
        });
      },
      [me],
    );

    const isThreadUnread = useCallback(
      (m: Message) => {
        if (!m.reply_count || !m.last_reply_at) return false;
        if (threadRoot?.message_id === m.message_id) return false;
        if (m.last_reply_by === me) return false;
        const seen = threadSeen[m.message_id];
        return !seen || m.last_reply_at > seen;
      },
      [me, threadRoot?.message_id, threadSeen],
    );

    // Hydrate + load + subscribe to live WebSocket when spaceId changes
    useEffect(() => {
      lastSpaceIdRef.current = spaceId;
      const cached = getCachedSpace(spaceId);
      setSpace(cached?.space);
      setMessages(cached?.messages ?? []);
      setFiles(cached?.files ?? []);
      setMemories(cached?.memories ?? []);
      setTasks(cached?.tasks ?? []);
      setPresence(cached?.presence ?? []);
      setBindings(cached?.bindings ?? []);
      setSkills(cached?.skills ?? []);
      setTyping([]);
      setStreams({});
      setLoadingSpace(!cached?.space);
      setLoadError(undefined);
      const urlParams = new URLSearchParams(window.location.search);
      setActiveArtifact(
        initialArtifactId
          ? {
              id: initialArtifactId,
              commentId: urlParams.get("comment"),
              reviewId: urlParams.get("review"),
            }
          : null,
      );
      setCitationTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusReplyId(null);
      setFocusedFeedMessageId(null);
      setDivergeMessage(null);
      setDivergePrompt("");
      setDivergeName("");
      setInviteOpen(false);
      setDiffReq(null);
      setLineageReq(null);
      setRenaming(false);

      void refreshSpaceData(spaceId).then(() => scrollToBottom(true));

      const handle = live(spaceId, (u: LiveUpdate) => {
        if (lastSpaceIdRef.current !== spaceId) return;
        const ep = getCacheEpoch();
        if (u.closedCode === 4401) {
          // Bounded backoff: at most 2 probes in 10 seconds before triggering reauth overlay
          const now = Date.now();
          probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10_000);
          if (probeTimesRef.current.length >= 2) {
            callbacksRef.current.onAuthExpired();
            return;
          }
          probeTimesRef.current.push(now);
          void api
            .me()
            .then(() => {
              if (lastSpaceIdRef.current === spaceId) handle.reconnect();
            })
            .catch(() => callbacksRef.current.onAuthExpired());
          return;
        }
        if (u.closedCode === 4403 || u.closedCode === 4404) {
          callbacksRef.current.onSpaceMissing?.();
          return;
        }
        if (u.reconnected) {
          void refreshSpaceData(spaceId);
          return;
        }
        if (u.messages && u.messages.length > 0) {
          setLiveMessageTick((n) => n + 1);
          setMessages((prev) => {
            const merged = mergeIncrementalMessages(prev, u.messages!);
            setCachedSpace(spaceId, { messages: merged }, ep);
            return merged;
          });
          scrollToBottom();
          // Clear any finished stream drafts whose agent answer just landed
          const answeredTaskIds = new Set(
            u.messages
              .filter((m) => m.kind === "agent" && m.task_id)
              .map((m) => m.task_id!),
          );
          if (answeredTaskIds.size > 0) {
            setStreams((prev) => {
              let changed = false;
              const next = { ...prev };
              for (const tid of answeredTaskIds) {
                if (tid in next) {
                  delete next[tid];
                  changed = true;
                }
              }
              return changed ? next : prev;
            });
            void api.spaceTasks(spaceId).then((t) => {
              if (lastSpaceIdRef.current === spaceId) setTasks(t);
            });
            callbacksRef.current.onRefreshSpaces();
          }
        }
        if (u.approvals) {
          setApprovals(u.approvals);
          callbacksRef.current.onRefreshSpaces();
        }
        if (u.files) {
          setFiles(u.files);
          setCachedSpace(spaceId, { files: u.files }, ep);
        }
        if (u.memories) {
          setMemories(u.memories);
          setCachedSpace(spaceId, { memories: u.memories }, ep);
        }
        if (u.presence) {
          setPresence(u.presence);
        }
        if (u.typing) {
          setTyping(u.typing.filter((p) => p.principal_id !== me));
        }
        if (u.stream) {
          setStreams((prev) => reduceStreamEvent(prev, u.stream!));
          scrollToBottom();
        }
        if (u.event === "comment" || u.event === "review") {
          setLiveReviewTick((n) => n + 1);
        }
      });

      liveRef.current = handle;
      return () => {
        handle.close();
        if (liveRef.current === handle) liveRef.current = null;
      };
    }, [spaceId, me, refreshSpaceData, scrollToBottom]);

    // Sync artifact drawer when URL changes (e.g., browser Back/Forward)
    useEffect(() => {
      const urlParams = new URLSearchParams(window.location.search);
      const commentId = urlParams.get("comment");
      const reviewId = urlParams.get("review");
      setActiveArtifact((prev) => {
        if (!initialArtifactId) return null;
        if (prev?.id === initialArtifactId && prev.commentId === commentId && prev.reviewId === reviewId) {
          return prev;
        }
        return { id: initialArtifactId, commentId, reviewId };
      });
    }, [initialArtifactId]);

    // Deep-link handling for `/spaces/:id/messages/:messageId` (and `?thread=...`)
    useEffect(() => {
      if (!focusMessageId) return;
      let cancelled = false;
      const urlParams = new URLSearchParams(window.location.search);
      const wantThread = Boolean(urlParams.get("thread"));

      void (async () => {
        try {
          let target = messages.find((m) => m.message_id === focusMessageId);
          if (!target) {
            target = await reviewApi.getMessage(spaceId, focusMessageId);
          }
          if (cancelled || !target) return;
          if (target.thread_root_id) {
            let root = messages.find((m) => m.message_id === target!.thread_root_id);
            if (!root) {
              root = await reviewApi.getMessage(spaceId, target.thread_root_id);
            }
            if (cancelled || !root) return;
            setThreadRoot(root);
            setFocusReplyId(target.message_id);
            markThreadSeen(root.message_id, target.created_at);
          } else {
            setFocusedFeedMessageId(target.message_id);
            requestAnimationFrame(() => {
              document.getElementById(`msg-${target!.message_id}`)?.scrollIntoView({
                behavior: "smooth",
                block: "center",
              });
            });
            if (wantThread) {
              setThreadRoot(target);
              setFocusReplyId(null);
              markThreadSeen(target.message_id, target.last_reply_at);
            }
          }
        } catch {
          if (!cancelled) toast.error("That message isn't available in this room.");
        }
      })();
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [spaceId, focusMessageId]);

    // Clear mobile context drawer on orientation/width expansion
    useEffect(() => {
      let lastW = window.innerWidth;
      const onResize = () => {
        const w = window.innerWidth;
        if (w !== lastW) {
          lastW = w;
          if (w > 740) setMobileAsideOpen(false);
        }
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }, []);

    // Unified single top-layer Escape cascade (ignore inside Office editor canvas)
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
        if (diffReq || lineageReq || inviteOpen) return;
        if (divergeMessage) {
          if (!diverging) {
            e.preventDefault();
            setDivergeMessage(null);
          }
          return;
        }
        if (citationTarget) {
          e.preventDefault();
          setCitationTarget(null);
          return;
        }
        if (shareMessage) {
          e.preventDefault();
          setShareMessage(null);
          return;
        }
        if (threadRoot) {
          e.preventDefault();
          setThreadRoot(null);
          return;
        }
        if (mobileAsideOpen) {
          e.preventDefault();
          setMobileAsideOpen(false);
          return;
        }
        if (composerRef.current?.dismissEscape()) return;
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [
      divergeMessage,
      diverging,
      diffReq,
      lineageReq,
      inviteOpen,
      citationTarget,
      shareMessage,
      threadRoot,
      mobileAsideOpen,
    ]);

    const taskStatusMap = useMemo(() => {
      const map: Record<string, string> = {};
      for (const t of tasks) map[t.task_id] = t.status;
      return map;
    }, [tasks]);

    const activeStreams = useMemo(() => Object.values(streams), [streams]);
    const mainStreams = useMemo(
      () => activeStreams.filter((d) => !d.thread_root_id),
      [activeStreams],
    );
    const threadStreams = useMemo(
      () =>
        threadRoot
          ? activeStreams.filter((d) => d.thread_root_id === threadRoot.message_id)
          : [],
      [activeStreams, threadRoot],
    );
    const liveThreadRoot = useMemo(() => {
      if (!threadRoot) return null;
      return messages.find((m) => m.message_id === threadRoot.message_id) ?? threadRoot;
    }, [messages, threadRoot]);
    const pinnedByMessageId = useMemo(() => {
      const map = new Map<string, RoomMemory>();
      for (const mem of memories) {
        if (mem.source_message_id && !map.has(mem.source_message_id)) {
          map.set(mem.source_message_id, mem);
        }
      }
      return map;
    }, [memories]);
    const activeTaskId = useMemo(() => {
      if (mainStreams.length > 0) return mainStreams[0]!.task_id;
      const running = tasks.find(
        (t) => !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
      );
      return running?.task_id ?? null;
    }, [mainStreams, tasks]);

    const handleSend = async (payload: {
      text: string;
      to: AudienceMode;
      asAgent: boolean;
      role: AgentRole;
      files: File[];
      existingArtifactIds: string[];
    }): Promise<boolean> => {
      setSending(true);
      try {
        const uploadedIds: string[] = [];
        if (payload.files.length > 0) {
          setUploading(true);
          for (const f of payload.files) {
            const up = await api.uploadFile(spaceId, f, {
              postMessage: !payload.asAgent && !payload.text,
            });
            uploadedIds.push(up.artifact_id);
          }
          setUploading(false);
        }

        const allArtifactIds = [...payload.existingArtifactIds, ...uploadedIds];

        if (payload.text) {
          await reviewApi.sendMessage(spaceId, {
            text: payload.text,
            to: payload.to,
            role: payload.role,
            artifact_ids: allArtifactIds.length ? allArtifactIds : undefined,
            model_id: modelPref.modelId,
            thinking_level: modelPref.thinkingLevel,
          });
        }
        void refreshSpaceData(spaceId);
        onRefreshSpaces();
        scrollToBottom(true);
        return true;
      } catch (err) {
        toast.error((err as Error).message || "Could not send message");
        return false;
      } finally {
        setSending(false);
        setUploading(false);
      }
    };

    const handleRunSkill = async (payload: {
      skill: Skill;
      values: Record<string, string>;
      extraNote: string;
      existingArtifactIds: string[];
    }): Promise<boolean> => {
      setSending(true);
      try {
        await api.runSkill(payload.skill.skill_id, {
          space_id: spaceId,
          values: payload.values,
          extra_note: payload.extraNote || undefined,
          artifact_ids: payload.existingArtifactIds.length
            ? payload.existingArtifactIds
            : undefined,
          model_id: modelPref.modelId,
          thinking_level: modelPref.thinkingLevel,
        });
        toast.success(`Started /${payload.skill.slug}`);
        void refreshSpaceData(spaceId);
        onRefreshSpaces();
        scrollToBottom(true);
        return true;
      } catch (err) {
        toast.error((err as Error).message || "Could not run skill");
        return false;
      } finally {
        setSending(false);
      }
    };

    const handleSteer = async (
      text: string,
      mode: "steer" | "follow_up" = "steer",
    ): Promise<boolean> => {
      if (!activeTaskId) return false;
      try {
        const res = await api.steerRun(
          activeTaskId,
          text,
          mode === "follow_up" ? "follow_up" : undefined,
        );
        const steerObj = res.steer;
        if (steerObj) {
          setStreams((prev) =>
            reduceStreamEvent(prev, {
              type: "stream",
              kind: "steer",
              task_id: activeTaskId,
              space_id: spaceId,
              steer_id: steerObj.steerId,
              author: steerObj.author || me,
              text: steerObj.text || text,
              mode: steerObj.mode || mode,
              applied: Boolean(steerObj.applied),
            }),
          );
        }
        toast.success(
          mode === "follow_up" ? "Follow-up queued for live agent" : "Steer sent to live agent",
        );
        return true;
      } catch (err) {
        toast.error((err as Error).message || "Could not steer run");
        return false;
      }
    };

    const handleRerun = async (m: Message) => {
      const originSpaceId =
        typeof m.body?.origin_space_id === "string" && m.body.origin_space_id
          ? m.body.origin_space_id
          : spaceId;
      let prompt =
        typeof m.body?.origin_prompt === "string" && m.body.origin_prompt.trim()
          ? m.body.origin_prompt.trim()
          : "";
      if (!prompt && m.task_id) {
        const taskMsg = messages.find(
          (x) => x.kind === "task" && x.task_id === m.task_id,
        );
        prompt = String(taskMsg?.body?.prompt ?? "").trim();
      }
      if (!prompt && m.task_id) {
        const taskSummary = tasks.find((t) => t.task_id === m.task_id);
        prompt = String(taskSummary?.prompt ?? "").trim();
      }
      if (!prompt) {
        toast.error("Could not find original prompt to regenerate");
        return;
      }
      const authorRole = (m.author || "").replace(/^agent:/, "");
      const role = ["lead", "analyst", "researcher", "reviewer"].includes(authorRole)
        ? authorRole
        : undefined;
      setSending(true);
      try {
        await api.startRun(originSpaceId, prompt, undefined, undefined, role, {
          model_id: modelPref.modelId,
          thinking_level: modelPref.thinkingLevel,
        });
        toast.success(
          originSpaceId !== spaceId ? "Re-run started in original room" : "Regenerating answer…",
        );
        if (originSpaceId !== spaceId) {
          onSelectSpace(originSpaceId);
        } else {
          void refreshSpaceData(spaceId);
          scrollToBottom(true);
        }
        onRefreshSpaces();
      } catch (err) {
        toast.error((err as Error).message || "Could not regenerate run");
      } finally {
        setSending(false);
      }
    };

    const handleCancelTask = async (taskId: string) => {
      try {
        await api.cancelRun(taskId);
        toast.success("Stopping agent run…");
        void refreshSpaceData(spaceId);
      } catch (err) {
        toast.error((err as Error).message || "Could not stop run");
      }
    };

    const handlePinMessage = async (m: Message) => {
      const existing = pinnedByMessageId.get(m.message_id);
      if (existing) {
        await handleUnpinMemory(existing.memory_id);
        return;
      }
      if (pinningIdsRef.current.has(m.message_id)) return;
      const text = String(m.body?.text ?? m.body?.prompt ?? "").trim();
      if (!text) return;
      const plainTitle = text
        .replace(/[#*_`>~[\]]+/g, "")
        .replace(/\s+/g, " ")
        .trim();
      const targetSpaceId = spaceId;
      const ep = getCacheEpoch();
      pinningIdsRef.current.add(m.message_id);
      try {
        const created = await api.createMemory(targetSpaceId, {
          title: plainTitle.slice(0, 64) + (plainTitle.length > 64 ? "…" : ""),
          body: text,
          source_message_id: m.message_id,
          task_id: m.task_id ?? undefined,
        });
        if (lastSpaceIdRef.current !== targetSpaceId) return;
        setMemories((prev) => {
          const next = [created, ...prev.filter((x) => x.memory_id !== created.memory_id)];
          setCachedSpace(targetSpaceId, { memories: next }, ep);
          return next;
        });
        toast.success("Pinned message to context");
      } catch (err) {
        toast.error((err as Error).message || "Could not pin message");
      } finally {
        pinningIdsRef.current.delete(m.message_id);
      }
    };

    const handleUnpinMemory = async (memoryId: string) => {
      const targetSpaceId = spaceId;
      const ep = getCacheEpoch();
      const removedItem = memories.find((x) => x.memory_id === memoryId);
      setMemories((prev) => {
        const optimistic = prev.filter((x) => x.memory_id !== memoryId);
        setCachedSpace(targetSpaceId, { memories: optimistic }, ep);
        return optimistic;
      });
      try {
        await api.deleteMemory(targetSpaceId, memoryId);
        if (lastSpaceIdRef.current === targetSpaceId) {
          toast.success("Removed from pinned context");
        }
      } catch (err) {
        if (lastSpaceIdRef.current === targetSpaceId && removedItem) {
          setMemories((prev) => {
            if (prev.some((x) => x.memory_id === removedItem.memory_id)) return prev;
            const restored = [removedItem, ...prev];
            setCachedSpace(targetSpaceId, { memories: restored }, ep);
            return restored;
          });
        }
        toast.error((err as Error).message || "Could not remove pinned note");
      }
    };

    const openDiverge = (m: Message) => {
      setDivergeMessage(m);
      setDivergePrompt("");
      setDivergeName("");
    };

    const submitDiverge = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!divergeMessage || diverging) return;
      setDiverging(true);
      const openingQuestion = divergePrompt.trim();
      let created: Awaited<ReturnType<typeof api.forkSpace>>;
      try {
        created = await api.forkSpace(spaceId, {
          up_to_message_id: divergeMessage.message_id,
          name: divergeName.trim() || undefined,
        });
      } catch (err) {
        toast.error((err as Error).message || "Could not diverge from this message");
        setDiverging(false);
        return;
      }

      // Fork succeeded: close modal and navigate immediately so a failed opening run never creates duplicate forks!
      setDivergeMessage(null);
      setDivergePrompt("");
      setDivergeName("");
      onRefreshSpaces();
      onSelectSpace(created.space_id);

      if (openingQuestion) {
        try {
          await api.startRun(
            created.space_id,
            openingQuestion,
            undefined,
            undefined,
            undefined,
            {
              model_id: modelPref.modelId,
              thinking_level: modelPref.thinkingLevel,
            },
          );
          toast.success(
            `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
          );
        } catch (err) {
          toast.warning(
            `Diverged into new session, but the opening question could not be sent: ${(err as Error).message || "try sending below"}`,
          );
        }
      } else {
        toast.success(
          `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
        );
      }
      setDiverging(false);
    };

    const handleUploadFromAside = async (list: FileList) => {
      setUploading(true);
      try {
        for (const f of Array.from(list)) {
          await api.uploadFile(spaceId, f, { postMessage: true });
        }
        toast.success(`Uploaded ${list.length} file${list.length === 1 ? "" : "s"}`);
        void refreshSpaceData(spaceId);
      } catch (err) {
        toast.error((err as Error).message || "Upload failed");
      } finally {
        setUploading(false);
      }
    };

    const handleLeaveSpace = async () => {
      if (!space) return;
      if (!window.confirm(`Leave "${space.name}"?`)) return;
      try {
        await api.leave(space.space_id);
        toast.success(`Left ${space.name}`);
        onRefreshSpaces();
        onLeftSpace();
      } catch (err) {
        toast.error((err as Error).message || "Could not leave space");
      }
    };

    const savePersonalRename = async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = renameDraft.trim();
      if (!space || !trimmed || trimmed === space.name) {
        setRenaming(false);
        return;
      }
      try {
        const updated = await api.updateSpace(space.space_id, { name: trimmed });
        setSpace((s) => (s ? { ...s, name: updated.name } : s));
        setRenaming(false);
        onRefreshSpaces();
      } catch (err) {
        toast.error((err as Error).message || "Could not rename session");
      }
    };

    const openArtifact = (id: string, page?: number | null) => {
      if (activeArtifact && activeArtifact.id !== id && !confirmDiscardIfDirty()) return;
      setCitationTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setMobileAsideOpen(false);
      setActiveArtifact({ id, page });
      onArtifactRouteChange?.(id);
    };

    const closeArtifact = () => {
      setActiveArtifact(null);
      onArtifactRouteChange?.(undefined);
    };

    const openCitation = (target: CitationTarget) => {
      if (activeArtifact && !confirmDiscardIfDirty()) return;
      if (activeArtifact || initialArtifactId) closeArtifact();
      setShareMessage(null);
      setThreadRoot(null);
      setMobileAsideOpen(false);
      setCitationTarget(target);
    };

    const openShare = (m: Message) => {
      if (activeArtifact && !confirmDiscardIfDirty()) return;
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setThreadRoot(null);
      setMobileAsideOpen(false);
      setShareMessage(m);
    };

    const openThread = (m: Message) => {
      if (activeArtifact && !confirmDiscardIfDirty()) return;
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setShareMessage(null);
      setMobileAsideOpen(false);
      setFocusReplyId(null);
      setThreadRoot(m);
      markThreadSeen(m.message_id, m.last_reply_at);
    };

    const mainTyping = useMemo(() => typing.filter((p) => !p.thread_root_id), [typing]);
    const threadTyping = useMemo(
      () =>
        liveThreadRoot
          ? typing.filter((p) => p.thread_root_id === liveThreadRoot.message_id)
          : [],
      [typing, liveThreadRoot],
    );

    const kindIcon =
      space?.kind === "personal" ? (
        <User size={15} className="text-muted-foreground" />
      ) : space?.kind === "division" ? (
        <Hash size={15} className="text-muted-foreground" />
      ) : (
        <Lock size={15} className="text-muted-foreground" />
      );

    const starters = STARTERS[space?.kind ?? "personal"];
    const enabledSkills = skills.filter((s) => s.enabled).slice(0, 5);
    const hasCustomRightDrawer = Boolean(
      citationTarget || activeArtifact || shareMessage || threadRoot,
    );

    return (
      <div
        className={cn("space-shell", dragOver && "is-dragover")}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files?.length) {
            composerRef.current?.stageFiles(e.dataTransfer.files);
          }
        }}
      >
        {dragOver && (
          <div className="drop-scrim">
            <div className="drop-scrim-card">
              <Upload size={24} className="text-blue-500" />
              <strong>Drop files to attach &amp; index in this space</strong>
              <span className="lbl">PDF, DOCX, XLSX, PPTX, CSV, Markdown, images</span>
            </div>
          </div>
        )}

        {/* Center workspace column */}
        <main className="space-main drop-host">
          {/* Header */}
          <header className="space-head head">
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
              {kindIcon}
              {renaming && space ? (
                <form
                  onSubmit={(e) => void savePersonalRename(e)}
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => setRenaming(false)}
                    style={{
                      height: 28,
                      borderRadius: 6,
                      border: "1px solid var(--ring)",
                      background: "var(--card)",
                      color: "var(--text)",
                      padding: "0 8px",
                      fontSize: 14,
                      fontWeight: 600,
                    }}
                  />
                  <Button type="submit" size="sm" variant="accent">
                    <Check size={12} />
                  </Button>
                </form>
              ) : (
                <h1 className="space-title truncate">
                  {space?.name ?? (loadingSpace ? "Loading…" : "Space")}
                </h1>
              )}

              {space?.kind === "personal" && !renaming && (
                <button
                  type="button"
                  className="icon-tiny"
                  title="Rename session"
                  aria-label="Rename session"
                  onClick={() => {
                    setRenameDraft(space.name);
                    setRenaming(true);
                  }}
                >
                  <Pencil size={12} />
                </button>
              )}

              {space && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <Badge variant="outline">e{space.current_epoch}</Badge>
                  {space.label_mode === "strict" && (
                    <Badge variant="warning">Strict IFC</Badge>
                  )}
                  {space.kind === "personal" && !hasCustomRightDrawer && (
                    <Badge variant="secondary" className="hide-sm">Private session</Badge>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {space?.kind === "private" && (
                <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>
                  <UserPlus size={13} />
                  Invite
                </Button>
              )}
              <Button
                size="sm"
                className="aside-toggle-btn"
                variant={asideOpen && !hasCustomRightDrawer ? "secondary" : "ghost"}
                aria-label="Toggle space context panel"
                onClick={() => {
                  if (window.innerWidth <= 960) {
                    setMobileAsideOpen((o) => !o);
                  } else if (hasCustomRightDrawer) {
                    if (activeArtifact && !confirmDiscardIfDirty()) return;
                    closeArtifact();
                    setCitationTarget(null);
                    setShareMessage(null);
                    setThreadRoot(null);
                    setAsideOpen(true);
                  } else {
                    setAsideOpen((o) => !o);
                  }
                }}
              >
                <PanelRight size={14} />
                <span className="hide-sm">Context</span>
              </Button>
            </div>
          </header>

          {/* Feed */}
          <section ref={feedRef} className="feed" aria-label="Space conversation">
            {loadError && (
              <div className="alert-box" style={{ margin: "16px auto", maxWidth: 640 }}>
                {loadError}
              </div>
            )}

            {!loadingSpace && !loadError && messages.length === 0 && mainStreams.length === 0 && space && (
              <div className="launchpad">
                <div className="launchpad-hero">
                  <div className="launchpad-badge">
                    <ShieldCheck size={13} />
                    <span>
                      {space.kind === "personal"
                        ? "Personal agent workspace · Scoped to your entitlements"
                        : space.kind === "division"
                          ? `Division space · Epoch e${space.current_epoch} · Intersection-checked`
                          : `Shared space · ${space.people.length} member${space.people.length === 1 ? "" : "s"} · Epoch e${space.current_epoch}`}
                    </span>
                  </div>
                  <h2>What should the agent tackle in {space.name}?</h2>
                  <p className="lbl">
                    Pick a mission starter below, choose a specialist mode in the composer
                    (<code>@lead</code>, <code>@analyst</code>, <code>@researcher</code>,{" "}
                    <code>@reviewer</code>), or drop files directly onto this window.
                  </p>
                </div>

                <div className="launchpad-grid">
                  {starters.map((st) => (
                    <button
                      key={st.title}
                      type="button"
                      className="launchpad-card"
                      onClick={() =>
                        composerRef.current?.setPromptAndFocus(st.prompt, st.role)
                      }
                    >
                      <div className="launchpad-card-top">
                        <Badge variant="accent">@{st.role}</Badge>
                        {st.role === "analyst" ? (
                          <Code2 size={14} className="text-muted-foreground" />
                        ) : st.role === "researcher" ? (
                          <FileSearch size={14} className="text-muted-foreground" />
                        ) : (
                          <Sparkles size={14} className="text-muted-foreground" />
                        )}
                      </div>
                      <div className="launchpad-card-title">{st.title}</div>
                      <div className="launchpad-card-sub">{st.subtitle}</div>
                    </button>
                  ))}
                </div>

                {enabledSkills.length > 0 && (
                  <div className="launchpad-skills">
                    <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Wand2 size={12} /> Quick skills:
                    </span>
                    {enabledSkills.map((sk) => (
                      <button
                        key={sk.skill_id}
                        type="button"
                        className="chip"
                        onClick={() =>
                          composerRef.current?.setPromptAndFocus(`/${sk.slug} `)
                        }
                      >
                        /{sk.slug}
                        <span className="lbl">{sk.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="feed-inner">
              {messages.map((m) => (
                <MessageRow
                  key={m.message_id}
                  message={m}
                  me={me}
                  people={space?.people ?? []}
                  files={files}
                  approvals={approvals}
                  taskStatuses={taskStatusMap}
                  modelsCatalog={modelsCatalog}
                  pinnedMemory={pinnedByMessageId.get(m.message_id)}
                  focused={focusedFeedMessageId === m.message_id}
                  threadUnread={isThreadUnread(m)}
                  onInspectCitation={openCitation}
                  onOpenArtifact={(id) => openArtifact(id)}
                  onOpenThread={openThread}
                  onOpenTask={onOpenTask}
                  onCancelTask={(tid) => void handleCancelTask(tid)}
                  onPin={(msg) => void handlePinMessage(msg)}
                  onUnpin={(memId) => void handleUnpinMemory(memId)}
                  onShare={openShare}
                  onDiverge={openDiverge}
                  onLineage={(msg) => setLineageReq({ messageId: msg.message_id })}
                  onApprovalDecided={() => {
                    const sid = spaceId;
                    void api.approvals().then((a) => {
                      if (lastSpaceIdRef.current !== sid) return;
                      setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
                    });
                    onRefreshSpaces();
                  }}
                  onRerun={(msg) => void handleRerun(msg)}
                />
              ))}

              {mainStreams.map((draft) => (
                <LiveStreamCard
                  key={draft.task_id}
                  draft={draft}
                  onOpenTask={onOpenTask}
                  onCancel={(tid) => void handleCancelTask(tid)}
                />
              ))}

              {mainTyping.length > 0 && (
                <div className="lbl" style={{ padding: "4px 6px" }}>
                  {mainTyping.map((p) => p.display_name).join(", ")}{" "}
                  {mainTyping.length === 1 ? "is" : "are"} typing…
                </div>
              )}
            </div>
          </section>

          {/* Composer */}
          <SpaceComposer
            ref={composerRef}
            me={me}
            space={space}
            skills={skills}
            files={files}
            activeTaskId={activeTaskId}
            sending={sending}
            uploading={uploading}
            modelsCatalog={modelsCatalog}
            modelPref={modelPref}
            onModelPrefChange={handleModelPrefChange}
            onTypingChange={(t) => liveRef.current?.sendTyping(t)}
            onSend={handleSend}
            onSteer={handleSteer}
            onCancelActive={
              activeTaskId ? () => void handleCancelTask(activeTaskId) : undefined
            }
            onRunSkill={handleRunSkill}
          />
        </main>

        {/* Mobile overlay scrim for right drawers */}
        {(mobileAsideOpen ||
          Boolean(citationTarget || shareMessage || liveThreadRoot)) && (
          <div
            className="mobile-nav-scrim show-mobile-only"
            aria-hidden="true"
            onClick={() => {
              setMobileAsideOpen(false);
              setCitationTarget(null);
              setShareMessage(null);
              setThreadRoot(null);
            }}
          />
        )}

        {/* Right contextual panel (priority: Citation > Artifact > Share > Thread > SpaceAside) */}
        {citationTarget ? (
          <CitationDrawer
            target={citationTarget}
            onClose={() => setCitationTarget(null)}
            onOpenArtifact={(id) => openArtifact(id)}
            onOpenLineage={(mid) => {
              setCitationTarget(null);
              setLineageReq({ messageId: mid });
            }}
          />
        ) : activeArtifact ? (
          <ArtifactDrawer
            ref={artifactDrawerRef}
            spaceId={spaceId}
            artifactId={activeArtifact.id}
            initialPage={activeArtifact.page}
            initialCommentId={activeArtifact.commentId}
            initialReviewId={activeArtifact.reviewId}
            people={space?.people ?? []}
            modelPref={modelPref}
            liveRefreshTick={liveReviewTick}
            escapeDisabled={Boolean(
              diffReq ||
                lineageReq ||
                inviteOpen ||
                divergeMessage ||
                citationTarget ||
                shareMessage ||
                liveThreadRoot,
            )}
            onClose={closeArtifact}
            onSelectArtifact={(id) => openArtifact(id)}
            onCompareVersions={({ leftId, rightId }) =>
              setDiffReq({ kind: "artifacts", spaceId, leftId, rightId })
            }
            onShowDiffResult={(result) => setDiffReq({ kind: "inline", result })}
            onRevised={() => {
              void refreshSpaceData(spaceId);
              onRefreshSpaces();
            }}
            onVersionSaved={() => {
              const sid = spaceId;
              void api.artifacts(sid).then((arts) => {
                if (lastSpaceIdRef.current === sid) setFiles(arts);
              });
            }}
            onLineage={(id) => setLineageReq({ artifactId: id })}
          />
        ) : shareMessage ? (
          <SpaceShareDrawer
            message={shareMessage}
            currentSpaceId={spaceId}
            allSpaces={allSpaces}
            onClose={() => setShareMessage(null)}
            onShared={() => {
              onRefreshSpaces();
            }}
          />
        ) : liveThreadRoot ? (
          <SpaceThreadDrawer
            key={liveThreadRoot.message_id}
            spaceId={spaceId}
            me={me}
            spaceKind={space?.kind}
            rootMessage={liveThreadRoot}
            replyCountHint={liveThreadRoot.reply_count ?? 0}
            liveMessageTick={liveMessageTick}
            focusReplyId={focusReplyId}
            people={space?.people ?? []}
            files={files}
            typingInThread={threadTyping}
            modelPref={modelPref}
            streams={threadStreams}
            onTypingChange={(t) => liveRef.current?.sendTyping(t, liveThreadRoot.message_id)}
            onClose={() => {
              setThreadRoot(null);
              setFocusReplyId(null);
            }}
            onReplied={() => void refreshSpaceData(spaceId)}
            onThreadSeen={markThreadSeen}
            onOpenArtifact={(id) => openArtifact(id)}
            onInspectCitation={openCitation}
            onOpenTask={onOpenTask}
            onCancelTask={(tid) => void handleCancelTask(tid)}
          />
        ) : space && (asideOpen || mobileAsideOpen) ? (
          <SpaceAside
            space={space}
            files={files}
            memories={memories}
            tasks={tasks}
            approvals={approvals}
            presence={presence}
            bindings={bindings}
            mobileOpen={mobileAsideOpen}
            onCloseMobile={() => setMobileAsideOpen(false)}
            onOpenArtifact={(id) => openArtifact(id)}
            onCompareFiles={(leftId, rightId) =>
              setDiffReq({ kind: "files", spaceId, leftId, rightId })
            }
            onAttachArtifactToSandbox={(a) =>
              composerRef.current?.stageArtifactForSandbox(a)
            }
            onOpenTask={onOpenTask}
            onUploadFiles={(fl) => void handleUploadFromAside(fl)}
            onOpenInvite={() => setInviteOpen(true)}
            onLeave={() => void handleLeaveSpace()}
            onMemoriesChanged={() => {
              const sid = spaceId;
              const ep = getCacheEpoch();
              void api.memories(sid).then((m) => {
                if (lastSpaceIdRef.current !== sid) return;
                setMemories(m);
                setCachedSpace(sid, { memories: m }, ep);
              });
            }}
            onDeleteMemory={handleUnpinMemory}
            onBindingsChanged={() => {
              const sid = spaceId;
              void api.channelBindings(sid).then((b) => {
                if (lastSpaceIdRef.current === sid) setBindings(b);
              });
            }}
            onApprovalsChanged={() => {
              const sid = spaceId;
              void api.approvals().then((a) => {
                if (lastSpaceIdRef.current !== sid) return;
                setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
              });
              onRefreshSpaces();
            }}
          />
        ) : null}

        {/* Modals */}
        {divergeMessage && (
          <div
            className="overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Diverge into a new personal session"
            onClick={() => !diverging && setDivergeMessage(null)}
          >
            <div
              className="dialog"
              style={{ maxWidth: 500 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <GitBranch size={15} className="text-blue-500" />
                  <strong>Diverge from here</strong>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={diverging}
                  aria-label="Close diverge dialog"
                  onClick={() => setDivergeMessage(null)}
                >
                  <X size={14} />
                </Button>
              </div>
              <p className="lbl" style={{ marginBottom: 10 }}>
                Creates a new personal session with conversation history, pinned notes, and
                files up to this message. Later turns are excluded.
              </p>
              <div
                className="aside-card"
                style={{
                  marginBottom: 12,
                  fontSize: 12.5,
                  color: "var(--soft)",
                  maxHeight: 92,
                  overflow: "hidden",
                  overflowWrap: "anywhere",
                }}
              >
                {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "")
                  .trim()
                  .slice(0, 220)}
                {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "").trim()
                  .length > 220
                  ? "…"
                  : ""}
              </div>
              <form
                onSubmit={(e) => void submitDiverge(e)}
                style={{ display: "flex", flexDirection: "column", gap: 10 }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span className="lbl">Ask in the new personal session (optional)</span>
                  <textarea
                    autoFocus
                    rows={3}
                    value={divergePrompt}
                    onChange={(e) => setDivergePrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void submitDiverge(e);
                      }
                    }}
                    placeholder="Type a new question to immediately ask the agent in the diverged session, or leave blank to just fork…"
                    aria-label="Divergent opening question"
                    style={{
                      borderRadius: 8,
                      border: "1px solid var(--input)",
                      background: "var(--card)",
                      color: "var(--text)",
                      padding: "8px 10px",
                      fontSize: 13,
                      fontFamily: "inherit",
                      resize: "vertical",
                    }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span className="lbl">Session name (optional)</span>
                  <input
                    type="text"
                    value={divergeName}
                    onChange={(e) => setDivergeName(e.target.value)}
                    placeholder={`Diverged · ${space?.name ?? "Session"}`}
                    aria-label="Diverged session name"
                    style={{
                      height: 32,
                      borderRadius: 7,
                      border: "1px solid var(--input)",
                      background: "var(--card)",
                      color: "var(--text)",
                      padding: "0 10px",
                      fontSize: 13,
                    }}
                  />
                </label>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={diverging}
                    onClick={() => setDivergeMessage(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="accent" disabled={diverging}>
                    <GitBranch size={13} />
                    {diverging
                      ? "Diverging…"
                      : divergePrompt.trim()
                        ? "Diverge & ask"
                        : "Diverge session"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
        {inviteOpen && space && (
          <SpaceInviteModal
            space={space}
            onClose={() => setInviteOpen(false)}
            onInvited={() => {
              void refreshSpaceData(spaceId);
              onRefreshSpaces();
            }}
          />
        )}

        {diffReq && (
          <DiffDrawer
            request={diffReq}
            onClose={() => setDiffReq(null)}
            onOpenFile={({ artifactId, page }) => {
              setDiffReq(null);
              openArtifact(artifactId, page);
            }}
            onInspectCitation={(t) => {
              setDiffReq(null);
              openCitation({
                source: t.source,
                messageId: t.messageId,
                taskId: t.taskId,
              });
            }}
          />
        )}

        {lineageReq && (
          <LineageModal
            messageId={lineageReq.messageId}
            artifactId={lineageReq.artifactId}
            taskId={lineageReq.taskId}
            onClose={() => setLineageReq(null)}
          />
        )}
      </div>
    );
  },
);
