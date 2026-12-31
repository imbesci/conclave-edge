import { enc, qs, req } from "@/lib/http/request";
import type { CitationEvidence } from "../types/messages";
import type { ThinkingLevel } from "../types/models";
import type { LineageGraph, RunState, TaskDetails, TaskSteer } from "../types/runs";
import type { SpaceTaskSummary } from "../types/spaces";

export const runsCalls = {
  resetPythonSession: (spaceId: string, threadRootId?: string | null) =>
    req<{ ok: boolean }>("POST", `/api/spaces/${enc(spaceId)}/python-session/reset`, {
      thread_root_id: threadRootId ?? null,
    }),
  startRun: (
    id: string,
    prompt: string,
    thread_root_id?: string,
    artifact_ids?: string[],
    role?: string,
    opts?: { model_id?: string | null; thinking_level?: ThinkingLevel | null; check_answer?: boolean },
  ) =>
    req<{ task_id: string }>("POST", `/api/spaces/${id}/runs`, {
      prompt,
      can_ask: true,
      ...(role ? { role } : {}),
      ...(thread_root_id ? { thread_root_id } : {}),
      ...(artifact_ids?.length ? { artifact_ids } : {}),
      ...(opts?.model_id ? { model_id: opts.model_id } : {}),
      ...(opts?.thinking_level ? { thinking_level: opts.thinking_level } : {}),
      ...(opts?.check_answer ? { check_answer: true } : {}),
    }),
  spaceTasks: (spaceId: string) => req<SpaceTaskSummary[]>("GET", `/api/spaces/${enc(spaceId)}/tasks`),
  run: (taskId: string) => req<RunState>("GET", `/api/runs/${taskId}`),
  taskDetails: (taskId: string) => req<TaskDetails>("GET", `/api/runs/${taskId}/details`),
  steerRun: (taskId: string, text: string, mode?: "steer" | "follow_up") =>
    req<{ steered: boolean; steer: TaskSteer }>(
      "POST",
      `/api/runs/${taskId}/steer`,
      mode ? { text, mode } : { text },
    ),
  cancelRun: (taskId: string) => req<unknown>("POST", `/api/runs/${taskId}/cancel`),
  lineage: (params: { message_id?: string; artifact_id?: string; task_id?: string; approval_id?: string }) =>
    req<LineageGraph>("GET", `/api/lineage${qs(params)}`),
  citation: (params: { server: string; object_ref: string; message_id?: string; task_id?: string }) =>
    req<CitationEvidence>("GET", `/api/citations${qs(params)}`),
};
