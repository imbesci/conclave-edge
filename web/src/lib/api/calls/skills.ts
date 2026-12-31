import { qs, req } from "@/lib/http/request";
import type { ThinkingLevel } from "../types/models";
import type { Skill } from "../types/skills";

export const skillsCalls = {
  skills: (spaceId?: string, includeDisabled = false) =>
    req<Skill[]>(
      "GET",
      `/api/skills${qs({ space_id: spaceId, include_disabled: includeDisabled || undefined })}`,
    ),
  createSkill: (body: Record<string, any>) => req<Skill>("POST", "/api/skills", body),
  patchSkill: (skillId: string, body: Record<string, any>) =>
    req<Skill>("PATCH", `/api/skills/${skillId}`, body),
  deleteSkill: (skillId: string) => req<{ deleted: boolean }>("DELETE", `/api/skills/${skillId}`),
  resolveSkill: (spaceId: string, slug: string) =>
    req<Skill>("POST", `/api/spaces/${spaceId}/skills/resolve`, { slug }),
  runSkill: (
    skillId: string,
    body: {
      space_id: string;
      values?: Record<string, string>;
      extra_note?: string;
      thread_root_id?: string;
      artifact_ids?: string[];
      model_id?: string | null;
      thinking_level?: ThinkingLevel | null;
    },
  ) =>
    req<{ task_id: string; workflow_id: string; epoch: number; skill_slug: string; skill_name: string }>(
      "POST",
      `/api/skills/${skillId}/run`,
      { ...body, can_ask: true },
    ),
};
