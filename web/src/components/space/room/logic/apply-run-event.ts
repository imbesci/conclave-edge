import type { StreamActivity, StreamDraft, StreamEvent, StreamSubagent } from "@/lib/api";
import { withKnown, withSubagent } from "../room-helpers";
import { SUBAGENT_ENDED } from "../room-constants";

export const MAX_ACTIVITIES_PER_AGENT = 40;
export const MAX_TOTAL_ACTIVITIES = 200;
export function withStepId(ids: Record<string, string[]>, step: StreamActivity): Record<string, string[]> {
  const agent = step.agent_task_id;
  if (!agent || ids[agent]?.includes(step.step_id)) return ids;
  return { ...ids, [agent]: [...(ids[agent] ?? []), step.step_id] };
}
export function withSubagentStep(
  subagents: StreamSubagent[],
  rootId: string,
  step: StreamActivity,
  fromSubagent: boolean,
  stepCount: number,
): StreamSubagent[] {
  const id = fromSubagent ? step.agent_task_id : step.child_task_id;
  if (!id) return subagents;
  const known = subagents.find((s) => s.task_id === id);
  const old = known ?? { task_id: id, parent_task_id: rootId, role: "", status: "running", step_count: 0 };
  const ended = SUBAGENT_ENDED.includes(old.status);
  const next: StreamSubagent = fromSubagent
    ? {
        ...old,
        role: step.role || old.role,
        step_count: Math.max(old.step_count, stepCount),
        last_step_label: step.label,
        title: old.title || step.title,
        started_at: old.started_at ?? step.started_at,
        first_step_id: old.first_step_id ?? step.step_id,
        last_step_id: step.step_id,
      }
    : {
        ...old,
        title: old.title || step.title,
        spawned_from_step_id: step.step_id,
        queued_at: old.queued_at ?? step.queued_at,
        started_at: step.started_at ?? old.started_at,
        ended_at: (ended ? old.ended_at : undefined) ?? step.ended_at,
        role: step.tool.split(".")[1] || old.role,
        brief: step.args_preview || old.brief,
        detail: step.detail,
        error: step.error,
        status: ended ? old.status : step.status,
      };
  return known ? subagents.map((s) => (s === known ? next : s)) : [...subagents, next];
}
type ApplyRunEventOptions = {
  prev: Record<string, StreamDraft>;
  ev: StreamEvent;
  id: string;
  fromSubagent: boolean;
  cur: StreamDraft;
};
type ApplyWritingEventOptions = {
  prev: Record<string, StreamDraft>;
  ev: StreamEvent;
  id: string;
  fromSubagent: boolean;
  cur: StreamDraft;
  threadRootId: string | null;
};

function applyWritingEvent({
  prev,
  ev,
  id,
  fromSubagent,
  cur,
  threadRootId,
}: ApplyWritingEventOptions): Record<string, StreamDraft> | undefined {
  if (ev.kind === "writing") {
    return {
      ...prev,
      [id]: {
        ...cur,
        thread_root_id: threadRootId,
        phase: ev.kind,
        writing: {
          tool: ev.tool ?? "",
          lines: ev.lines ?? 0,
          ...(ev.chars !== undefined ? { chars: ev.chars } : {}),
          ...(ev.preview ? { preview: ev.preview } : {}),
        },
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
        thinking:
          ev.reset && cur.thinking
            ? `${cur.thinking.trimEnd()}\n\n${ev.delta ?? ""}`
            : cur.thinking + (ev.delta ?? ""),
        phase: ev.kind,
        writing: null,
        updatedAt: Date.now(),
      },
    };
  }
  if (ev.kind === "activity" && ev.step_id) {
    const agent = ev.agent_task_id ?? id;
    const isAgents = (a: StreamActivity) => (a.agent_task_id ?? id) === agent;
    const idx = cur.activities.findIndex((a) => a.step_id === ev.step_id && isAgents(a));
    const old = cur.activities[idx];
    const item: StreamActivity = {
      ...old,
      step_id: ev.step_id,
      tool: ev.tool ?? "",
      label: ev.label ?? "",
      role: ev.role ?? cur.role,
      status: ev.status ?? "running",
      args_preview: ev.args_preview || old?.args_preview,
      detail: ev.detail,
      error: ev.error,
      ...(ev.agent_task_id ? { agent_task_id: ev.agent_task_id } : {}),
      ...(ev.parent_task_id ? { parent_task_id: ev.parent_task_id } : {}),
      ...(ev.child_task_id ? { child_task_id: ev.child_task_id } : {}),
      ...(old?.title || ev.title ? { title: old?.title || ev.title } : {}),
      ...(ev.queued_at ? { queued_at: ev.queued_at } : {}),
      ...(ev.started_at ? { started_at: ev.started_at } : {}),
      ended_at: ev.ended_at ?? (SUBAGENT_ENDED.includes(ev.status ?? "") ? old?.ended_at : undefined),
    };
    let nextActs =
      idx >= 0 ? cur.activities.map((a, i) => (i === idx ? item : a)) : [...cur.activities, item];
    if (idx < 0) {
      const counts = new Map<string, number>();
      for (const a of nextActs)
        counts.set(a.agent_task_id ?? id, (counts.get(a.agent_task_id ?? id) ?? 0) + 1);
      const busiest = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      const crowded =
        counts.get(agent)! > MAX_ACTIVITIES_PER_AGENT
          ? agent
          : nextActs.length > MAX_TOTAL_ACTIVITIES
            ? busiest
            : null;
      if (crowded !== null) {
        const oldest = nextActs.findIndex((a) => (a.agent_task_id ?? id) === crowded);
        nextActs = nextActs.filter((_, i) => i !== oldest);
      }
    }
    const counted = cur.subagentStepIds ?? {};
    const subagentStepIds = fromSubagent ? withStepId(counted, item) : counted;
    const before = cur.subagents?.find((s) => s.task_id === agent)?.step_count ?? 0;
    const stepCount = ev.step_count ?? before + (subagentStepIds === counted ? 0 : 1);
    const all = cur.subagents ?? [];
    const subagents = ev.subagent
      ? withSubagent(all, ev.subagent)
      : (ev.subagents ?? withSubagentStep(all, id, item, fromSubagent, stepCount));
    const next = { ...cur, activities: nextActs, subagents, subagentStepIds, updatedAt: Date.now() };
    return { ...prev, [id]: fromSubagent ? next : { ...next, phase: ev.kind, writing: null } };
  }
  return undefined;
}

export function applyRunEvent({
  prev,
  ev,
  id,
  fromSubagent,
  cur,
}: ApplyRunEventOptions): Record<string, StreamDraft> | undefined {
  const threadRootId = ev.thread_root_id ?? cur.thread_root_id ?? null;
  if (ev.kind === "snapshot") {
    const isSameStep = (a: StreamActivity, b: StreamActivity) =>
      a.step_id === b.step_id && (a.agent_task_id ?? id) === (b.agent_task_id ?? id);
    return {
      ...prev,
      [id]: {
        task_id: id,
        role: ev.role || cur.role,
        thread_root_id: threadRootId,
        text: ev.text ?? cur.text,
        thinking: !ev.thinking || cur.thinking.endsWith(ev.thinking) ? cur.thinking : ev.thinking,
        activities:
          ev.activities?.map((a) =>
            withKnown(
              a,
              cur.activities.find((k) => isSameStep(k, a)),
            ),
          ) ?? cur.activities,
        steers: ev.steers ?? cur.steers,
        subagents:
          ev.subagents?.map((s) =>
            withKnown(
              s,
              cur.subagents?.find((k) => k.task_id === s.task_id),
            ),
          ) ?? cur.subagents,
        subagentStepIds: (ev.activities ?? []).reduce(withStepId, cur.subagentStepIds ?? {}),
        phase: ev.phase,
        writing: ev.writing,
        seq: ev.seq ?? cur.seq,
        started_at: ev.started_at ?? cur.started_at,
        serverClockOffsetMs: cur.serverClockOffsetMs,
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
        phase: ev.kind,
        writing: null,
        seq: ev.seq ?? cur.seq,
        updatedAt: Date.now(),
      },
    };
  }
  return applyWritingEvent({ prev, ev, id, fromSubagent, cur, threadRootId });
}
