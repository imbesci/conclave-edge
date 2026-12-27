import { Clock, EyeOff, GitBranch, ListChecks, ScrollText, Square } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { AgentSwimlaneCard, type AgentSwimlaneCardProps, type SwimlaneMenuItem } from "@/components/affectui/agent-swimlane-card";
import { resolveSourceProvider, SourceBadge } from "@/components/affectui/source-badge";
import {
  getServerClockOffsetMs,
  type Approval,
  type Artifact,
  type Message,
  type SpaceTaskSummary,
  type StreamDraft,
} from "@/lib/api";
import { fromActivity, fromTaskStep, mergeSteps } from "@/lib/run-steps";
import { getRunSnapshot, isRunOver as isOver, useRunState } from "@/lib/run-store";
import { buildRunSwimlane, oneLine } from "@/lib/swimlane-adapter";
import { cn } from "@/lib/utils";

/** So that a new piece of the answer, many times a second, doesn't draw the card again. */
const SwimlaneCard = memo(AgentSwimlaneCard);

/** How many runs we remember being put away, and how many being opened or closed. */
const MAX_HIDDEN = 60;
const MAX_TOGGLED = 32;

/** Finished runs each person has put away, until the tab is closed. Only here if the browser keeps nothing for us. */
const hiddenRuns = new Map<string, { saved: string | null; ids: string[] }>();
const hiddenKey = (me: string) => `conclave.hiddenSwimlanes.${me}`;

function hiddenFor(me: string): string[] {
  const had = hiddenRuns.get(me);
  try {
    const saved = sessionStorage.getItem(hiddenKey(me));
    if (had && had.saved === saved) return had.ids;
    const parsed: unknown = JSON.parse(saved ?? "[]");
    const ids = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    hiddenRuns.set(me, { saved, ids });
    return ids;
  } catch {
    return had?.ids ?? [];
  }
}

function hideRun(me: string, id: string) {
  const ids = [...hiddenFor(me).filter((x) => x !== id), id].slice(-MAX_HIDDEN);
  const saved = JSON.stringify(ids);
  try {
    sessionStorage.setItem(hiddenKey(me), saved);
    hiddenRuns.set(me, { saved, ids });
  } catch {
    // What is stored stays as it was, so what we know here goes for as long as that doesn't change.
    hiddenRuns.set(me, { saved: hiddenRuns.get(me)?.saved ?? null, ids });
  }
}

/** For tests: as if the page had just been loaded. */
export const forgetHiddenRuns = () => hiddenRuns.clear();

/** Where there is little room, the message box matters more than the open card. */
const COMPACT = "(max-width: 768px), (max-height: 640px)";
const compactQuery = () => (typeof window === "undefined" ? undefined : window.matchMedia?.(COMPACT));
function onCompactChange(onChange: () => void) {
  const query = compactQuery();
  query?.addEventListener?.("change", onChange);
  return () => query?.removeEventListener?.("change", onChange);
}
const useCompactViewport = () => useSyncExternalStore(onCompactChange, () => compactQuery()?.matches ?? false, () => false);

const METRIC_ICONS: Record<string, ReactNode> = { runtime: <Clock size={15} />, steps: <ListChecks size={15} /> };
const renderSource: AgentSwimlaneCardProps["renderSource"] = (source, { muted }) => (
  <SourceBadge
    provider={resolveSourceProvider({ provider: source })}
    size="xs"
    className={muted ? "opacity-55 grayscale" : undefined}
  />
);

const FOCUSABLE = 'textarea, input, select, button, a[href], [tabindex]:not([tabindex="-1"])';

/** Move the focus from the dock, which is about to go, to the message box under it, or to what is nearest. */
function leaveDock(dock: HTMLElement) {
  const parent = dock.parentElement;
  const canFocus = (el: HTMLElement) => !dock.contains(el) && !el.matches(":disabled");
  const boxes = [...(parent?.querySelectorAll<HTMLElement>("textarea") ?? [])].filter(canFocus);
  const others = [...(parent?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(canFocus);
  const isAfter = (el: HTMLElement) => Boolean(dock.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  const next = boxes.find(isAfter) ?? others.find(isAfter) ?? others[others.length - 1];
  // Once the menu has closed: it puts the focus back on its button, which is gone by then.
  window.setTimeout(() => next?.focus({ preventScroll: true }), 0);
}

type ChatRun = {
  id: string;
  prompt?: string | null;
  createdAt?: string;
  endedAt?: string | null;
  requestedBy?: string;
  draft?: StreamDraft;
  /** Missing until it is known: a message alone doesn't say whether its run is over. */
  status?: string;
};

type ChatRunSwimlaneProps = {
  me: string;
  messages: Message[];
  streams: StreamDraft[];
  tasks?: SpaceTaskSummary[];
  /** False while `tasks` are those from the last visit: a run that goes on there may have ended long ago. */
  tasksFresh?: boolean;
  /** How runs stand, where there are no `tasks`. */
  taskStatuses?: Record<string, string>;
  approvals?: Approval[];
  files?: Artifact[];
  /** `messages` and `streams` are those of one thread. Otherwise what belongs to a thread is left out. */
  inThread?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onLineage?: (taskId: string) => void;
};

/** The runs of this chat, latest first. */
function runsOf({ messages, streams, tasks = [], taskStatuses = {}, inThread }: ChatRunSwimlaneProps): ChatRun[] {
  const elsewhere = new Set(inThread ? [] : tasks.filter((t) => t.thread_root_id).map((t) => t.task_id));
  const answered = new Set(messages.filter((m) => m.kind === "agent" && m.task_id).map((m) => m.task_id));
  const runs = new Map<string, ChatRun>();
  const add = (id: string, more: Omit<ChatRun, "id">) => {
    if (elsewhere.has(id)) return;
    const had = runs.get(id);
    runs.set(id, {
      id,
      prompt: had?.prompt ?? more.prompt,
      createdAt: had?.createdAt ?? more.createdAt,
      endedAt: had?.endedAt ?? more.endedAt,
      requestedBy: had?.requestedBy ?? more.requestedBy,
      draft: had?.draft ?? more.draft,
      status: had?.status ?? more.status,
    });
  };
  for (const t of tasks) {
    add(t.task_id, { prompt: t.prompt, createdAt: t.created_at, endedAt: t.ended_at, requestedBy: t.requested_by, status: t.status });
  }
  for (const m of messages) {
    if (m.kind !== "task" || !m.task_id || (!inThread && m.thread_root_id)) continue;
    add(m.task_id, { prompt: m.body?.prompt, createdAt: m.created_at, requestedBy: m.author });
  }
  for (const d of streams) add(d.task_id, { createdAt: d.started_at, draft: d });

  const when = (r: ChatRun) => Date.parse(r.createdAt ?? "") || r.draft?.updatedAt || 0;
  return [...runs.values()]
    .map((r) => {
      const said = [r.status, taskStatuses[r.id], getRunSnapshot(r.id)?.status];
      const ended = said.find(isOver) ?? (answered.has(r.id) ? "done" : undefined);
      return { ...r, status: ended ?? (r.draft ? "running" : said.find(Boolean)) };
    })
    .sort((a, b) => when(b) - when(a));
}

/** What the agent is doing in this chat, or did last, above the message box. */
export function ChatRunSwimlane(props: ChatRunSwimlaneProps) {
  const { me, approvals, files, inThread = false, tasksFresh = true, onOpenTask, onCancelTask, onLineage } = props;
  const [chosen, setChosen] = useState<string>();
  /** What the reader opened or closed themselves, latest last. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [now, setNow] = useState(Date.now);
  const dockRef = useRef<HTMLElement>(null);
  const compact = useCompactViewport();
  // The room passes new functions each time it is drawn. That is no reason to draw the card again.
  const handlers = useRef({ onOpenTask, onCancelTask, onLineage });
  handlers.current = { onOpenTask, onCancelTask, onLineage };

  const runs = runsOf(props);
  const going = runs.filter((r) => r.status && !isOver(r.status));
  const mine = going.filter((r) => r.requestedBy === me);
  const active = [...mine, ...going.filter((r) => !mine.includes(r))];
  const run: ChatRun | undefined = active.find((r) => r.id === chosen) ?? active[0] ?? runs[0];
  const id = run?.id;
  const over = isOver(run?.status);
  const isActive = active.length > 0;
  const streaming = Boolean(run?.draft);

  // The live answer goes away when the run ends, before its saved steps are here.
  const [lastDraft, setLastDraft] = useState(run?.draft);
  if (run?.draft && run.draft !== lastDraft) setLastDraft(run.draft);
  else if (lastDraft && lastDraft.task_id !== id) setLastDraft(undefined);
  const draft = run?.draft ?? (lastDraft?.task_id === id ? lastDraft : undefined);

  const state = useRunState(id, { active: !over, streaming, settle: over });

  useEffect(() => {
    if (!isActive) return;
    let timer: number | undefined;
    const go = () => {
      window.clearInterval(timer);
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    };
    go();
    document.addEventListener("visibilitychange", go);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", go);
    };
  }, [isActive, id]);

  const savedSteps = state?.workflow?.steps;
  const activities = draft?.activities;
  const subagents = draft?.subagents;
  const steps = useMemo(
    () => mergeSteps((savedSteps ?? []).map(fromTaskStep), (activities ?? []).map(fromActivity), id),
    [savedSteps, activities, id],
  );
  const pendingApprovalTaskIds = useMemo(() => {
    const agents = new Set([id, ...(subagents ?? []).map((s) => s.task_id), ...steps.map((s) => s.childTaskId ?? s.taskId)]);
    const asking = (approvals ?? []).filter((a) => a.status === "pending" && agents.has(a.task_id));
    return [...new Set(asking.map((a) => a.task_id))];
  }, [approvals, id, subagents, steps]);

  // Of the live answer only what the card shows, so that it isn't worked out anew for every word that comes.
  const phase = draft?.phase;
  const hasWriting = Boolean(draft?.writing);
  const { tool: writingTool = "", lines: writingLines = 0, chars: writingChars } = draft?.writing ?? {};
  const hasText = Boolean(draft?.text);
  const draftStartedAt = draft?.started_at;
  const updatedSec = Math.floor((draft?.updatedAt ?? 0) / 1000);
  const clockOffsetMs = draft?.serverClockOffsetMs ?? getServerClockOffsetMs();

  const { prompt, status } = run ?? {};
  const createdAt = run?.createdAt ?? state?.created_at;
  const endedAt = run?.endedAt ?? state?.ended_at;
  const durationMs = state?.usage?.latency_ms;
  const card = useMemo(() => {
    if (!id || !status) return null;
    const got = buildRunSwimlane({
      rootTaskId: id,
      prompt,
      steps,
      subagents,
      draft: {
        phase,
        writing: hasWriting ? { tool: writingTool, lines: writingLines, chars: writingChars } : null,
        text: hasText ? "…" : "",
        started_at: draftStartedAt,
        updatedAt: updatedSec * 1000,
      },
      startedAt: createdAt,
      endedAt,
      durationMs,
      runStatus: !isOver(status)
        ? "running"
        : status === "failed"
          ? "failed"
          : status.startsWith("cancel")
            ? "cancelled"
            : "done",
      hasPendingApproval: pendingApprovalTaskIds.length > 0,
      pendingApprovalTaskIds,
      files,
      // A step may have come in since the clock last ticked. It isn't ahead of its time.
      nowMs: Math.max(now, Date.now()),
      clockOffsetMs,
      fittedWidth: inThread ? 320 : 600,
    });
    return { ...got, metrics: got.metrics?.map((m) => ({ ...m, icon: METRIC_ICONS[m.id] })) };
  }, [
    id, prompt, status, steps, subagents, phase, hasWriting, writingTool, writingLines, writingChars, hasText, draftStartedAt,
    updatedSec, createdAt, endedAt, durationMs, pendingApprovalTaskIds, files, now, clockOffsetMs, inThread,
  ]);

  const canOpen = Boolean(onOpenTask);
  const canTrace = Boolean(onLineage);
  const canStop = isActive && Boolean(onCancelTask);
  const menuItems = useMemo<SwimlaneMenuItem[]>(() => {
    if (!id) return [];
    const items: (SwimlaneMenuItem | false)[] = [
      canOpen && {
        id: "details", label: "View run details", icon: <ScrollText size={14} />,
        onSelect: () => handlers.current.onOpenTask?.(id),
      },
      canTrace && {
        id: "lineage", label: "How it was made", icon: <GitBranch size={14} />,
        onSelect: () => handlers.current.onLineage?.(id),
      },
      canStop && {
        id: "stop", label: "Stop run", icon: <Square size={13} />, danger: true,
        onSelect: () => handlers.current.onCancelTask?.(id),
      },
      !isActive && {
        id: "hide", label: "Hide", icon: <EyeOff size={14} />,
        onSelect: () => {
          if (dockRef.current) leaveDock(dockRef.current);
          hideRun(me, id);
          redraw();
        },
      },
    ];
    return items.filter((i) => i !== false);
  }, [id, me, isActive, canOpen, canTrace, canStop]);
  const openRun = useCallback(() => {
    if (id) handlers.current.onOpenTask?.(id);
  }, [id]);
  const setExpanded = useCallback(
    (open: boolean) => {
      if (!id) return;
      setToggled(({ [id]: _, ...others }) => Object.fromEntries([...Object.entries(others), [id, open]].slice(-MAX_TOGGLED)));
    },
    [id],
  );

  if (!id || !card || (!isActive && hiddenFor(me).includes(id))) return null;
  const opensByItself = isActive && !inThread && !compact && (tasksFresh || streaming);

  return (
    <section
      ref={dockRef}
      className={inThread ? "thread-swimlane-dock" : "swimlane-dock"}
      data-testid="conclave-swimlane-dock"
      aria-label={inThread ? "Thread run activity" : "Run activity"}
    >
      {active.length > 1 && (
        <div className="swimlane-switcher" role="group" aria-label="Active runs">
          {active.map((r) => (
            <button
              key={r.id}
              type="button"
              className={cn("swimlane-switch", r.id === id && "is-on")}
              aria-pressed={r.id === id}
              onClick={() => setChosen(r.id)}
            >
              {oneLine(r.prompt, 32) || "Agent run"}
            </button>
          ))}
        </div>
      )}
      <SwimlaneCard
        key={id}
        {...card}
        live={isActive}
        // A paused run stands where the server's clock says it is. One that goes on moves by itself, from `startedAt`.
        currentTime={isActive && card.status === "paused" ? card.currentTime : undefined}
        maxVisibleLanes={4}
        variant={inThread ? "flat" : "elevated"}
        expanded={toggled[id] ?? opensByItself}
        onExpandedChange={setExpanded}
        renderSource={renderSource}
        onTaskClick={canOpen ? openRun : undefined}
        menuItems={menuItems}
      />
    </section>
  );
}
