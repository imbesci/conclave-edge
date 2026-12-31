import type { StreamActivity, TaskStep } from "@/lib/api";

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
  taskId?: string;
  parentTaskId?: string;
  childTaskId?: string;
  title?: string;
  queuedAt?: string;
  startedAt?: string;
  endedAt?: string;
};

export const fromActivity = (a: StreamActivity): RunStep => ({
  id: a.step_id,
  tool: a.tool,
  label: a.label,
  role: a.role,
  status: a.status,
  args: a.args_preview,
  detail: a.detail,
  error: a.error,
  taskId: a.agent_task_id,
  parentTaskId: a.parent_task_id ?? undefined,
  childTaskId: a.child_task_id ?? undefined,
  title: a.title,
  queuedAt: a.queued_at,
  startedAt: a.started_at,
  endedAt: a.ended_at,
});

export const fromTaskStep = (s: TaskStep): RunStep => ({
  id: s.stepId,
  tool: s.tool,
  label: s.label,
  role: s.role,
  status: s.status,
  replaySafe: s.replaySafe,
  args: s.argsPreview,
  detail: s.detail,
  error: s.error,
  taskId: s.taskId,
  childTaskId: s.childTaskId,
  title: s.title,
  queuedAt: s.createdAt,
  startedAt: s.startedAt,
  endedAt: s.endedAt,
});
export function isStepRunning(step: RunStep): boolean {
  return step.status === "running" || step.status === "waiting" || step.status === "queued";
}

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
