import { getRunSnapshot, isRunOver as isOver } from "@/lib/runs/run-store";
import type { ChatRunSwimlaneProps, ChatRun } from "./chat-run-swimlane-types";

export function runsOf({
  messages,
  streams,
  tasks = [],
  taskStatuses = {},
  inThread,
}: ChatRunSwimlaneProps): ChatRun[] {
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
    add(t.task_id, {
      prompt: t.prompt,
      createdAt: t.created_at,
      endedAt: t.ended_at,
      requestedBy: t.requested_by,
      status: t.status,
    });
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
