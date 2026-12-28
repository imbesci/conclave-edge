import * as Popover from "@radix-ui/react-popover";
import { ChartNoAxesGantt, GitBranch, ScrollText, Square } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import {
  AgentSwimlaneCard,
  SWIMLANE_CHROME_WIDTH,
  SWIMLANE_FIT_INSET,
  type AgentSwimlaneCardProps,
  type SwimlaneDefaultMetricId,
  type SwimlaneMenuItem,
} from "@/components/affectui/agent-swimlane-card";
import { SourceGlyph } from "@/components/affectui/source-badge";
import {
  getServerClockOffsetMs,
  type Approval,
  type Artifact,
  type Message,
  type RunState,
  type SpaceTaskSummary,
  type StreamDraft,
} from "@/lib/api";
import { fromActivity, fromTaskStep, mergeSteps } from "@/lib/run-steps";
import { getRunSnapshot, isRunOver as isOver, useRunState } from "@/lib/run-store";
import { buildRunSwimlane, oneLine, type RunSwimlane } from "@/lib/swimlane-adapter";
import { cn } from "@/lib/utils";

/** So that a new piece of the answer, many times a second, doesn't draw the card again. */
const SwimlaneCard = memo(AgentSwimlaneCard);

/** How wide the card opens, where the window has the room: in a room, and in the narrower thread. */
const ROOM_WIDTH = 560;
const THREAD_WIDTH = 420;
/** What the popover keeps clear of the window's edges. */
const EDGE = 12;

/** The window's size as "width x height": the card is laid out by it, and is told again when it changes. */
const windowSize = () => (typeof window === "undefined" ? "1280x800" : `${window.innerWidth}x${window.innerHeight}`);
function onResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
function useWindowSize(): { width: number; height: number } {
  const [width, height] = useSyncExternalStore(onResize, windowSize, () => "1280x800").split("x").map(Number);
  return { width: width!, height: height! };
}

/** A borderless mark in the bar's own colour: the bar is surface enough. */
const renderSource: AgentSwimlaneCardProps["renderSource"] = (source, { muted }) => (
  <SourceGlyph provider={source} size={14} muted={muted} />
);
const LABELS: AgentSwimlaneCardProps["labels"] = { handoffs: "Subtasks", optionsButton: "Run options" };
/** How many steps there will be is never known, so neither their count nor a share of them is shown. */
const WITHOUT_SUBTASKS: SwimlaneDefaultMetricId[] = ["steps", "handoffs"];
const WITH_SUBTASKS: SwimlaneDefaultMetricId[] = ["steps"];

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

const STATUS_WORDS: Record<RunSwimlane["statusLabel"], string> = {
  running: "Running", waiting: "Needs approval", done: "Done", failed: "Failed", stopped: "Stopped",
};

type PanelProps = {
  run: ChatRun;
  state: RunState | undefined;
  draft: StreamDraft | undefined;
  /** The runs that go on, if there is more than this one. */
  active: ChatRun[];
  onChoose: (id: string) => void;
  approvals?: Approval[];
  files?: Artifact[];
  inThread: boolean;
  /** How wide the popover is, in pixels. */
  width: number;
  maxVisibleLanes: number;
  onOpen?: () => void;
  onLineage?: () => void;
  onStop?: () => void;
};

/** The card of one run. Only there while the popover is open: nothing of it is worked out behind a closed button. */
function RunTimelinePanel(props: PanelProps) {
  const { run, state, draft, active, onChoose, approvals, files, inThread, width, maxVisibleLanes, onOpen, onLineage, onStop } = props;
  const { id, prompt, status } = run;
  const isActive = Boolean(status && !isOver(status));
  const [now, setNow] = useState(Date.now);
  // The room passes new functions each time it is drawn. That is no reason to draw the card again.
  const handlers = useRef({ onOpen, onLineage, onStop });
  handlers.current = { onOpen, onLineage, onStop };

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

  // When the run began, as it was saved: the same moment the live answer names, and still there when that is gone,
  // so the line's 0:00 doesn't move when the room is left and come back to. Then the room's own word on it.
  const createdAt = state?.created_at ?? run.createdAt;
  const endedAt = run.endedAt ?? state?.ended_at;
  const durationMs = state?.usage?.latency_ms;
  const fittedWidth = width - SWIMLANE_CHROME_WIDTH - SWIMLANE_FIT_INSET;
  const card = useMemo(() => {
    if (!status) return null;
    return buildRunSwimlane({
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
      fittedWidth,
    });
  }, [
    id, prompt, status, steps, subagents, phase, hasWriting, writingTool, writingLines, writingChars, hasText, draftStartedAt,
    updatedSec, createdAt, endedAt, durationMs, pendingApprovalTaskIds, files, now, clockOffsetMs, fittedWidth,
  ]);

  const canOpen = Boolean(onOpen);
  const canTrace = Boolean(onLineage);
  const canStop = isActive && Boolean(onStop);
  const menuItems = useMemo<SwimlaneMenuItem[]>(() => {
    const items: (SwimlaneMenuItem | false)[] = [
      canOpen && {
        id: "details", label: "View run details", icon: <ScrollText size={14} />,
        onSelect: () => handlers.current.onOpen?.(),
      },
      canTrace && {
        id: "lineage", label: "How it was made", icon: <GitBranch size={14} />,
        onSelect: () => handlers.current.onLineage?.(),
      },
      canStop && {
        id: "stop", label: "Stop run", icon: <Square size={13} />, danger: true,
        onSelect: () => handlers.current.onStop?.(),
      },
    ];
    return items.filter((i) => i !== false);
  }, [canOpen, canTrace, canStop]);
  const openRun = useCallback(() => handlers.current.onOpen?.(), []);
  const statusLabel = card?.statusLabel;
  const asks = card?.asks;
  const headerActions = useMemo(
    () =>
      statusLabel && (
        <span className="run-timeline-status" data-state={statusLabel} data-testid="conclave-swimlane-status">
          <i aria-hidden="true" />
          {statusLabel === "waiting" && asks ? "Needs an answer" : STATUS_WORDS[statusLabel]}
        </span>
      ),
    [statusLabel, asks],
  );

  if (!card) return null;
  const { statusLabel: _, asks: __, ...shown } = card;
  return (
    <>
      {active.length > 1 && (
        <div className="swimlane-switcher" role="group" aria-label="Active runs">
          {active.map((r) => (
            <button
              key={r.id}
              type="button"
              className={cn("swimlane-switch", r.id === id && "is-on")}
              aria-pressed={r.id === id}
              onClick={() => onChoose(r.id)}
            >
              {oneLine(r.prompt, 32) || "Agent run"}
            </button>
          ))}
        </div>
      )}
      <SwimlaneCard
        key={id}
        {...shown}
        live={isActive}
        // A paused run stands where the server's clock says it is. One that goes on moves by itself, from `startedAt`.
        currentTime={isActive && card.status === "paused" ? card.currentTime : undefined}
        maxVisibleLanes={maxVisibleLanes}
        showProgress={false}
        showPercentage={false}
        showStatusBadge={false}
        headerActions={headerActions}
        hiddenMetrics={card.handoffsMetric ? WITH_SUBTASKS : WITHOUT_SUBTASKS}
        labels={LABELS}
        renderSource={renderSource}
        onTaskClick={canOpen ? openRun : undefined}
        menuItems={menuItems}
      />
    </>
  );
}

/**
 * What the agent is doing in this chat, or did last: a button in the chat's header that opens the run's time line.
 * Nothing is shown in a chat without runs, and a dot on the button says that one goes on or waits for a person.
 */
export function ChatRunSwimlane(props: ChatRunSwimlaneProps) {
  const { approvals, files, inThread = false, tasksFresh = true, onOpenTask, onCancelTask, onLineage } = props;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const size = useWindowSize();

  const runs = runsOf(props);
  const going = runs.filter((r) => r.status && !isOver(r.status));
  const mine = going.filter((r) => r.requestedBy === props.me);
  const active = [...mine, ...going.filter((r) => !mine.includes(r))];
  const run: ChatRun | undefined = active.find((r) => r.id === chosen) ?? active[0] ?? runs[0];
  const id = run?.id;
  const over = isOver(run?.status);
  const streaming = Boolean(run?.draft);

  // The live answer goes away when the run ends, before its saved steps are here.
  const [lastDraft, setLastDraft] = useState(run?.draft);
  if (run?.draft && run.draft !== lastDraft) setLastDraft(run.draft);
  else if (lastDraft && lastDraft.task_id !== id) setLastDraft(undefined);
  const draft = run?.draft ?? (lastDraft?.task_id === id ? lastDraft : undefined);

  // Kept up with also while the button is closed: the run's steps are here by the time it is opened, and stay
  // through leaving the room and coming back.
  const state = useRunState(id, { active: !over, streaming, settle: over });

  // What the button says without being opened. A run that only the last visit knows of may have ended since.
  const live = active.filter((r) => tasksFresh || r.draft);
  const agents = new Set<string | null | undefined>([
    ...live.map((r) => r.id),
    ...live.flatMap((r) => (r.draft?.subagents ?? []).map((s) => s.task_id)),
    ...live.flatMap((r) => (r.draft?.activities ?? []).map((a) => a.child_task_id ?? a.agent_task_id)),
    ...(run && live.includes(run) ? (state?.workflow?.steps ?? []).map((s) => s.childTaskId ?? s.taskId) : []),
  ]);
  const asks = (approvals ?? []).some((a) => a.status === "pending" && agents.has(a.task_id));
  const asksPerson = props.messages.some((m) => m.kind === "question" && m.body.status === "pending" && agents.has(m.task_id));
  const cue = live.length === 0 ? "idle" : asks || asksPerson ? "waiting" : "running";

  // A chat without runs has no button, and so nothing open: nothing opens by itself when one comes.
  if (!run && open) setOpen(false);
  if (!run || !id) return null;
  const width = Math.min(inThread ? THREAD_WIDTH : ROOM_WIDTH, size.width - 2 * EDGE);
  // Header, lanes and footer have to fit under the button: the lanes scroll before the footer is cut off.
  const maxVisibleLanes = Math.max(2, Math.min(6, Math.floor((size.height - 300) / 44)));
  const name = inThread ? "Thread run timeline" : "Agent activity timeline";
  const told = cue === "waiting" ? (asks ? "waiting for approval" : "waiting for an answer") : cue === "running" ? "run in progress" : "";
  const close = () => setOpen(false);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="head-icon-btn run-timeline-btn"
          data-testid="conclave-swimlane-trigger"
          data-run-state={cue}
          aria-label={told ? `${name}, ${told}` : name}
          title={name}
        >
          <ChartNoAxesGantt size={inThread ? 15 : 16} aria-hidden="true" />
          {cue !== "idle" && <span className="run-timeline-dot" data-state={cue} aria-hidden="true" />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={EDGE}
          // The card isn't a form: opening it doesn't put a focus ring on its first button. Escape still closes it.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
          }}
          aria-label={inThread ? "Thread run activity" : "Run activity"}
          data-testid="conclave-swimlane-popover"
          className={cn("run-timeline-pop", inThread && "is-thread")}
          style={{ width }}
        >
          <RunTimelinePanel
            run={run}
            state={state}
            draft={draft}
            active={active}
            onChoose={setChosen}
            approvals={approvals}
            files={files}
            inThread={inThread}
            width={width}
            maxVisibleLanes={maxVisibleLanes}
            onOpen={onOpenTask && (() => { close(); onOpenTask(id); })}
            onLineage={onLineage && (() => { close(); onLineage(id); })}
            onStop={onCancelTask && (() => { close(); onCancelTask(id); })}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
