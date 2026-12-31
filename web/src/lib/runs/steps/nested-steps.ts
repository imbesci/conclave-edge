import { AGENT_MODES } from "@/lib/agents/agent-modes";
import type { StreamSubagent } from "@/lib/api";
import { type RunStep, isStepRunning } from "@/lib/runs/steps/run-step";
import { type StepGroup, groupSteps } from "@/lib/runs/steps/step-groups";
import { humanToolName } from "@/lib/format/tools";

export type SubagentStatus = "running" | "waiting" | "queued" | "done" | "failed";

export type SubagentRun = {
  id: string;
  taskId?: string;
  title: string;
  brief?: string;
  status: SubagentStatus;
  error?: string;
  stepCount: number;
  steps: RunStep[];
  delegate?: RunStep;
  spawnedFromStepId?: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
  firstStepId?: string;
  lastStepId?: string;
};

export type TraceItem =
  { kind: "group"; id: string; group: StepGroup } | { kind: "subagent"; id: string; run: SubagentRun };

export type SubagentInfo = Pick<StreamSubagent, "task_id" | "status"> & Partial<StreamSubagent>;

export function subagentTitle(role?: string): string {
  if (!role || role === "lead" || role === "subagent") return "Subtask";
  return AGENT_MODES.find((m) => m.id === role)?.label ?? humanToolName(role);
}
function subagentStatus(
  delegate: RunStep | undefined,
  info: SubagentInfo | undefined,
  steps: RunStep[],
): SubagentStatus {
  if (delegate && !isStepRunning(delegate))
    return delegate.status === "failed" || delegate.error ? "failed" : "done";
  if (info?.status === "done") return "done";
  if (info?.status === "failed" || info?.status === "cancelled") return "failed";
  const stands = (delegate ?? info)?.status;
  if (stands === "queued" || stands === "waiting") return stands;
  if (steps.some((s) => s.status === "running")) return "running";
  if (steps.some((s) => s.status === "waiting")) return "waiting";
  return delegate || info ? "running" : "done";
}
function givenTitle(delegate: RunStep | undefined, info: SubagentInfo | undefined): string | undefined {
  const label = delegate?.label.startsWith("Delegate to ") ? undefined : delegate?.label;
  return delegate?.title || info?.title || label || undefined;
}
function settle(step: RunStep, status: SubagentStatus): RunStep {
  if (!isStepRunning(step) || (status !== "done" && status !== "failed")) return step;
  return status === "done"
    ? { ...step, status: "done" }
    : { ...step, status: "failed", error: step.error || "Stopped before it finished." };
}

export function nestSteps(
  steps: RunStep[],
  rootTaskId?: string,
  subagents: SubagentInfo[] = [],
): TraceItem[] {
  const delegates = new Map<string, RunStep>();
  for (const s of steps) if (s.childTaskId && s.tool.startsWith("delegate.")) delegates.set(s.childTaskId, s);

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
        title:
          givenTitle(delegate, info) ??
          subagentTitle(delegate?.tool.slice("delegate.".length) || info?.role || theirs[0]?.role),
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
        firstStepId: theirs[0]?.id ?? info?.first_step_id,
        lastStepId: theirs[theirs.length - 1]?.id ?? info?.last_step_id,
      },
    });
  };
  for (const s of steps) {
    const owner = ownerOf(s);
    if (owner) addSubagent(owner, delegates.get(owner));
    else if (s.tool.startsWith("delegate.") && (s.childTaskId || s.status === "queued" || Boolean(s.title)))
      addSubagent(s.childTaskId, s);
    else own.push(s);
  }
  flush();
  return items;
}
