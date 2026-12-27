import {
  formatSwimlaneRuntime,
  MIN_TASK_WIDTH,
  type AgentGlyphPreset,
  type AgentSwimlaneCardProps,
  type SwimlaneAgent,
  type SwimlaneCardStatus,
  type SwimlaneHandoff,
  type SwimlaneTask,
  type SwimlaneTaskStatus,
  type SwimlaneTone,
} from "@/components/affectui/agent-swimlane-card";
import type { Artifact, StreamDraft } from "./api";
import {
  groupSteps,
  isStepRunning,
  nestSteps,
  phaseWords,
  type RunStep,
  type StepGroup,
  type SubagentInfo,
  type SubagentRun,
  type SubagentStatus,
} from "./run-steps";

/** What the lane of the agent needs of the live answer. Not its words: those change many times a second. */
export type SwimlaneDraft = Pick<StreamDraft, "phase" | "writing" | "updatedAt" | "started_at" | "serverClockOffsetMs"> & {
  text?: string;
};

export type RunSwimlaneInput = {
  rootTaskId: string;
  prompt?: string | null;
  /** Saved and live steps, already merged. */
  steps: RunStep[];
  subagents?: SubagentInfo[];
  draft?: SwimlaneDraft;
  startedAt?: string | number;
  /** How long a finished run took. */
  durationMs?: number;
  /** When it finished. Says more than `durationMs`, which leaves out the time it waited for people. */
  endedAt?: string | number | null;
  runStatus: "running" | "done" | "failed" | "cancelled";
  hasPendingApproval?: boolean;
  /** The tasks that an approval is pending for: the run's own, or those of its subagents. */
  pendingApprovalTaskIds?: string[];
  /** The room's files: a step that names one says so in its description. */
  files?: Artifact[];
  /** The present time by this computer's clock, for a live run. */
  nowMs?: number;
  /** How far the server's clock is ahead of this computer's. By default, what the live answer knows of it. */
  clockOffsetMs?: number;
  /** About how wide the time line is on the page, in pixels. */
  fittedWidth?: number;
};

type Fraction = { completed: number; total: number };

export type RunSwimlane = Pick<AgentSwimlaneCardProps, "subtitle" | "metrics" | "pixelsPerSecond"> & {
  title: string;
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  handoffs: SwimlaneHandoff[];
  /** When the run began, by this computer's clock. */
  startedAt: number;
  /** How far the run has come, in seconds: where to stop the playhead of a paused run. */
  currentTime: number;
  totalDuration: number;
  runtimeSeconds: number;
  /** Whether to show the whole run at once. Otherwise the card scrolls, at `pixelsPerSecond`. */
  fitToWidth: boolean;
  /** Missing when the run had no subagents. */
  handoffsMetric?: Fraction;
  stepsMetric: Fraction;
  activeLaneId: string;
  /** Share of the known steps that are done: how long a live run will take isn't known. */
  progress: number;
};

const TONES: SwimlaneTone[] = ["purple", "emerald", "amber", "cyan", "indigo", "rose", "slate"];
const GLYPHS: AgentGlyphPreset[] = ["bridge", "funnel", "diamond", "corners", "grid", "bars", "spark"];

/** Two times this close, in seconds, are the same moment. */
const SAME = 0.05;
/** How far the time line of a live run goes on past the present, in seconds. */
const AHEAD = 3;
const FITTED_WIDTH = 600;
/** The most and least pixels for a second of a live run. The card doesn't scroll at less than 4. */
const MOST_PPS = 22;
const LEAST_PPS = 4;
/** A live run longer than this, in seconds, is shown at once: hours of waiting would be a hundred thousand pixels wide. */
const LONGEST_SCROLLED = 600;
const WAITS = "Waiting for approval";

const parseMs = (value?: string | number | null): number | undefined => {
  const ms = typeof value === "string" ? Date.parse(value) : value;
  return ms !== undefined && ms !== null && Number.isFinite(ms) ? ms : undefined;
};

/** Text on one line, cut between words if it is too long. */
export function oneLine(text: string | null | undefined, max = 56): string {
  const line = (text ?? "").trim().replace(/\s+/g, " ");
  if (line.length <= max) return line;
  const space = line.slice(0, max).lastIndexOf(" ");
  // The last class member is half of an emoji.
  return `${line.slice(0, space > max * 0.6 ? space : max - 1).replace(/[\s.,;:\-\uD800-\uDBFF]+$/, "")}…`;
}

const startMs = (s: RunStep) => parseMs(s.startedAt) ?? parseMs(s.queuedAt);
const known = <T,>(values: (T | undefined)[]) => values.filter((v): v is T => v !== undefined);
const isOpen = (status: SubagentStatus) => status !== "done" && status !== "failed";
/** Whether an agent is still at one of its steps. If it waits for approval and no step says so, one that seems to run is the one that waits. */
const isBusy = (steps: RunStep[], waits: boolean) => {
  const running = steps.filter((s) => s.status === "running").length;
  return running > (waits && !steps.some((s) => s.status === "waiting") ? 1 : 0);
};
/** Show on a bar that nothing goes on there until a person has decided. */
const makeWait = (pill: SwimlaneTask) => {
  pill.meta = [pill.label, pill.meta].filter(Boolean).join(" · ");
  pill.label = WAITS;
  pill.status = "paused";
};

const PILL_STATUS: Record<SubagentStatus, SwimlaneTaskStatus> = {
  running: "active", waiting: "paused", queued: "pending", done: "done", failed: "error",
};
const LANE_STATUS: Record<SubagentStatus, SwimlaneAgent["status"]> = {
  running: "active", waiting: "active", queued: "idle", done: "done", failed: "error",
};
const HANDOFF_STATUS: Record<SubagentStatus, SwimlaneHandoff["status"]> = {
  running: "active", waiting: "active", queued: "pending", done: "done", failed: "error",
};

/** A subagent's lane, with when it was asked for and when it ended. */
type Branch = {
  run: SubagentRun;
  status: SubagentStatus;
  laneId: string;
  pills: SwimlaneTask[];
  spawn: number;
  /** When it ended, and where its last pill does: a short one is drawn longer than it took. */
  over: number;
  tail: number;
};

/** A run as the swimlane card draws it: a lane for the agent and one for each subtask, live or saved. */
export function buildRunSwimlane(input: RunSwimlaneInput): RunSwimlane {
  const { rootTaskId, steps, subagents = [], draft, runStatus, hasPendingApproval = false, files = [] } = input;
  const live = runStatus === "running";
  const fittedWidth = input.fittedWidth ?? FITTED_WIDTH;
  const pendingFor = new Set(live ? input.pendingApprovalTaskIds : []);
  const items = nestSteps(steps, rootTaskId, subagents);

  /* ---- Times, in seconds from the start of the run ---- */
  const heard = known([
    ...steps.flatMap((s) => [startMs(s), parseMs(s.endedAt)]),
    ...subagents.flatMap((s) => [s.queued_at, s.started_at, s.ended_at].map(parseMs)),
  ]);
  const wallMs = input.nowMs ?? Date.now();
  const saidOffsetMs = input.clockOffsetMs ?? draft?.serverClockOffsetMs ?? 0;
  // What has happened isn't in the future: if it seems so, this clock is behind the server's by more than we know.
  const offsetMs = live && heard.length ? Math.max(saidOffsetMs, Math.max(...heard) - wallMs) : saidOffsetMs;
  const serverNowMs = wallMs + offsetMs;
  const originMs =
    parseMs(draft?.started_at) ?? parseMs(input.startedAt) ?? (heard.length ? Math.min(...heard) : serverNowMs);
  const at = (ms: number) => Math.max(0, (ms - originMs) / 1000);
  const atTime = (iso?: string) => {
    const ms = parseMs(iso);
    return ms === undefined ? undefined : at(ms);
  };
  const endedMs = live ? undefined : parseMs(input.endedAt);
  /** From its start to its end, waits included, if we know both. */
  const wallSec = endedMs !== undefined && endedMs >= originMs ? at(endedMs) : undefined;
  const finishedSec = wallSec ?? Math.max(0, (input.durationMs ?? 0) / 1000);
  const elapsed = Math.max(live ? at(serverNowMs) : finishedSec, ...heard.map(at));
  /** About how long the time line gets: exactly how long is known only with all the pills. */
  const span = Math.max(1, live ? elapsed + AHEAD : elapsed);
  const isFitted = !live || span > LONGEST_SCROLLED;
  const pixelsPerSecond = Math.max(LEAST_PPS, Math.min(MOST_PPS, fittedWidth / span));
  /** How long the least width of a pill is. */
  const leastSec = MIN_TASK_WIDTH / (isFitted ? fittedWidth / span : pixelsPerSecond);

  /* ---- Pills ---- */
  const groupStatus = (group: StepGroup): SwimlaneTaskStatus => {
    if (group.running) {
      if (!live) return runStatus === "done" ? "done" : "error";
      if (group.steps.some((s) => s.status === "waiting")) return "paused";
      return group.steps.some((s) => s.status === "running") ? "active" : "pending";
    }
    const last = group.steps[group.steps.length - 1]!;
    return last.status === "failed" || last.status === "cancelled" || last.error ? "error" : "done";
  };
  const groupPill = (group: StepGroup, laneId: string, after: number): SwimlaneTask => {
    const starts = known(group.steps.map(startMs));
    const ends = known(group.steps.map((s) => parseMs(s.endedAt)));
    const start = starts.length ? at(Math.min(...starts)) : after;
    const named = files.filter((f) => group.steps.some((s) => s.args?.includes(f.artifact_id)));
    const status = groupStatus(group);
    const pill: SwimlaneTask = {
      id: `${laneId}:${group.id}`,
      laneId,
      label: group.title,
      start,
      end: live && group.running ? Infinity : Math.max(start + 0.6, ends.length ? at(Math.max(...ends)) : 0),
      status,
      source: group.steps[0]!.tool.split(".")[0],
      meta: named.map((f) => f.title || f.name).join(", ") || undefined,
    };
    if (status === "paused") makeWait(pill);
    return pill;
  };
  /** Where the next pill goes if nobody said when it started. */
  const after = (pills: SwimlaneTask[], first = 0) => {
    const last = pills[pills.length - 1];
    return last ? (Number.isFinite(last.end) ? last.end : last.start + 0.6) : first;
  };

  /** Where a pill goes that shows what is going on now: not on top of the last ones, which have a least width. */
  const nowAfter = (pills: SwimlaneTask[], first = 0) => Math.max(after(pills, first), ...pills.map((p) => p.start + leastSec));

  const laneIds = new Set([rootTaskId]);
  const branchOf = (run: SubagentRun, leadAt: number): Branch => {
    // By the step that hands over the work, which is there from the start: a subagent in line has no task yet.
    const laneId = known([run.delegate?.id, run.spawnedFromStepId, run.taskId]).find((id) => !laneIds.has(id)) ?? run.id;
    laneIds.add(laneId);
    const waits = Boolean(run.taskId && pendingFor.has(run.taskId)) || run.steps.some((s) => s.status === "waiting");
    const status: SubagentStatus =
      live && isOpen(run.status)
        ? waits ? "waiting" : run.status
        : // Once the run is over, so is a subagent whose end we never heard of.
          !isOpen(run.status) ? run.status : runStatus === "done" ? "done" : "failed";
    const queued = atTime(run.queuedAt);
    const started = atTime(run.startedAt);
    const spawn = queued ?? started ?? leadAt;
    // A shorter wait would only be a stub that pushes the next bar down.
    const waited =
      status !== "queued" && queued !== undefined && started !== undefined && started - queued >= Math.max(1, leastSec);
    const pills: SwimlaneTask[] = waited
      ? [{ id: `${laneId}:queued`, laneId, label: "Queued", start: queued, end: started, status: "pending" }]
      : [];
    const from = waited ? started : spawn;
    const ended = atTime(run.endedAt);
    if (run.steps.length > 0) {
      for (const group of groupSteps(run.steps)) pills.push(groupPill(group, laneId, after(pills, from)));
      const open = pills.filter((p) => p.end === Infinity).pop();
      if (status === "waiting" && !pills.some((p) => p.status === "paused")) {
        if (open) makeWait(open);
        else pills.push({ id: `${laneId}:waiting`, laneId, label: WAITS, start: nowAfter(pills, from), end: Infinity, status: "paused" });
      } else if (live && status === "running" && !open) {
        pills.push({ id: `${laneId}:thinking`, laneId, label: "Working", start: nowAfter(pills, from), end: Infinity, status: "active" });
      }
    } else {
      pills.push({
        id: `subpill:${laneId}`,
        laneId,
        label:
          status === "queued" ? "Queued for slot"
          : status === "waiting" ? WAITS
          : oneLine(run.brief) || run.title,
        start: from,
        end: isOpen(status) ? Infinity : Math.max(from + 0.8, ended ?? 0),
        status: PILL_STATUS[status],
        meta: run.error,
      });
    }
    const pillsEnd = Math.max(...pills.map((p) => p.end));
    return { run, status, laneId, pills, spawn, over: ended ?? pillsEnd, tail: Math.max(ended ?? 0, pillsEnd) };
  };

  const leadPills: SwimlaneTask[] = [];
  const branches: Branch[] = [];
  for (const item of items) {
    if (item.kind === "group") leadPills.push(groupPill(item.group, rootTaskId, after(leadPills)));
    else branches.push(branchOf(item.run, after(leadPills)));
  }

  /* ---- What the lead does besides its steps: hand out work, think, write ---- */
  const ownSteps = items.flatMap((i) => (i.kind === "group" ? i.group.steps : []));
  const working = branches.filter((b) => b.status === "running");
  const blocked = live ? branches.filter((b) => b.status === "waiting") : [];
  const leadWaits =
    live &&
    (pendingFor.has(rootTaskId) ||
      ownSteps.some((s) => s.status === "waiting") ||
      // Somebody waits, and we aren't told who.
      ((hasPendingApproval || pendingFor.size > 0) && blocked.length === 0));
  const lastOpen = leadPills.filter((p) => p.end === Infinity).pop();
  if (leadWaits && lastOpen && !leadPills.some((p) => p.status === "paused")) makeWait(lastOpen);
  const leadBusy = Boolean(lastOpen);
  const speaking = ["token", "thinking", "writing"].includes(draft?.phase ?? "");
  const anyWaits = leadWaits || blocked.length > 0;
  /** Everything stands still until a person has decided: one that waits doesn't stop the others. */
  const waiting =
    anyWaits &&
    working.length === 0 &&
    !blocked.some((b) => isBusy(b.run.steps, Boolean(b.run.taskId && pendingFor.has(b.run.taskId)))) &&
    !isBusy(ownSteps, leadWaits) &&
    (leadWaits || !speaking);

  if (branches.length > 0) {
    const first = Math.min(...branches.map((b) => b.spawn));
    if (!leadPills.some((p) => p.start <= first + SAME)) {
      const start = Math.max(0, first - 0.5);
      const next = Math.min(...leadPills.map((p) => p.start));
      const dispatched = branches.some((b) => b.status !== "queued");
      leadPills.unshift({
        id: `${rootTaskId}:dispatch`,
        laneId: rootTaskId,
        label: dispatched ? "Delegated work" : "Coordinating",
        start,
        end: Math.max(start + 0.6, Math.min(start + 1.3, next)),
        status: dispatched ? "done" : "active",
      });
    }
  }
  /** What a subagent can have been started from: not the pill for what the lead is at now, which is gone afterwards. */
  const spawners = [...leadPills];

  const allOver = branches.length > 0 && branches.every((b) => !isOpen(b.status));
  const joinedAt = allOver ? Math.max(...branches.map((b) => b.over)) : 0;
  const tail = allOver ? Math.max(...branches.map((b) => b.tail)) : 0;
  /** The subagents are back, and the lead hasn't taken a step since. */
  const toSumUp = allOver && !leadPills.some((p) => p.start >= joinedAt - SAME);
  const leadEnd = Math.max(0, ...leadPills.map((p) => p.end));

  if (live && !leadBusy) {
    const quietSec = draft?.updatedAt ? (wallMs - draft.updatedAt) / 1000 : 0;
    const label = waiting || leadWaits
      ? WAITS
      : toSumUp && draft?.phase !== "writing"
        ? draft?.phase === "token" || draft?.text ? "Writing answer" : "Synthesizing answer"
        : branches.some((b) => isOpen(b.status)) && !speaking
          ? "Coordinating"
          : phaseWords(draft, quietSec);
    leadPills.push({
      id: `${rootTaskId}:phase`,
      laneId: rootTaskId,
      label,
      start: Math.max(leadEnd, nowAfter(leadPills), tail),
      end: Infinity,
      status: waiting || leadWaits ? "paused" : "active",
    });
  } else if (!live && (leadPills.length === 0 || (runStatus === "done" && toSumUp))) {
    const start = Math.max(leadEnd, tail);
    leadPills.push({
      id: `${rootTaskId}:answer`,
      laneId: rootTaskId,
      label:
        runStatus === "failed" ? "Failed"
        : runStatus === "cancelled" ? "Stopped"
        : branches.length > 0 ? "Synthesizing answer" : "Answered",
      start,
      end: Math.max(start + 1, finishedSec),
      status: runStatus === "done" ? "done" : "error",
    });
  } else if (runStatus === "done" && finishedSec - leadEnd >= Math.max(1.5, leastSec)) {
    // It wrote the answer after its last step. Otherwise the end of the line would be empty.
    leadPills.push({
      id: `${rootTaskId}:answer`,
      laneId: rootTaskId,
      label: "Answered",
      start: Math.max(leadEnd, nowAfter(leadPills)),
      end: finishedSec,
      status: "done",
    });
  }

  /* ---- Handoffs: only between pills that are there ---- */
  const handoffs: SwimlaneHandoff[] = [];
  for (const b of branches) {
    const from = spawners.filter((p) => p.start <= b.spawn + SAME).sort((x, y) => y.start - x.start)[0];
    if (from) {
      handoffs.push({
        id: `out:${b.laneId}`,
        fromTaskId: from.id,
        toTaskId: b.pills[0]!.id,
        sourceAnchor: "auto",
        atTime: b.spawn,
        status: HANDOFF_STATUS[b.status],
      });
    }
    if (isOpen(b.status)) continue;
    const to = leadPills.filter((p) => p.start >= b.over - SAME).sort((x, y) => x.start - y.start)[0];
    if (to) {
      handoffs.push({
        id: `in:${b.laneId}`,
        fromTaskId: b.pills[b.pills.length - 1]!.id,
        toTaskId: to.id,
        sourceAnchor: "end",
        status: b.status === "failed" ? "error" : "done",
      });
    }
  }

  /* ---- Lanes, card and numbers ---- */
  const lanes: SwimlaneAgent[] = [
    {
      id: rootTaskId,
      name: "Agent",
      tone: "blue",
      glyph: "plus",
      status: live ? "active" : runStatus === "done" ? "done" : "error",
    },
    ...branches.map(
      (b, i): SwimlaneAgent => ({
        id: b.laneId,
        name: b.run.title,
        role: "Subtask",
        parentId: rootTaskId,
        tone: TONES[i % TONES.length],
        glyph: GLYPHS[i % GLYPHS.length],
        status: LANE_STATUS[b.status],
      }),
    ),
  ];
  const tasks = [...leadPills, ...branches.flatMap((b) => b.pills)];

  // A subagent may have taken more steps than are still listed.
  const listed = [...ownSteps, ...branches.flatMap((b) => b.run.steps)];
  const unlisted = branches.reduce((sum, b) => sum + b.run.stepCount - b.run.steps.length, 0);
  const isUnfinished = (s: RunStep) => (isStepRunning(s) ? live || runStatus !== "done" : s.status !== "done" || Boolean(s.error));
  const total = listed.length + unlisted;
  const stepsMetric: Fraction =
    total > 0
      ? { completed: total - listed.filter(isUnfinished).length, total }
      : { completed: tasks.filter((t) => t.status === "done").length, total: tasks.length };
  const handoffsMetric: Fraction | undefined =
    branches.length > 0
      ? { completed: branches.filter((b) => b.status === "done").length, total: branches.length }
      : undefined;
  // Until the run ends there is always something left to do, also between two steps.
  const stillToDo = live && total > 0 && !listed.some(isStepRunning) ? 1 : 0;

  // On a line that doesn't scroll, there must be room for all of the last pill.
  const openSec = isFitted ? Math.max(1, leastSec) : 1;
  const lastEnd = Math.max(1, ...tasks.map((t) => (Number.isFinite(t.end) ? t.end : t.start + openSec)));
  const runtimeSeconds = live ? Math.floor(elapsed) : (wallSec ?? Math.max(finishedSec, lastEnd));
  const totalDuration = Math.max(lastEnd, live ? elapsed + AHEAD : finishedSec);
  const waitingCount = blocked.length + (leadWaits ? 1 : 0);

  return {
    title: oneLine(input.prompt) || "Agent run",
    subtitle: waiting
      ? WAITS
      : runStatus === "failed"
        ? "Failed"
        : runStatus === "cancelled"
          ? "Stopped"
          : anyWaits
            ? working.length > 0
              ? `${waitingCount} waiting for approval · ${working.length} active`
              : blocked.length > 0
                ? `${blocked.length} ${blocked.length === 1 ? "subtask" : "subtasks"} waiting for approval`
                : WAITS
            : live && branches.length > 1 && working.length > 0
              ? `${working.length} of ${branches.length} subtasks active`
              : undefined,
    status: live ? (waiting ? "paused" : "running") : runStatus === "done" ? "done" : "error",
    lanes,
    tasks,
    handoffs,
    startedAt: originMs - offsetMs,
    currentTime: elapsed,
    totalDuration,
    runtimeSeconds,
    fitToWidth: isFitted || totalDuration > LONGEST_SCROLLED,
    pixelsPerSecond: live ? pixelsPerSecond : undefined,
    handoffsMetric,
    stepsMetric,
    // Without subagents the card would show "Handoffs 0/0".
    metrics: handoffsMetric
      ? undefined
      : [
          { id: "runtime", label: "Runtime", value: formatSwimlaneRuntime(runtimeSeconds), isRuntime: true },
          { id: "steps", label: "Steps", value: `${stepsMetric.completed}/${stepsMetric.total}` },
        ],
    activeLaneId:
      live && !leadBusy && working.length > 0
        ? working.reduce((a, b) => (b.pills[b.pills.length - 1]!.start >= a.pills[a.pills.length - 1]!.start ? b : a)).laneId
        : rootTaskId,
    progress: runStatus === "done" ? 100 : (stepsMetric.completed / (stepsMetric.total + stillToDo)) * 100,
  };
}
