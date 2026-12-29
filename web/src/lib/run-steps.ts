import { AGENT_MODES } from "./agent-modes";
import type { StreamActivity, StreamSubagent, TaskStep } from "./api";
import { humanToolName } from "./utils";

/** One tool call, from the live stream or from the saved run. */
export type RunStep = {
  id: string;
  tool: string;
  label: string;
  role?: string;
  status: string;
  replaySafe?: boolean;
  args?: string;
  detail?: string;
  error?: string;
  /** The task of the agent that took it. */
  taskId?: string;
  /** Set on a subagent's step. */
  parentTaskId?: string;
  /** On a step that hands work over: the task of the subagent that does it. */
  childTaskId?: string;
  /** What the lead calls the work of a subagent. On the subagent's own steps too, so it isn't what a step is about. */
  title?: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
};

export const fromActivity = (a: StreamActivity): RunStep => ({
  id: a.step_id, tool: a.tool, label: a.label, role: a.role,
  status: a.status, args: a.args_preview, detail: a.detail, error: a.error,
  taskId: a.agent_task_id, parentTaskId: a.parent_task_id ?? undefined, childTaskId: a.child_task_id ?? undefined,
  title: a.title, queuedAt: a.queued_at, startedAt: a.started_at, endedAt: a.ended_at,
});

export const fromTaskStep = (s: TaskStep): RunStep => ({
  id: s.stepId, tool: s.tool, label: s.label, role: s.role,
  status: s.status, replaySafe: s.replaySafe, args: s.argsPreview, detail: s.detail, error: s.error,
  taskId: s.taskId, childTaskId: s.childTaskId,
  title: s.title, queuedAt: s.createdAt, startedAt: s.startedAt, endedAt: s.endedAt,
});

export type StepGroup = { id: string; title: string; steps: RunStep[]; running: boolean; failed: number };

export type StepKind = "gather" | "make" | "code" | "delegate" | "other";
type Kind = StepKind;

const MAKE = new Set([
  "sandbox.office_create",
  "sandbox.office_mutate",
  "sandbox.render_deliverable",
  "sandbox.export",
  "artifacts.create",
  "artifacts.revise",
]);
const EDITS = new Set(["sandbox.office_mutate", "artifacts.revise"]);

const PLACES: Record<string, string> = {
  store1: "the warehouse",
  crm: "client notes",
  docs: "research",
  room_files: "uploaded files",
  memory: "pinned context",
};

/** What the agent is at between its steps. A long script takes minutes to write, so say what it is and how far it is. */
export function phaseWords(
  d: { phase?: string; writing?: { tool: string; lines: number; chars?: number; preview?: string } | null } | undefined,
  quietSec = 0,
): string {
  if (d?.phase === "writing" && d.writing) {
    const { tool, lines, chars } = d.writing;
    const what =
      tool === "sandbox.python" || tool === "sandbox.exec"
        ? "Writing code"
        : MAKE.has(tool) || tool === "sandbox.write_file"
          ? "Writing the file"
          : tool.startsWith("diagrams.")
            ? "Drawing the diagram"
            : "Preparing the next step";
    const sizeLabel =
      typeof chars === "number" && chars >= 1024
        ? `${(chars / 1024).toFixed(1)} KB`
        : typeof chars === "number" && chars >= 120
          ? `${chars} chars`
          : "";
    if (lines > 1) return sizeLabel ? `${what} · ${lines} lines · ${sizeLabel}` : `${what} · ${lines} lines`;
    if (sizeLabel) return `${what} · ${sizeLabel}`;
    return what;
  }
  if (d?.phase !== "token" && d?.phase !== "thinking") return "Working";
  // Some models send a tool call only once all of it is written.
  if (quietSec >= 5) return "Preparing the next step";
  return d.phase === "token" ? "Writing" : "Reasoning";
}

/** "42s", "3m 05s", "1h 02m" */
export function elapsedWords(sec: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${two(sec % 60)}s`;
  return `${Math.floor(sec / 3600)}h ${two(Math.floor((sec % 3600) / 60))}m`;
}

export function isStepRunning(step: RunStep): boolean {
  return step.status === "running" || step.status === "waiting" || step.status === "queued";
}

/**
 * Saved steps in order, updated by any live ones. A step that finished in either stays finished. Two agents may have a
 * step with the same id; one that doesn't say whose it is belongs to the lead, whose task is `rootTaskId`.
 */
export function mergeSteps(saved: RunStep[], live: RunStep[], rootTaskId?: string): RunStep[] {
  const keyOf = (s: RunStep) => `${s.taskId ?? rootTaskId ?? ""}:${s.id}`;
  const out = new Map(saved.map((s) => [keyOf(s), s]));
  for (const step of live) {
    const key = keyOf(step);
    const known = out.get(key);
    if (!known) out.set(key, step);
    else if (isStepRunning(known)) {
      out.set(key, {
        ...known,
        ...step,
        args: step.args || known.args,
        detail: step.detail || known.detail,
        taskId: step.taskId ?? known.taskId,
        parentTaskId: step.parentTaskId ?? known.parentTaskId,
        childTaskId: step.childTaskId ?? known.childTaskId,
        title: known.title || step.title,
        queuedAt: known.queuedAt ?? step.queuedAt,
        startedAt: known.startedAt ?? step.startedAt,
      });
    }
  }
  return [...out.values()];
}

/** What sort of work a tool does: steps of the same sort that follow each other are told as one. */
export function kindOf(tool: string): Kind {
  if (MAKE.has(tool)) return "make";
  if (tool.startsWith("sandbox.")) return "code";
  if (tool.startsWith("delegate.")) return "delegate";
  if (tool === "artifacts.read" || tool.split(".")[0]! in PLACES) return "gather";
  return "other";
}

function list(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** One of the arguments a step was called with, as its short description lists them. */
export function argOf(step: RunStep, key: string): string | undefined {
  return new RegExp(`(?:^| · )${key}=(.+?)(?= · |$)`).exec(step.args ?? "")?.[1];
}

function titleOf(kind: Kind, steps: RunStep[], running: boolean): string {
  const say = (now: string, done: string) => (running ? now : done);
  const first = steps[0]!;
  if (kind === "gather") {
    const isRead = (s: RunStep) => /\.(read|get)$/.test(s.tool);
    const searched = [...new Set(steps.filter((s) => !isRead(s)).map((s) => PLACES[s.tool.split(".")[0]!]!))];
    const opened = new Set(steps.filter(isRead).map((s) => s.args || s.id)).size;
    const parts: string[] = [];
    if (searched.length) parts.push(`${say("searching", "searched")} ${list(searched)}`);
    if (opened) parts.push(`${say("reading", "read")} ${opened} source${opened === 1 ? "" : "s"}`);
    const text = parts.join(", ");
    return text[0]!.toUpperCase() + text.slice(1);
  }
  if (kind === "make") {
    const path = argOf(first, "path") ?? argOf(first, "output_path") ?? argOf(first, "title");
    const name = path?.split("/").pop() ?? "a file";
    return EDITS.has(first.tool) ? `${say("Editing", "Edited")} ${name}` : `${say("Creating", "Created")} ${name}`;
  }
  if (kind === "delegate") {
    if (first.title) return first.title;
    const who = first.tool.slice("delegate.".length);
    if (who === "researcher") return say("Researching further", "Researched further");
    if (who === "reviewer") return say("Double-checking the work", "Double-checked the work");
    return say("Handing off a part", "Handed off a part");
  }
  if (kind === "code") {
    if (steps.some((s) => s.tool === "sandbox.python" || s.tool === "sandbox.exec")) {
      return steps.some((s) => s.tool === "sandbox.office_inspect")
        ? say("Checking the file", "Checked the file")
        : say("Running Python", "Ran Python");
    }
    if (steps.every((s) => s.tool === "sandbox.office_inspect")) return say("Checking the file", "Checked the file");
    if (steps.every((s) => s.tool === "sandbox.office_preview_slides")) return say("Previewing the slides", "Previewed the slides");
    if (steps.every((s) => s.tool === "sandbox.acquire")) return say("Starting a sandbox", "Started a sandbox");
    if (steps.every((s) => s.tool === "sandbox.load_data")) return say("Loading data", "Loaded data");
    if (steps.length === 1) return humanToolName(first.tool);
    return say("Working in the sandbox", "Worked in the sandbox");
  }
  return steps.length === 1 ? first.label || humanToolName(first.tool) : `${humanToolName(first.tool)} and more`;
}

/** Runs of similar steps by the same agent become one line, so fifty calls read as a short story. */
export function groupSteps(steps: RunStep[]): StepGroup[] {
  const groups: { kind: Kind; role: string; steps: RunStep[] }[] = [];
  for (const step of steps) {
    const kind = kindOf(step.tool);
    const role = step.role ?? "";
    const last = groups[groups.length - 1];
    const joins = kind === "gather" || kind === "code" || kind === "other";
    if (last && joins && last.kind === kind && last.role === role) last.steps.push(step);
    else groups.push({ kind, role, steps: [step] });
  }
  return groups.map((g) => {
    const running = g.steps.some(isStepRunning);
    return {
      id: g.steps[0]!.id,
      title: titleOf(g.kind, g.steps, running),
      steps: g.steps,
      running,
      failed: g.steps.filter((s) => !isStepRunning(s) && (s.status === "failed" || Boolean(s.error))).length,
    };
  });
}

export type SubagentStatus = "running" | "waiting" | "queued" | "done" | "failed";

export type SubagentRun = {
  id: string;
  /** Missing while it waits for its turn to start. */
  taskId?: string;
  title: string;
  brief?: string;
  status: SubagentStatus;
  error?: string;
  stepCount: number;
  steps: RunStep[];
  /** The lead's step that handed it the work, unless that isn't known yet. */
  delegate?: RunStep;
  /** Where it belongs on a time line: that step, its times, and its own first and latest step. */
  spawnedFromStepId?: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
  firstStepId?: string;
  lastStepId?: string;
};

export type TraceItem = { kind: "group"; id: string; group: StepGroup } | { kind: "subagent"; id: string; run: SubagentRun };

/** What is known about a subagent besides its steps. */
export type SubagentInfo = Pick<StreamSubagent, "task_id" | "status"> & Partial<StreamSubagent>;

/** The same words as for the agent's modes: people never see the names of roles. */
export function subagentTitle(role?: string): string {
  if (!role || role === "lead" || role === "subagent") return "Subtask";
  return AGENT_MODES.find((m) => m.id === role)?.label ?? humanToolName(role);
}

function subagentStatus(delegate: RunStep | undefined, info: SubagentInfo | undefined, steps: RunStep[]): SubagentStatus {
  if (delegate && !isStepRunning(delegate)) return delegate.status === "failed" || delegate.error ? "failed" : "done";
  if (info?.status === "done") return "done";
  if (info?.status === "failed" || info?.status === "cancelled") return "failed";
  const stands = (delegate ?? info)?.status;
  if (stands === "queued" || stands === "waiting") return stands;
  if (steps.some((s) => s.status === "running")) return "running";
  if (steps.some((s) => s.status === "waiting")) return "waiting";
  return delegate || info ? "running" : "done";
}

/** What the lead called the work. Runs from before it had to only have "Delegate to <role>" on the step. */
function givenTitle(delegate: RunStep | undefined, info: SubagentInfo | undefined): string | undefined {
  const label = delegate?.label.startsWith("Delegate to ") ? undefined : delegate?.label;
  return delegate?.title || info?.title || label || undefined;
}

/** A step whose end we never heard of isn't still going once its subagent is over. */
function settle(step: RunStep, status: SubagentStatus): RunStep {
  if (!isStepRunning(step) || (status !== "done" && status !== "failed")) return step;
  return status === "done" ? { ...step, status: "done" } : { ...step, status: "failed", error: step.error || "Stopped before it finished." };
}

/**
 * The run as people read it: the lead's own steps in groups, and each subagent as one item that holds its steps, where
 * it was started. Steps of subagents that work at the same time arrive mixed, and may arrive before the lead's step.
 */
export function nestSteps(steps: RunStep[], rootTaskId?: string, subagents: SubagentInfo[] = []): TraceItem[] {
  const delegates = new Map<string, RunStep>();
  for (const s of steps) if (s.childTaskId && s.tool.startsWith("delegate.")) delegates.set(s.childTaskId, s);

  /** Whose step it is; undefined for the lead's own. */
  const ownerOf = (s: RunStep): string | undefined => {
    if (s.taskId && s.taskId === rootTaskId) return undefined;
    if (s.taskId && (s.parentTaskId || rootTaskId || delegates.has(s.taskId))) return s.taskId;
    return s.parentTaskId ? `${s.parentTaskId}:${s.role ?? ""}` : undefined;
  };
  const owned = new Map<string, RunStep[]>();
  for (const s of steps) {
    const owner = ownerOf(s);
    if (owner) owned.set(owner, [...(owned.get(owner) ?? []), s]);
  }

  const items: TraceItem[] = [];
  let own: RunStep[] = [];
  const flush = () => {
    for (const group of groupSteps(own)) items.push({ kind: "group", id: group.id, group });
    own = [];
  };
  const shown = new Set<string>();
  const addSubagent = (taskId: string | undefined, delegate: RunStep | undefined) => {
    if (taskId) {
      if (shown.has(taskId)) return;
      shown.add(taskId);
    }
    flush();
    const theirs = (taskId && owned.get(taskId)) || [];
    const info = subagents.find((s) => s.task_id === taskId);
    const status = subagentStatus(delegate, info, theirs);
    const id = delegate?.id ?? taskId!;
    const over = status === "done" || status === "failed";
    items.push({
      kind: "subagent",
      id,
      run: {
        id,
        taskId,
        title: givenTitle(delegate, info) ?? subagentTitle(delegate?.tool.slice("delegate.".length) || info?.role || theirs[0]?.role),
        brief: delegate?.args || info?.brief,
        status,
        error: status === "failed" ? delegate?.error || info?.error : undefined,
        stepCount: Math.max(theirs.length, info?.step_count ?? 0),
        steps: theirs.map((s) => settle(s, status)),
        delegate,
        spawnedFromStepId: delegate?.id ?? info?.spawned_from_step_id,
        queuedAt: info?.queued_at ?? delegate?.queuedAt,
        startedAt: delegate?.startedAt ?? info?.started_at ?? theirs[0]?.startedAt,
        endedAt: over ? (delegate?.endedAt ?? info?.ended_at) : undefined,
        // The steps themselves go first: the live run starts counting anew after a wait for an approval.
        firstStepId: theirs[0]?.id ?? info?.first_step_id,
        lastStepId: theirs[theirs.length - 1]?.id ?? info?.last_step_id,
      },
    });
  };
  for (const s of steps) {
    const owner = ownerOf(s);
    if (owner) addSubagent(owner, delegates.get(owner));
    // One that got no further than the line, or not even there, has no task. It has a title, which older runs don't.
    else if (s.tool.startsWith("delegate.") && (s.childTaskId || s.status === "queued" || Boolean(s.title))) addSubagent(s.childTaskId, s);
    else own.push(s);
  }
  flush();
  return items;
}
