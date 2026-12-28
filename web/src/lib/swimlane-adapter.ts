import type {
  AgentGlyphPreset,
  AgentSwimlaneCardProps,
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneHandoff,
  SwimlaneTask,
  SwimlaneTaskStatus,
  SwimlaneTone,
} from "@/components/affectui/agent-swimlane-card";
import type { Artifact, StreamDraft } from "./api";
import {
  argOf,
  groupSteps,
  isStepRunning,
  kindOf,
  nestSteps,
  phaseWords,
  type RunStep,
  type StepKind,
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
  /** How wide the time line is on the page, in pixels: what a run that is shown at once is spread over. */
  fittedWidth?: number;
};

type Fraction = { completed: number; total: number };

export type RunSwimlane = Pick<AgentSwimlaneCardProps, "subtitle" | "pixelsPerSecond"> & {
  title: string;
  status: SwimlaneCardStatus;
  /** How the run stands, for a word beside its title. */
  statusLabel: "running" | "waiting" | "done" | "failed" | "stopped";
  /** It waits for the answer to a question, not for an approval. */
  asks: boolean;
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
  /** How many subtasks are done, of how many. Missing when the run had none. */
  handoffsMetric?: Fraction;
  activeLaneId: string;
};

const TONES: SwimlaneTone[] = ["purple", "emerald", "amber", "cyan", "indigo", "rose", "slate"];
const GLYPHS: AgentGlyphPreset[] = ["bridge", "funnel", "diamond", "corners", "grid", "bars", "spark"];

/** Two times this close, in seconds, are the same moment. */
const SAME = 0.05;
/**
 * How far the time line of a live run goes on past the present, in pixels: what is going on runs off the right edge
 * of the card, as something whose end nobody knows.
 */
const AHEAD_WIDTH = 200;
/** The same for a live run that is shown at once: a share of its length. */
const AHEAD_SHARE = 0.04;
const FITTED_WIDTH = 438;
/**
 * How many pixels a second of a live run gets, by how long it has run: a short one is read step by step, a long one
 * still fits a canvas that scrolls. Steps, not a slope: every change of scale puts the bars together anew.
 */
const LIVE_SCALES: readonly (readonly [upToSec: number, pixelsPerSecond: number])[] = [
  [180, 16],
  [480, 8],
  [1200, 4],
  [3600, 2],
];
/**
 * A bar has to be wide enough for all of its label, up to this many pixels: what is shorter is put together with the
 * bar beside it. So no bar is ever a stub with a letter and three dots.
 */
const LABEL_WIDTH = 208;
/** About how wide a label is drawn: the bar's padding, its mark, and each character. */
const LABEL_PADDING = 30;
const LABEL_MARK = 21;
const LABEL_CHAR = 7.2;
/** Thinking between two steps for at least this long, in seconds, is a bar of its own. Less is part of the step before. */
const LONG_THINK = 15;
/** The longest a bar says in words. */
const LABEL_LENGTH = 48;
const WAITS = "Waiting for approval";
const WAITS_FOR_ANSWER = "Waiting for an answer";
/** Whether the agent waits for the answer to a question. Subtasks never ask one. */
const asks = (steps: RunStep[]) => steps.some((s) => s.status === "waiting" && s.tool === "questions.ask");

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
const makeWait = (pill: SwimlaneTask, words = WAITS) => {
  pill.meta = [pill.label, pill.meta].filter(Boolean).join(" · ");
  pill.label = words;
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

/* ---- Which mark a bar gets ---- */

const FILE_SOURCES: Record<string, string> = {
  xlsx: "excel", xlsm: "excel", xls: "excel", csv: "csv", docx: "word", doc: "word",
  pptx: "powerpoint", ppt: "powerpoint", pdf: "pdf", py: "python",
};
const fileSource = (name?: string | null): string | undefined => {
  const ext = /\.([a-z0-9]{2,5})$/i.exec((name ?? "").trim())?.[1];
  return ext ? FILE_SOURCES[ext.toLowerCase()] : undefined;
};
const KIND_SOURCES: Record<string, string> = {
  pdf: "pdf", xlsx: "excel", spreadsheet: "excel", docx: "word", document: "word", pptx: "powerpoint",
  presentation: "powerpoint", csv: "csv",
};

/** What a step worked with: the kind of file it names, or else the tool it called. A hand-over has none. */
function stepSource(step: RunStep, files: Artifact[]): string | undefined {
  const place = step.tool.split(".")[0]!;
  if (place === "delegate") return undefined;
  if (step.tool === "sandbox.python") return "python";
  if (place !== "sandbox" && place !== "artifacts" && place !== "room_files") return place;
  const named = files.find((f) => step.args?.includes(f.artifact_id));
  const path = argOf(step, "path") ?? argOf(step, "output_path") ?? argOf(step, "title");
  return (
    fileSource(path) ?? fileSource(named?.name) ?? fileSource(named?.title) ?? KIND_SOURCES[named?.kind ?? ""] ?? place
  );
}

/** The source most of the steps have, the earliest of those that tie. */
function commonSource(steps: RunStep[], files: Artifact[]): string | undefined {
  const counts = new Map<string, number>();
  for (const source of known(steps.map((s) => stepSource(s, files)))) counts.set(source, (counts.get(source) ?? 0) + 1);
  return [...counts].reduce<[string, number] | undefined>((best, c) => (!best || c[1] > best[1] ? c : best), undefined)?.[0];
}

const SAID_SOURCES: [RegExp, string][] = [
  [/\b(power\s?point|pptx|slides?|deck)\b/i, "powerpoint"],
  [/\b(excel|xlsx|spreadsheet|workbook)\b/i, "excel"],
  [/\b(pdf)\b/i, "pdf"],
  [/\b(word|docx)\b/i, "word"],
];

/** What a subtask makes: the file it writes, or what its name says, or else what it is at. */
function subtaskSource(run: SubagentRun, files: Artifact[]): string | undefined {
  const made = run.steps.filter((s) => kindOf(s.tool) === "make");
  const written = known(made.map((s) => stepSource(s, files))).find((s) => s !== "sandbox" && s !== "artifacts");
  const said = SAID_SOURCES.find(([words]) => words.test(run.title))?.[1];
  return written ?? said ?? commonSource(run.steps.slice(-3), files);
}

/* ---- What an agent was at, piece by piece ---- */

/** Steps that went on at the same time: the calls of one turn of the model. */
type Burst = { steps: RunStep[]; start: number; /** Infinity while one of them goes on. */ end: number };

type PartKind = "steps" | "think" | "coordinate" | "now" | "answer";

/** One stretch of an agent's time. Stretches follow each other without a gap, and short ones are put together. */
type Part = {
  id: string;
  kind: PartKind;
  start: number;
  /** Infinity while it goes on. */
  end: number;
  label: string;
  steps: RunStep[];
  status: SwimlaneTaskStatus;
};

/**
 * Which of several things in one bar the bar is called after. What goes on now, then waiting for subtasks, then a
 * file that was made; of the rest, whatever took the most steps. Thinking only names a bar with nothing else in it.
 */
const STEP_RANK: Record<StepKind, number> = { make: 4, delegate: 3, code: 2, gather: 1, other: 0 };
const PART_WEIGHT: Record<Exclude<PartKind, "steps">, number> = { now: 1e6, coordinate: 1e5, think: 0, answer: 0 };
const stepsWeight = (kind: StepKind, count: number) => (kind === "make" ? 1e4 : 0) + count * 10 + STEP_RANK[kind];

/** What the model did before these steps, going by what it then called. */
function thoughtBefore(steps: RunStep[]): string {
  const first = steps[0];
  if (!first) return "Reasoning";
  if (first.tool === "sandbox.python" || first.tool === "sandbox.exec") return "Wrote code";
  if (kindOf(first.tool) === "make" || first.tool === "sandbox.write_file") return "Wrote the file";
  if (first.tool.startsWith("diagrams.")) return "Drew the diagram";
  return "Reasoning";
}

/** A subagent's lane, with when it was asked for and when it ended. */
type Branch = {
  run: SubagentRun;
  status: SubagentStatus;
  laneId: string;
  pills: SwimlaneTask[];
  spawn: number;
  /** When it ended. Infinity while it goes on. */
  over: number;
};

/**
 * A run as the swimlane card draws it: a lane for the agent and one for each subtask, live or saved.
 *
 * The agent's lane has no holes: every moment of the run belongs to a bar, from 0:00 on. A bar is a turn of steps
 * with the thinking that followed, long thinking is a bar of its own, and whatever is too short to carry a label
 * at the present scale is part of its neighbour. A subtask is one bar with its name, from when it was handed over.
 */
export function buildRunSwimlane(input: RunSwimlaneInput): RunSwimlane {
  const { rootTaskId, steps, subagents = [], draft, runStatus, hasPendingApproval = false, files = [] } = input;
  const live = runStatus === "running";
  const fittedWidth = Math.max(120, input.fittedWidth ?? FITTED_WIDTH);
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
  const scale = live ? LIVE_SCALES.find(([upTo]) => elapsed <= upTo)?.[1] : undefined;
  const isFitted = scale === undefined;
  const ahead = !live ? 0 : scale ? AHEAD_WIDTH / scale : Math.max(3, elapsed * AHEAD_SHARE);
  /** About how long the time line gets: exactly how long is known only with all the bars. */
  const span = Math.max(1, elapsed + ahead);
  const pixelsPerSecond = scale ?? fittedWidth / span;
  /** How long a bar is that has room for a short label: less than that isn't worth a bar of its own. */
  const leastSec = (LABEL_PADDING + 10 * LABEL_CHAR) / pixelsPerSecond;

  /* ---- Bursts: the steps of an agent, by when they went on ---- */
  const burstsOf = (own: RunStep[], first: number): Burst[] => {
    let cursor = first;
    const timed = own.map((step) => {
      const said = startMs(step);
      const start = said === undefined ? cursor : at(said);
      const ended = atTime(step.endedAt);
      // Nobody said when: it takes its place in line, and a moment of its own.
      const end = live && isStepRunning(step) ? Infinity : Math.max(start + (said === undefined ? 0.6 : 0), ended ?? 0);
      cursor = Math.max(cursor, Number.isFinite(end) ? end : start);
      return { step, start, end };
    });
    const bursts: Burst[] = [];
    for (const t of [...timed].sort((a, b) => a.start - b.start)) {
      const last = bursts[bursts.length - 1];
      // At the same time, or one right after the other: the calls of one turn.
      if (last && t.start <= last.end + SAME) {
        last.steps.push(t.step);
        last.end = Math.max(last.end, t.end);
      } else bursts.push({ steps: [t.step], start: t.start, end: t.end });
    }
    return bursts;
  };

  const stepsStatus = (own: RunStep[], open: boolean): SwimlaneTaskStatus => {
    if (open) return own.some((s) => s.status === "waiting") ? "paused" : "active";
    // Once the run is over, so is a step whose end we never heard of.
    if (own.some(isStepRunning)) return runStatus === "done" ? "done" : "error";
    const last = own[own.length - 1]!;
    return last.status === "failed" || last.status === "cancelled" || last.error ? "error" : "done";
  };
  const stepsPart = (burst: Burst, id: string, end: number): Part => ({
    id,
    kind: "steps",
    start: burst.start,
    end,
    label: "",
    steps: burst.steps,
    status: stepsStatus(burst.steps, end === Infinity),
  });

  /** What several parts that follow each other are as one bar. */
  const barOf = (group: Part[], laneId: string): SwimlaneTask => {
    const last = group[group.length - 1]!;
    const own = group.flatMap((p) => p.steps);
    const told: { weight: number; label: string; steps: RunStep[]; kind?: StepKind }[] = [];
    // One turn after another of the same kind reads as one line, as in the trace of the run.
    let turns: RunStep[] = [];
    const tell = (open: boolean) => {
      // A step whose end we never heard of isn't still going in a bar that is closed.
      const settled = open ? turns : turns.map((s) => (isStepRunning(s) ? { ...s, status: "done" } : s));
      for (const g of groupSteps(settled)) {
        const kind = kindOf(g.steps[0]!.tool);
        told.push({ weight: stepsWeight(kind, g.steps.length), label: g.title, steps: g.steps, kind });
      }
      turns = [];
    };
    for (const p of group) {
      turns.push(...p.steps);
      if (p.kind !== "steps") {
        tell(false);
        told.push({ weight: PART_WEIGHT[p.kind], label: p.label, steps: [] });
      }
    }
    tell(last.kind === "steps" && last.end === Infinity);
    const head = told.reduce((best, t) => (t.weight > best.weight ? t : best));
    // A bar has room for the first place that was looked into. All of them are in its description.
    const label = head.kind === "gather" ? head.label.split(/, | and /)[0]! : head.label;
    const labels = [...new Set(told.map((t) => t.label))];
    const named = files.filter((f) => own.some((s) => s.args?.includes(f.artifact_id))).map((f) => f.title || f.name);
    const more = [
      labels.length > 1 || label !== head.label ? labels.join(" · ") : undefined,
      named.length > 3 ? `${named.slice(0, 3).join(", ")} +${named.length - 3}` : named.join(", "),
    ].filter(Boolean);
    const bar: SwimlaneTask = {
      id: `${laneId}:${group[0]!.id}`,
      laneId,
      label: oneLine(label, LABEL_LENGTH),
      start: group[0]!.start,
      end: last.end,
      status: last.status,
      source: commonSource(head.steps, files),
      meta: more.join(" · ") || undefined,
    };
    if (bar.status === "paused") makeWait(bar, asks(own) ? WAITS_FOR_ANSWER : WAITS);
    return bar;
  };
  /** How long a bar has to be for all of its label to be read, in seconds. */
  const roomFor = (bar: SwimlaneTask) =>
    Math.min(LABEL_WIDTH, LABEL_PADDING + (bar.source ? LABEL_MARK : 0) + bar.label.length * LABEL_CHAR) / pixelsPerSecond;

  /** Parts as bars: one that is too short for its label takes in the next, and the last one goes into the one before. */
  const barsOf = (parts: Part[], laneId: string): SwimlaneTask[] => {
    const groups: Part[][] = [];
    const tooShort = (group: Part[]) => {
      const bar = barOf(group, laneId);
      return bar.end - bar.start < roomFor(bar) - 1e-6;
    };
    for (const part of parts.filter((p) => p.end - p.start > SAME)) {
      const cur = groups[groups.length - 1];
      if (cur && tooShort(cur)) cur.push(part);
      else groups.push([part]);
    }
    if (groups.length > 1 && tooShort(groups[groups.length - 1]!)) groups[groups.length - 2]!.push(...groups.pop()!);
    return groups.map((group) => barOf(group, laneId));
  };
  /** Two bars in a row that say the same are one bar. */
  const joined = (bars: SwimlaneTask[]): SwimlaneTask[] => {
    const out: SwimlaneTask[] = [];
    for (const bar of bars) {
      const last = out[out.length - 1];
      if (last && last.label === bar.label && last.status === bar.status && Number.isFinite(last.end)) {
        last.end = bar.end;
        last.meta = [...new Set([last.meta, bar.meta].filter(Boolean).join(" · ").split(" · "))].join(" · ") || undefined;
      } else out.push(bar);
    }
    return out;
  };

  /* ---- Subtasks: one bar each, from when the work was handed over ---- */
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
    // A shorter wait would only be a stub in front of the bar.
    const waited =
      status !== "queued" && queued !== undefined && started !== undefined && started - queued >= Math.max(1, leastSec);
    const pills: SwimlaneTask[] = waited
      ? [{ id: `${laneId}:queued`, laneId, label: "Queued", start: queued, end: started, status: "pending" }]
      : [];
    const from = waited ? started : spawn;
    const stepTimes = run.steps.flatMap((s) => known([startMs(s), parseMs(s.endedAt)]).map(at));
    const lastHeard = Math.max(from, ...stepTimes);
    const open = isOpen(status);
    const end = open ? Infinity : Math.max(from + 0.8, atTime(run.endedAt) ?? lastHeard);
    const title = run.title !== "Subtask" ? run.title : oneLine(run.brief, LABEL_LENGTH) || run.title;
    const latest = groupSteps(run.steps).pop()?.title;
    const count = run.stepCount > 0 ? `${run.stepCount} ${run.stepCount === 1 ? "step" : "steps"}` : undefined;
    const bar: SwimlaneTask = {
      id: `${laneId}:work`,
      laneId,
      label: oneLine(title, LABEL_LENGTH),
      start: from,
      end,
      status: PILL_STATUS[status],
      source: subtaskSource(run, files),
      meta:
        [status === "queued" ? "Queued for a slot" : status === "failed" ? run.error : open ? latest : undefined, count]
          .filter(Boolean)
          .join(" · ") || undefined,
    };
    pills.push(bar);
    if (status === "waiting") {
      // Its name stays on what it did so far, where that is long enough to carry it.
      const asked = atTime(run.steps.find((s) => s.status === "waiting")?.startedAt) ?? lastHeard;
      const since = Math.min(Math.max(asked, from), Math.max(from, elapsed));
      if (since - from >= leastSec) {
        bar.end = since;
        bar.status = "active";
        pills.push({ id: `${laneId}:waiting`, laneId, label: WAITS, start: since, end: Infinity, status: "paused", meta: bar.label });
      } else makeWait(bar);
    }
    return { run, status, laneId, pills, spawn, over: end };
  };

  /* ---- The agent's own lane ---- */
  const ownSteps = items.flatMap((i) => (i.kind === "group" ? i.group.steps : []));
  const bursts = burstsOf(ownSteps, 0);
  const branches: Branch[] = [];
  {
    // Where a subtask with no time of its own goes: after the agent's steps that were listed before it.
    let listed = 0;
    for (const item of items) {
      if (item.kind === "group") listed += item.group.steps.length;
      else {
        const before = bursts.filter((b) => b.steps.some((s) => ownSteps.indexOf(s) < listed));
        const last = before[before.length - 1];
        branches.push(branchOf(item.run, last ? (Number.isFinite(last.end) ? last.end : last.start) : 0));
      }
    }
  }

  const working = branches.filter((b) => b.status === "running");
  const blocked = live ? branches.filter((b) => b.status === "waiting") : [];
  const leadWaits =
    live &&
    (pendingFor.has(rootTaskId) ||
      ownSteps.some((s) => s.status === "waiting") ||
      // Somebody waits, and we aren't told who.
      ((hasPendingApproval || pendingFor.size > 0) && blocked.length === 0));
  const leadAsks = leadWaits && asks(ownSteps);
  const leadBusy = bursts.some((b) => b.end === Infinity);
  const speaking = ["token", "thinking", "writing"].includes(draft?.phase ?? "");
  const anyWaits = leadWaits || blocked.length > 0;
  /** Everything stands still until a person has decided: one that waits doesn't stop the others. */
  const waiting =
    anyWaits &&
    working.length === 0 &&
    !blocked.some((b) => isBusy(b.run.steps, Boolean(b.run.taskId && pendingFor.has(b.run.taskId)))) &&
    !isBusy(ownSteps, leadWaits) &&
    (leadWaits || !speaking);

  const allOver = branches.length > 0 && branches.every((b) => !isOpen(b.status));
  const joinedAt = allOver ? Math.max(...branches.map((b) => b.over)) : Infinity;
  const openAt = (t: number) => branches.some((b) => b.spawn <= t + SAME && t < b.over - SAME);
  const quietSec = draft?.updatedAt ? (wallMs - draft.updatedAt) / 1000 : 0;
  const answering = draft?.phase === "token" || Boolean(draft?.text) ? "Writing answer" : "Synthesizing answer";

  type Mark = { t: number; burst?: Burst; spawn?: true; join?: true };
  const marks: Mark[] = [
    ...bursts.map((burst): Mark => ({ t: burst.start, burst })),
    ...branches.map((b): Mark => ({ t: b.spawn, spawn: true })),
    // What it does with their work, once all of it is back. A run that failed did nothing with it.
    ...(allOver && (live || runStatus === "done") ? [{ t: joinedAt, join: true } as Mark] : []),
  ].sort((a, b) => a.t - b.t);

  /** Where the lane ends, if the run is over. */
  const laneEnd = live ? Infinity : Math.max(elapsed, ...marks.map((m) => m.burst?.end ?? m.t));
  const parts: Part[] = [];
  const push = (part: Part) => {
    const last = parts[parts.length - 1];
    // Waiting for subtasks goes on through the next of them being handed over.
    if (last && last.kind === "coordinate" && part.kind === "coordinate") last.end = part.end;
    else if (part.end - part.start > SAME) parts.push(part);
  };
  /** What the agent is at where no step of its own is going on: waiting for its subtasks, or thinking. */
  const between = (id: string, start: number, end: number, next: Mark | undefined): Part => {
    const open = end === Infinity;
    if (openAt(start)) {
      const label = open ? (speaking ? phaseWords(draft, quietSec) : "Coordinating") : "Delegated work";
      return { id, kind: "coordinate", start, end, label, steps: [], status: open ? "active" : "done" };
    }
    if (open) {
      const label = start >= joinedAt - SAME && draft?.phase !== "writing" ? answering : phaseWords(draft, quietSec);
      return { id, kind: "now", start, end, label, steps: [], status: "active" };
    }
    const label = next?.burst ? thoughtBefore(next.burst.steps) : next?.spawn ? "Planned subtasks" : "Reasoning";
    return { id, kind: "think", start, end, label, steps: [], status: "done" };
  };

  let cursor = 0;
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    const until = next ? Math.max(next.t, cursor) : laneEnd;
    // Before the first step, and before whatever starts later than the last thing ended.
    if (mark.t - cursor > SAME) {
      push(between(i === 0 ? "start" : `gap${i}`, cursor, mark.t, mark));
      cursor = mark.t;
    }
    if (mark.burst) {
      const burst = mark.burst;
      const id = burst.steps[0]!.id;
      // From where the lane has got to: a turn that starts a moment after the last thing ended leaves no hole.
      const start = cursor;
      if (burst.end === Infinity) {
        push({ ...stepsPart(burst, id, Infinity), start });
        cursor = Infinity;
        return;
      }
      // The steps took a moment; their bar is as long as its label, out of the thinking that followed.
      const room = roomFor(barOf([stepsPart(burst, id, burst.end)], rootTaskId));
      const stops = Math.max(burst.end, Math.min(start + room, until));
      const quiet = until - burst.end;
      if (!next && live) {
        // What goes on now has a bar of its own once the last steps have theirs.
        const now = Math.max(elapsed, burst.end);
        if (now - start >= room) {
          push({ ...stepsPart(burst, id, stops), start });
          push(between("phase", stops, Infinity, undefined));
        } else push({ ...between("phase", start, Infinity, undefined), id, steps: burst.steps });
        cursor = Infinity;
      } else if (!next) {
        // It wrote the answer after its last step. Otherwise the end of the line would be empty.
        const answered = runStatus === "done" && !openAt(stops) && quiet >= Math.max(1.5, leastSec) && until - stops >= leastSec;
        push({ ...stepsPart(burst, id, answered ? stops : Math.max(until, start + 0.6)), start });
        if (answered) push({ id: "answer", kind: "answer", start: stops, end: until, label: "Answered", steps: [], status: "done" });
        cursor = until;
      } else if (quiet >= LONG_THINK && until - stops >= leastSec) {
        push({ ...stepsPart(burst, id, stops), start });
        push(between(`${id}:after`, stops, until, next));
        cursor = until;
      } else {
        push({ ...stepsPart(burst, id, until), start });
        cursor = until;
      }
      return;
    }
    if (cursor === Infinity || until - cursor <= SAME) return;
    if (mark.join) {
      if (until === Infinity) push(between("phase", cursor, Infinity, undefined));
      else if (next) push(between(`joined${i}`, cursor, until, next));
      else {
        push({
          id: "answer", kind: "answer", start: cursor, end: Math.max(cursor + 1, until), label: "Synthesizing answer",
          steps: [], status: "done",
        });
      }
    } else push(between(`spawn${i}`, cursor, until, next));
    cursor = until;
  });
  if (marks.length === 0) {
    if (live) push(between("phase", 0, Infinity, undefined));
    else {
      push({
        id: "answer", kind: "answer", start: 0, end: Math.max(1, finishedSec), steps: [],
        label: runStatus === "failed" ? "Failed" : runStatus === "cancelled" ? "Stopped" : "Answered",
        status: runStatus === "done" ? "done" : "error",
      });
    }
  }

  const leadPills = joined(barsOf(parts, rootTaskId));
  const openPill = leadPills.filter((p) => p.end === Infinity).pop();
  if (openPill && (waiting || leadWaits) && openPill.status !== "paused") makeWait(openPill, leadAsks ? WAITS_FOR_ANSWER : WAITS);

  /* ---- Handoffs: out of the bar the agent was at, back into the one it is at then ---- */
  const handoffs: SwimlaneHandoff[] = [];
  for (const b of branches) {
    const earlier = leadPills.filter((p) => p.start < b.spawn - SAME);
    const from = earlier[earlier.length - 1] ?? leadPills[0];
    if (from) {
      handoffs.push({
        id: `out:${b.laneId}`,
        fromTaskId: from.id,
        toTaskId: b.pills[0]!.id,
        sourceAnchor: "bottom",
        atTime: b.spawn,
        status: HANDOFF_STATUS[b.status],
      });
    }
    if (isOpen(b.status)) continue;
    const back = leadPills.filter((p) => p.start <= b.over + SAME);
    const to = back[back.length - 1];
    if (to && to.end > b.over + SAME) {
      handoffs.push({
        id: `in:${b.laneId}`,
        fromTaskId: b.pills[b.pills.length - 1]!.id,
        toTaskId: to.id,
        sourceAnchor: "end",
        targetAnchor: "edge",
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
  const handoffsMetric: Fraction | undefined =
    branches.length > 0
      ? { completed: branches.filter((b) => b.status === "done").length, total: branches.length }
      : undefined;

  // On a line that doesn't scroll, there must be room for all of the last bar.
  const openSec = isFitted ? Math.max(1, leastSec) : 1;
  const lastEnd = Math.max(1, ...tasks.map((t) => (Number.isFinite(t.end) ? t.end : t.start + openSec)));
  const runtimeSeconds = live ? Math.floor(elapsed) : (wallSec ?? Math.max(finishedSec, lastEnd));
  const totalDuration = Math.max(lastEnd, live ? elapsed + ahead : finishedSec);
  const waitingCount = blocked.length + (leadWaits ? 1 : 0);

  return {
    title: oneLine(input.prompt) || "Agent run",
    // Only what the word for how the run stands doesn't say already.
    subtitle:
      !live || waiting
        ? undefined
        : anyWaits
          ? working.length > 0
            ? `${waitingCount} ${leadAsks ? "waiting" : "waiting for approval"} · ${working.length} active`
            : blocked.length > 0
              ? `${blocked.length} ${blocked.length === 1 ? "subtask" : "subtasks"} waiting for approval`
              : leadAsks ? WAITS_FOR_ANSWER : WAITS
          : branches.length > 1 && working.length > 0
            ? `${working.length} of ${branches.length} subtasks active`
            : undefined,
    status: live ? (waiting ? "paused" : "running") : runStatus === "done" ? "done" : "error",
    asks: leadAsks,
    statusLabel: live ? (waiting ? "waiting" : "running") : runStatus === "done" ? "done" : runStatus === "failed" ? "failed" : "stopped",
    lanes,
    tasks,
    handoffs,
    startedAt: originMs - offsetMs,
    currentTime: elapsed,
    totalDuration,
    runtimeSeconds,
    fitToWidth: isFitted,
    pixelsPerSecond: scale,
    handoffsMetric,
    activeLaneId:
      live && !leadBusy && working.length > 0
        ? working.reduce((a, b) => (b.spawn >= a.spawn ? b : a)).laneId
        : rootTaskId,
  };
}
