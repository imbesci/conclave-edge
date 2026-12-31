import type { ApprovalPolicy } from "@/lib/api";
import { useMemo, useState } from "react";
import type { PolicyFormState } from "../approvals-types";

type UseRuleFiltersOptions = {
  policies: ApprovalPolicy[];
  adminDivisions: string[];
  defaultTier: PolicyFormState["owner_tier"];
  statusFilter: "active" | "paused" | "all";
  tierFilter: "division" | "all" | "compliance" | "platform";
  divFilter: string;
  search: string;
  visibleLimit: number;
};

export function useRuleFilters({
  policies,
  adminDivisions,
  defaultTier,
  statusFilter,
  tierFilter,
  divFilter,
  search,
  visibleLimit,
}: UseRuleFiltersOptions) {
  const counts = useMemo(() => {
    let active = 0,
      paused = 0;
    for (const p of policies) p.enabled ? active++ : paused++;
    return { active, paused, all: policies.length };
  }, [policies]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies.filter((p) => {
      if (statusFilter === "active" && !p.enabled) return false;
      if (statusFilter === "paused" && p.enabled) return false;
      if (tierFilter !== "all" && p.owner_tier !== tierFilter) return false;
      if (
        divFilter !== "all" &&
        (divFilter === "__firmwide__" ? Boolean(p.division_id) : p.division_id !== divFilter)
      )
        return false;
      return (
        !q ||
        [p.name, p.description, p.tool_pattern, p.division_id ?? ""].some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [policies, statusFilter, tierFilter, divFilter, search]);
  const shown = filtered.slice(0, visibleLimit);
  const [form, setForm] = useState<PolicyFormState>({
    name: "",
    description: "",
    owner_tier: defaultTier,
    division_id: adminDivisions[0] ?? "",
    space_kind: "",
    space_id: "",
    tool_pattern: "actions.email_send",
    require_when_untrusted_only: false,
    label_groups: [],
    arg_rules: {},
    ttl_minutes: "",
    stages: [{ role: "requester" }],
    enabled: true,
  });
  const setRule = (key: string, value: unknown) =>
    setForm((f) => {
      const { [key]: _, ...rest } = f.arg_rules;
      return { ...f, arg_rules: value === undefined ? rest : { ...rest, [key]: value } };
    });
  return { counts, filtered, shown, form, setForm, setRule };
}
