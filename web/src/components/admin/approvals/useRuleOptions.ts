import type { CatalogServer } from "@/lib/agents/tool-choice";
import { type ApprovalRole, api } from "@/lib/api";
import { useState, useEffect } from "react";
import type { GroupOption } from "../pickers/AdmissionPicker";
import type { PolicyFormState } from "./approvals-types";

export function useRuleOptions(
  isPlatform: boolean,
  isCompliance: boolean,
  servers: CatalogServer[],
): {
  exampleOf: (pattern: string) => string;
  groupOptions: (chosen: string[]) => { id: string; label: string }[];
  defaultTier: PolicyFormState["owner_tier"];
  roles: ApprovalRole[] | null;
  nameOfRole: (id?: string) => string | undefined;
} {
  const exampleOf = (pattern: string) =>
    pattern.endsWith(".*")
      ? (servers.find((s) => pattern === `${s.server_id}.*`)?.tools[0]?.name ?? "actions.email_send")
      : pattern;
  const [groups, setGroups] = useState<GroupOption[]>([]);
  useEffect(() => {
    api
      .groupNames()
      .then(setGroups)
      .catch(() => undefined);
  }, []);
  const groupOptions = (chosen: string[]) => [
    ...groups.map((g) => ({ id: g.group_id, label: g.display_name })),
    ...chosen
      .filter((id) => !groups.some((g) => g.group_id === id))
      .map((id) => ({ id, label: id, about: "Not in the directory" })),
  ];
  const defaultTier: PolicyFormState["owner_tier"] = isPlatform
    ? "platform"
    : isCompliance
      ? "compliance"
      : "division";
  const [roles, setRoles] = useState<ApprovalRole[] | null>(null);
  const nameOfRole = (id?: string) => roles?.find((r) => r.role_id === id)?.name ?? id;
  useEffect(() => {
    api
      .approvalRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, []);
  return { exampleOf, groupOptions, defaultTier, roles, nameOfRole };
}
