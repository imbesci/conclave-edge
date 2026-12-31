import type { AgentSwimlaneCardProps } from "@/components/affectui/swimlane/agent-swimlane-card";
import type {
  AgentGlyphPreset,
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneHandoff,
  SwimlaneTask,
  SwimlaneTaskStatus,
  SwimlaneTone,
} from "@/components/affectui/swimlane/swimlane-types";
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

export type SwimlaneDraft = Pick<
  StreamDraft,
  "phase" | "writing" | "updatedAt" | "started_at" | "serverClockOffsetMs"
> & {
  text?: string;
};

export type RunSwimlaneInput = {
  rootTaskId: string;
  prompt?: string | null;
  steps: RunStep[];
  subagents?: SubagentInfo[];
  draft?: SwimlaneDraft;
  startedAt?: string | number;
  durationMs?: number;
  endedAt?: string | number | null;
  runStatus: "running" | "done" | "failed" | "cancelled";
  hasPendingApproval?: boolean;
  pendingApprovalTaskIds?: string[];
  files?: Artifact[];
  nowMs?: number;
  clockOffsetMs?: number;
  fittedWidth?: number;
};

type Fraction = { completed: number; total: number };

export type RunSwimlane = Pick<AgentSwimlaneCardProps, "subtitle" | "pixelsPerSecond"> & {
  title: string;
  status: SwimlaneCardStatus;
  statusLabel: "running" | "waiting" | "done" | "failed" | "stopped";
  asks: boolean;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  handoffs: SwimlaneHandoff[];
  startedAt: number;
  currentTime: number;
  totalDuration: number;
  runtimeSeconds: number;
  fitToWidth: boolean;
  handoffsMetric?: Fraction;
  activeLaneId: string;
};

const TONES: SwimlaneTone[] = ["purple", "emerald", "amber", "cyan", "indigo", "rose", "slate"];
const GLYPHS: AgentGlyphPreset[] = ["bridge", "funnel", "diamond", "corners", "grid", "bars", "spark"];

const SAME = 0.05;
const AHEAD_WIDTH = 200;
const AHEAD_SHARE = 0.04;
const FITTED_WIDTH = 438;
const LIVE_SCALES: readonly (readonly [upToSec: number, pixelsPerSecond: number])[] = [
  [180, 16],
  [480, 8],
  [1200, 4],
  [3600, 2],
];
const LABEL_WIDTH = 208;
const LABEL_PADDING = 30;
const LABEL_MARK = 21;
const LABEL_CHAR = 7.2;
const LONG_THINK = 15;
const LABEL_LENGTH = 48;
const WAITS = "Waiting for approval";
const WAITS_FOR_ANSWER = "Waiting for an answer";
const asks = (steps: RunStep[]) => steps.some((s) => s.status === "waiting" && s.tool === "questions.ask");

const parseMs = (value?: string | number | null): number | undefined => {
  const ms = typeof value === "string" ? Date.parse(value) : value;
  return ms !== undefined && ms !== null && Number.isFinite(ms) ? ms : undefined;
};

export function oneLine(text: string | null | undefined, max = 56): string {
  const line = (text ?? "").trim().replace(/\s+/g, " ");
  if (line.length <= max) return line;
  const space = line.slice(0, max).lastIndexOf(" ");
  return `${line.slice(0, space > max * 0.6 ? space : max - 1).replace(/[\s.,;:\-\uD800-\uDBFF]+$/, "")}…`;
}

const startMs = (s: RunStep) => parseMs(s.startedAt) ?? parseMs(s.queuedAt);
const known = <T>(values: (T | undefined)[]) => values.filter((v): v is T => v !== undefined);
const isOpen = (status: SubagentStatus) => status !== "done" && status !== "failed";
const isBusy = (steps: RunStep[], waits: boolean) => {
  const running = steps.filter((s) => s.status === "running").length;
  return running > (waits && !steps.some((s) => s.status === "waiting") ? 1 : 0);
};
const makeWait = (pill: SwimlaneTask, words = WAITS) => {
  pill.meta = [pill.label, pill.meta].filter(Boolean).join(" · ");
  pill.label = words;
  pill.status = "paused";
};

const PILL_STATUS: Record<SubagentStatus, SwimlaneTaskStatus> = {
  running: "active",
  waiting: "paused",
  queued: "pending",
  done: "done",
  failed: "error",
};
const LANE_STATUS: Record<SubagentStatus, SwimlaneAgent["status"]> = {
  running: "active",
  waiting: "active",
  queued: "idle",
  done: "done",
  failed: "error",
};
const HANDOFF_STATUS: Record<SubagentStatus, SwimlaneHandoff["status"]> = {
  running: "active",
  waiting: "active",
  queued: "pending",
  done: "done",
  failed: "error",
};

const FILE_SOURCES: Record<string, string> = {
  xlsx: "excel",
  xlsm: "excel",
  xls: "excel",
  csv: "csv",
  docx: "word",
  doc: "word",
  pptx: "powerpoint",
  ppt: "powerpoint",
  pdf: "pdf",
  py: "python",
};
const fileSource = (name?: string | null): string | undefined => {
  const ext = /\.([a-z0-9]{2,5})$/i.exec((name ?? "").trim())?.[1];
  return ext ? FILE_SOURCES[ext.toLowerCase()] : undefined;
};
const KIND_SOURCES: Record<string, string> = {
  pdf: "pdf",
  xlsx: "excel",
  spreadsheet: "excel",
  docx: "word",
  document: "word",
  pptx: "powerpoint",
  presentation: "powerpoint",
  csv: "csv",
};

function stepSource(step: RunStep, files: Artifact[]): string | undefined {
  const place = step.tool.split(".")[0]!;
  if (place === "delegate") return undefined;
  if (step.tool === "sandbox.python") return "python";
  if (place !== "sandbox" && place !== "artifacts" && place !== "room_files") return place;
  const named = files.find((f) => step.args?.includes(f.artifact_id));
  const path = argOf(step, "path") ?? argOf(step, "output_path") ?? argOf(step, "title");
  return (
    fileSource(path) ??
    fileSource(named?.name) ??
    fileSource(named?.title) ??
    KIND_SOURCES[named?.kind ?? ""] ??
    place
  );
}

function commonSource(steps: RunStep[], files: Artifact[]): string | undefined {
  const counts = new Map<string, number>();
  for (const source of known(steps.map((s) => stepSource(s, files))))
    counts.set(source, (counts.get(source) ?? 0) + 1);
  return [...counts].reduce<[string, number] | undefined>(
    (best, c) => (!best || c[1] > best[1] ? c : best),
    undefined,
  )?.[0];
}

const SAID_SOURCES: [RegExp, string][] = [
  [/\b(power\s?point|pptx|slides?|deck)\b/i, "powerpoint"],
  [/\b(excel|xlsx|spreadsheet|workbook)\b/i, "excel"],
  [/\b(pdf)\b/i, "pdf"],
  [/\b(word|docx)\b/i, "word"],
];

function subtaskSource(run: SubagentRun, files: Artifact[]): string | undefined {
  const made = run.steps.filter((s) => kindOf(s.tool) === "make");
  const written = known(made.map((s) => stepSource(s, files))).find(
    (s) => s !== "sandbox" && s !== "artifacts",
  );
  const said = SAID_SOURCES.find(([words]) => words.test(run.title))?.[1];
  return written ?? said ?? commonSource(run.steps.slice(-3), files);
}

type Burst = { steps: RunStep[]; start: number; end: number };

type PartKind = "steps" | "think" | "coordinate" | "now" | "answer";

type Part = {
  id: string;
  kind: PartKind;
  start: number;
  end: number;
  label: string;
  steps: RunStep[];
  status: SwimlaneTaskStatus;
};

const STEP_RANK: Record<StepKind, number> = { make: 4, delegate: 3, code: 2, gather: 1, other: 0 };
const PART_WEIGHT: Record<Exclude<PartKind, "steps">, number> = {
  now: 1e6,
  coordinate: 1e5,
  think: 0,
  answer: 0,
};
const stepsWeight = (kind: StepKind, count: number) =>
  (kind === "make" ? 1e4 : 0) + count * 10 + STEP_RANK[kind];

function thoughtBefore(steps: RunStep[]): string {
  const first = steps[0];
  if (!first) return "Reasoning";
  if (first.tool === "sandbox.python" || first.tool === "sandbox.exec") return "Wrote code";
  if (kindOf(first.tool) === "make" || first.tool === "sandbox.write_file") return "Wrote the file";
  if (first.tool.startsWith("diagrams.")) return "Drew the diagram";
  return "Reasoning";
}

type Branch = {
  run: SubagentRun;
  status: SubagentStatus;
  laneId: string;
  pills: SwimlaneTask[];
  spawn: number;
  over: number;
};

function createBurstTiming(
  runStatus: "failed" | "done" | "running" | "cancelled",
  live: boolean,
  at: (ms: number) => number,
  atTime: (iso?: string) => number | undefined,
) {
  const burstsOf = (own: RunStep[], first: number): Burst[] => {
    let cursor = first;
    const timed = own.map((step) => {
      const said = startMs(step);
      const start = said === undefined ? cursor : at(said);
      const ended = atTime(step.endedAt);
      const end =
        live && isStepRunning(step) ? Infinity : Math.max(start + (said === undefined ? 0.6 : 0), ended ?? 0);
      cursor = Math.max(cursor, Number.isFinite(end) ? end : start);
      return { step, start, end };
    });
    const bursts: Burst[] = [];
    for (const t of [...timed].sort((a, b) => a.start - b.start)) {
      const last = bursts[bursts.length - 1];
      if (last && t.start <= last.end + SAME) {
        last.steps.push(t.step);
        last.end = Math.max(last.end, t.end);
      } else bursts.push({ steps: [t.step], start: t.start, end: t.end });
    }
    return bursts;
  };

  const stepsStatus = (own: RunStep[], open: boolean): SwimlaneTaskStatus => {
    if (open) return own.some((s) => s.status === "waiting") ? "paused" : "active";
    if (own.some(isStepRunning)) return runStatus === "done" ? "done" : "error";
    const last = own[own.length - 1]!;
    return last.status === "failed" || last.status === "cancelled" || last.error ? "error" : "done";
  };
  return { burstsOf, stepsStatus };
}

function createBarBuilders(
  files: Artifact[],
  pixelsPerSecond: number,
  stepsStatus: (own: RunStep[], open: boolean) => SwimlaneTaskStatus,
) {
  const stepsPart = (burst: Burst, id: string, end: number): Part => ({
    id,
    kind: "steps",
    start: burst.start,
    end,
    label: "",
    steps: burst.steps,
    status: stepsStatus(burst.steps, end === Infinity),
  });

  const barOf = (group: Part[], laneId: string): SwimlaneTask => {
    const last = group[group.length - 1]!;
    const own = group.flatMap((p) => p.steps);
    const told: { weight: number; label: string; steps: RunStep[]; kind?: StepKind }[] = [];
    let turns: RunStep[] = [];
    const tell = (open: boolean) => {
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
    const label = head.kind === "gather" ? head.label.split(/, | and /)[0]! : head.label;
    const labels = [...new Set(told.map((t) => t.label))];
    const named = files
      .filter((f) => own.some((s) => s.args?.includes(f.artifact_id)))
      .map((f) => f.title || f.name);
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
  const roomFor = (bar: SwimlaneTask) =>
    Math.min(LABEL_WIDTH, LABEL_PADDING + (bar.source ? LABEL_MARK : 0) + bar.label.length * LABEL_CHAR) /
    pixelsPerSecond;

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
    if (groups.length > 1 && tooShort(groups[groups.length - 1]!))
      groups[groups.length - 2]!.push(...groups.pop()!);
    return groups.map((group) => barOf(group, laneId));
  };
  const joined = (bars: SwimlaneTask[]): SwimlaneTask[] => {
    const out: SwimlaneTask[] = [];
    for (const bar of bars) {
      const last = out[out.length - 1];
      if (last && last.label === bar.label && last.status === bar.status && Number.isFinite(last.end)) {
        last.end = bar.end;
        last.meta =
          [...new Set([last.meta, bar.meta].filter(Boolean).join(" · ").split(" · "))].join(" · ") ||
          undefined;
      } else out.push(bar);
    }
    return out;
  };
  return { stepsPart, barOf, roomFor, barsOf, joined };
}

type CreateBranchBuilderOptions = {
  rootTaskId: string;
  runStatus: "failed" | "done" | "running" | "cancelled";
  files: Artifact[];
  live: boolean;
  pendingFor: Set<string>;
  at: (ms: number) => number;
  atTime: (iso?: string) => number | undefined;
  elapsed: number;
  leastSec: number;
};

function createBranchBuilder({
  rootTaskId,
  runStatus,
  files,
  live,
  pendingFor,
  at,
  atTime,
  elapsed,
  leastSec,
}: CreateBranchBuilderOptions) {
  const laneIds = new Set([rootTaskId]);
  const branchOf = (run: SubagentRun, leadAt: number): Branch => {
    const laneId =
      known([run.delegate?.id, run.spawnedFromStepId, run.taskId]).find((id) => !laneIds.has(id)) ?? run.id;
    laneIds.add(laneId);
    const waits =
      Boolean(run.taskId && pendingFor.has(run.taskId)) || run.steps.some((s) => s.status === "waiting");
    const status: SubagentStatus =
      live && isOpen(run.status)
        ? waits
          ? "waiting"
          : run.status
        : !isOpen(run.status)
          ? run.status
          : runStatus === "done"
            ? "done"
            : "failed";
    const queued = atTime(run.queuedAt);
    const started = atTime(run.startedAt);
    const spawn = queued ?? started ?? leadAt;
    const waited =
      status !== "queued" &&
      queued !== undefined &&
      started !== undefined &&
      started - queued >= Math.max(1, leastSec);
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
    const count =
      run.stepCount > 0 ? `${run.stepCount} ${run.stepCount === 1 ? "step" : "steps"}` : undefined;
    const bar: SwimlaneTask = {
      id: `${laneId}:work`,
      laneId,
      label: oneLine(title, LABEL_LENGTH),
      start: from,
      end,
      status: PILL_STATUS[status],
      source: subtaskSource(run, files),
      meta:
        [
          status === "queued"
            ? "Queued for a slot"
            : status === "failed"
              ? run.error
              : open
                ? latest
                : undefined,
          count,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
    };
    pills.push(bar);
    if (status === "waiting") {
      const asked = atTime(run.steps.find((s) => s.status === "waiting")?.startedAt) ?? lastHeard;
      const since = Math.min(Math.max(asked, from), Math.max(from, elapsed));
      if (since - from >= leastSec) {
        bar.end = since;
        bar.status = "active";
        pills.push({
          id: `${laneId}:waiting`,
          laneId,
          label: WAITS,
          start: since,
          end: Infinity,
          status: "paused",
          meta: bar.label,
        });
      } else makeWait(bar);
    }
    return { run, status, laneId, pills, spawn, over: end };
  };
  return branchOf;
}

type BuildLanesOptions = {
  rootTaskId: string;
  runStatus: "running" | "failed" | "done" | "cancelled";
  live: boolean;
  branches: Branch[];
  leadPills: SwimlaneTask[];
  handoffs: SwimlaneHandoff[];
};

function buildLanes({ rootTaskId, runStatus, live, branches, leadPills, handoffs }: BuildLanesOptions) {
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

  const lanes: SwimlaneAgent[] = [
    {
      id: rootTaskId,
      name: "Agent",
      tone: "blue",
      glyph: "plus",
      status: live ? "active" : runStatus === "done" ? "done" : "error",
    },
    ...branches.map((b, i): SwimlaneAgent => ({
      id: b.laneId,
      name: b.run.title,
      role: "Subtask",
      parentId: rootTaskId,
      tone: TONES[i % TONES.length],
      glyph: GLYPHS[i % GLYPHS.length],
      status: LANE_STATUS[b.status],
    })),
  ];
  return lanes;
}

export function buildRunSwimlane(input: RunSwimlaneInput): RunSwimlane {
  const {
    rootTaskId,
    steps,
    subagents = [],
    draft,
    runStatus,
    hasPendingApproval = false,
    files = [],
  } = input;
  const live = runStatus === "running";
  const fittedWidth = Math.max(120, input.fittedWidth ?? FITTED_WIDTH);
  const pendingFor = new Set(live ? input.pendingApprovalTaskIds : []);
  const items = nestSteps(steps, rootTaskId, subagents);

  const heard = known([
    ...steps.flatMap((s) => [startMs(s), parseMs(s.endedAt)]),
    ...subagents.flatMap((s) => [s.queued_at, s.started_at, s.ended_at].map(parseMs)),
  ]);
  const wallMs = input.nowMs ?? Date.now();
  const saidOffsetMs = input.clockOffsetMs ?? draft?.serverClockOffsetMs ?? 0;
  const offsetMs = live && heard.length ? Math.max(saidOffsetMs, Math.max(...heard) - wallMs) : saidOffsetMs;
  const serverNowMs = wallMs + offsetMs;
  const originMs =
    parseMs(draft?.started_at) ??
    parseMs(input.startedAt) ??
    (heard.length ? Math.min(...heard) : serverNowMs);
  const at = (ms: number) => Math.max(0, (ms - originMs) / 1000);
  const atTime = (iso?: string) => {
    const ms = parseMs(iso);
    return ms === undefined ? undefined : at(ms);
  };
  const endedMs = live ? undefined : parseMs(input.endedAt);
  const wallSec = endedMs !== undefined && endedMs >= originMs ? at(endedMs) : undefined;
  const finishedSec = wallSec ?? Math.max(0, (input.durationMs ?? 0) / 1000);
  const elapsed = Math.max(live ? at(serverNowMs) : finishedSec, ...heard.map(at));
  const scale = live ? LIVE_SCALES.find(([upTo]) => elapsed <= upTo)?.[1] : undefined;
  const isFitted = scale === undefined;
  const ahead = !live ? 0 : scale ? AHEAD_WIDTH / scale : Math.max(3, elapsed * AHEAD_SHARE);
  const span = Math.max(1, elapsed + ahead);
  const pixelsPerSecond = scale ?? fittedWidth / span;
  const leastSec = (LABEL_PADDING + 10 * LABEL_CHAR) / pixelsPerSecond;

  const { burstsOf, stepsStatus } = createBurstTiming(runStatus, live, at, atTime);
  const { stepsPart, barOf, roomFor, barsOf, joined } = createBarBuilders(
    files,
    pixelsPerSecond,
    stepsStatus,
  );

  const branchOf = createBranchBuilder({
    rootTaskId,
    runStatus,
    files,
    live,
    pendingFor,
    at,
    atTime,
    elapsed,
    leastSec,
  });

  const ownSteps = items.flatMap((i) => (i.kind === "group" ? i.group.steps : []));
  const bursts = burstsOf(ownSteps, 0);
  const branches: Branch[] = [];
  {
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
      ((hasPendingApproval || pendingFor.size > 0) && blocked.length === 0));
  const leadAsks = leadWaits && asks(ownSteps);
  const leadBusy = bursts.some((b) => b.end === Infinity);
  const speaking = ["token", "thinking", "writing"].includes(draft?.phase ?? "");
  const anyWaits = leadWaits || blocked.length > 0;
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
  const answering =
    draft?.phase === "token" || Boolean(draft?.text) ? "Writing answer" : "Synthesizing answer";

  type Mark = { t: number; burst?: Burst; spawn?: true; join?: true };
  const marks: Mark[] = [
    ...bursts.map((burst): Mark => ({ t: burst.start, burst })),
    ...branches.map((b): Mark => ({ t: b.spawn, spawn: true })),
    ...(allOver && (live || runStatus === "done") ? [{ t: joinedAt, join: true } as Mark] : []),
  ].sort((a, b) => a.t - b.t);

  const laneEnd = live ? Infinity : Math.max(elapsed, ...marks.map((m) => m.burst?.end ?? m.t));
  const parts: Part[] = [];
  const push = (part: Part) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === "coordinate" && part.kind === "coordinate") last.end = part.end;
    else if (part.end - part.start > SAME) parts.push(part);
  };
  const between = (id: string, start: number, end: number, next: Mark | undefined): Part => {
    const open = end === Infinity;
    if (openAt(start)) {
      const label = open ? (speaking ? phaseWords(draft, quietSec) : "Coordinating") : "Delegated work";
      return { id, kind: "coordinate", start, end, label, steps: [], status: open ? "active" : "done" };
    }
    if (open) {
      const label =
        start >= joinedAt - SAME && draft?.phase !== "writing" ? answering : phaseWords(draft, quietSec);
      return { id, kind: "now", start, end, label, steps: [], status: "active" };
    }
    const label = next?.burst
      ? thoughtBefore(next.burst.steps)
      : next?.spawn
        ? "Planned subtasks"
        : "Reasoning";
    return { id, kind: "think", start, end, label, steps: [], status: "done" };
  };

  let cursor = 0;
  marks.forEach((mark, i) => {
    const next = marks[i + 1];
    const until = next ? Math.max(next.t, cursor) : laneEnd;
    if (mark.t - cursor > SAME) {
      push(between(i === 0 ? "start" : `gap${i}`, cursor, mark.t, mark));
      cursor = mark.t;
    }
    if (mark.burst) {
      const burst = mark.burst;
      const id = burst.steps[0]!.id;
      const start = cursor;
      if (burst.end === Infinity) {
        push({ ...stepsPart(burst, id, Infinity), start });
        cursor = Infinity;
        return;
      }
      const room = roomFor(barOf([stepsPart(burst, id, burst.end)], rootTaskId));
      const stops = Math.max(burst.end, Math.min(start + room, until));
      const quiet = until - burst.end;
      if (!next && live) {
        const now = Math.max(elapsed, burst.end);
        if (now - start >= room) {
          push({ ...stepsPart(burst, id, stops), start });
          push(between("phase", stops, Infinity, undefined));
        } else push({ ...between("phase", start, Infinity, undefined), id, steps: burst.steps });
        cursor = Infinity;
      } else if (!next) {
        const answered =
          runStatus === "done" &&
          !openAt(stops) &&
          quiet >= Math.max(1.5, leastSec) &&
          until - stops >= leastSec;
        push({ ...stepsPart(burst, id, answered ? stops : Math.max(until, start + 0.6)), start });
        if (answered)
          push({
            id: "answer",
            kind: "answer",
            start: stops,
            end: until,
            label: "Answered",
            steps: [],
            status: "done",
          });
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
          id: "answer",
          kind: "answer",
          start: cursor,
          end: Math.max(cursor + 1, until),
          label: "Synthesizing answer",
          steps: [],
          status: "done",
        });
      }
    } else push(between(`spawn${i}`, cursor, until, next));
    cursor = until;
  });
  if (marks.length === 0) {
    if (live) push(between("phase", 0, Infinity, undefined));
    else {
      push({
        id: "answer",
        kind: "answer",
        start: 0,
        end: Math.max(1, finishedSec),
        steps: [],
        label: runStatus === "failed" ? "Failed" : runStatus === "cancelled" ? "Stopped" : "Answered",
        status: runStatus === "done" ? "done" : "error",
      });
    }
  }

  const leadPills = joined(barsOf(parts, rootTaskId));
  const openPill = leadPills.filter((p) => p.end === Infinity).pop();
  if (openPill && (waiting || leadWaits) && openPill.status !== "paused")
    makeWait(openPill, leadAsks ? WAITS_FOR_ANSWER : WAITS);

  const handoffs: SwimlaneHandoff[] = [];
  const lanes = buildLanes({ rootTaskId, runStatus, live, branches, leadPills, handoffs });
  const tasks = [...leadPills, ...branches.flatMap((b) => b.pills)];
  const handoffsMetric: Fraction | undefined =
    branches.length > 0
      ? { completed: branches.filter((b) => b.status === "done").length, total: branches.length }
      : undefined;

  const openSec = isFitted ? Math.max(1, leastSec) : 1;
  const lastEnd = Math.max(1, ...tasks.map((t) => (Number.isFinite(t.end) ? t.end : t.start + openSec)));
  const runtimeSeconds = live ? Math.floor(elapsed) : (wallSec ?? Math.max(finishedSec, lastEnd));
  const totalDuration = Math.max(lastEnd, live ? elapsed + ahead : finishedSec);
  const waitingCount = blocked.length + (leadWaits ? 1 : 0);

  return {
    title: oneLine(input.prompt) || "Agent run",
    subtitle:
      !live || waiting
        ? undefined
        : anyWaits
          ? working.length > 0
            ? `${waitingCount} ${leadAsks ? "waiting" : "waiting for approval"} · ${working.length} active`
            : blocked.length > 0
              ? `${blocked.length} ${blocked.length === 1 ? "subtask" : "subtasks"} waiting for approval`
              : leadAsks
                ? WAITS_FOR_ANSWER
                : WAITS
          : branches.length > 1 && working.length > 0
            ? `${working.length} of ${branches.length} subtasks active`
            : undefined,
    status: live ? (waiting ? "paused" : "running") : runStatus === "done" ? "done" : "error",
    asks: leadAsks,
    statusLabel: live
      ? waiting
        ? "waiting"
        : "running"
      : runStatus === "done"
        ? "done"
        : runStatus === "failed"
          ? "failed"
          : "stopped",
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
