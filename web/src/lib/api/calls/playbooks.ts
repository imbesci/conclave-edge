import { enc, qs, req } from "@/lib/http/request";
import type { DiffResult } from "../types/artifacts";
import type { Playbook, PlaybookRun, ScheduleStatus } from "../types/playbooks";

export const playbooksCalls = {
  playbooks: () => req<Playbook[]>("GET", "/api/playbooks"),
  createPlaybook: (body: Record<string, any>) => req<Playbook>("POST", "/api/playbooks", body),
  togglePlaybookSchedule: (id: string, schedule_enabled: boolean) =>
    req<Playbook>("PATCH", `/api/playbooks/${id}/schedule`, { schedule_enabled }),
  runPlaybook: (id: string, space_id?: string, input = "") =>
    req<{ task_id: string; run_id?: string }>("POST", `/api/playbooks/${id}/run`, { space_id, input }),
  schedules: () => req<ScheduleStatus[]>("GET", "/api/schedules"),
  triggerPlaybookSchedule: (id: string) =>
    req<{ triggered: boolean; schedule_id: string }>("POST", `/api/playbooks/${id}/trigger-schedule`),
  playbookRuns: (id: string) => req<PlaybookRun[]>("GET", `/api/playbooks/${id}/runs`),
  diffPlaybookRuns: (playbookId: string, leftRunId: string, rightRunId: string) =>
    req<DiffResult>(
      "GET",
      `/api/playbooks/${enc(playbookId)}/diff${qs({ left_run_id: leftRunId, right_run_id: rightRunId })}`,
    ),
};
