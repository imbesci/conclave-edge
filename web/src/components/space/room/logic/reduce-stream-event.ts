import type { StreamEvent, StreamDraft } from "@/lib/api";
import { observeServerTime, getServerClockOffsetMs } from "@/lib/http/server-clock";
import { SUBAGENT_ENDED } from "../room-constants";
import { withSubagent } from "../room-helpers";
import { applyRunEvent } from "./apply-run-event";

function clockOffsetAfter(ev: StreamEvent, known: number | undefined): number | undefined {
  const receivedAt = Date.now();
  if (ev.server_time) return observeServerTime(ev.server_time, receivedAt) ?? known;
  if ((ev.kind !== "activity" && ev.kind !== "subagent") || getServerClockOffsetMs() !== undefined)
    return known;
  const ahead = Date.parse(ev.ended_at ?? ev.started_at ?? ev.queued_at ?? "") - receivedAt;
  if (!(Math.abs(ahead) > 5000)) return known;
  return Math.max(ahead, known ?? -Infinity);
}

export function reduceStreamEvent(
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
  if (ev.kind === "subagent") {
    const draft = prev[id];
    const all = draft?.subagents ?? [];
    const known = all.find((s) => s.task_id === ev.child_task_id);
    if (!draft || (known ? SUBAGENT_ENDED.includes(known.status) : !ev.subagent)) return prev;
    const said = ev.subagent ?? {
      ...known!,
      status: ev.status ?? "done",
      detail: undefined,
      ended_at: ev.ended_at ?? known!.ended_at,
    };
    const next = {
      ...draft,
      started_at: draft.started_at ?? ev.run_started_at,
      serverClockOffsetMs: clockOffsetAfter(ev, draft.serverClockOffsetMs),
      subagents: withSubagent(all, said),
      updatedAt: Date.now(),
    };
    return { ...prev, [id]: next };
  }
  const fromSubagent = Boolean(ev.parent_task_id) || (Boolean(ev.agent_task_id) && ev.agent_task_id !== id);
  const draft: StreamDraft = prev[id] ?? {
    task_id: id,
    role: fromSubagent ? "lead" : ev.role || "lead",
    thread_root_id: ev.thread_root_id ?? null,
    text: "",
    thinking: "",
    activities: [],
    steers: [],
    seq: 0,
    updatedAt: Date.now(),
  };
  const cur: StreamDraft = {
    ...draft,
    started_at: draft.started_at ?? ev.run_started_at,
    serverClockOffsetMs: clockOffsetAfter(ev, draft.serverClockOffsetMs),
  };
  const decided = applyRunEvent({ prev, ev, id, fromSubagent, cur });
  if (decided !== undefined) return decided;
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
      idx >= 0 ? cur.steers.map((s, i) => (i === idx ? { ...s, ...item } : s)) : [...cur.steers, item];
    return {
      ...prev,
      [id]: { ...cur, steers: nextSteers, updatedAt: Date.now() },
    };
  }
  return prev;
}
