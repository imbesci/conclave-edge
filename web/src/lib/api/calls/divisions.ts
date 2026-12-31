import { enc, req } from "@/lib/http/request";
import type { Division, DivisionChoices } from "../types/people";
import type { Space } from "../types/spaces";

export const divisionsCalls = {
  divisions: () => req<Division[]>("GET", "/api/divisions"),
  groupNames: () => req<{ group_id: string; display_name: string }[]>("GET", "/api/group-names"),
  divisionChoices: (id: string) => req<DivisionChoices>("GET", `/api/divisions/${enc(id)}/choices`),
  patchDivision: (id: string, body: Record<string, any>) =>
    req<Division>("PATCH", `/api/divisions/${id}`, body),
  createDivisionSpace: (divisionId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number }>("POST", `/api/divisions/${divisionId}/spaces`, body),
  previewAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{
      current_members: number;
      would_remove_count: number;
      running_tasks_to_cancel: number;
      permitted_labels_before: number;
      permitted_labels_after: number;
    }>("POST", `/api/spaces/${spaceId}/admission/preview`, body),
  updateAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number; removed_count: number }>(
      "PATCH",
      `/api/spaces/${spaceId}/admission`,
      body,
    ),
  adminDivisionSpaces: () => req<Space[]>("GET", "/api/admin/division-spaces"),
};
