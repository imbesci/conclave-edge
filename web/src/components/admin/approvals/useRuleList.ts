import { useState, useEffect } from "react";
import { PAGE_SIZE } from "./approvals-types";
import type { AdminApprovalsTabProps } from "./AdminApprovalsTab";
import { useToolApprovalRules } from "./useToolApprovalRules";
import { useRuleActions } from "./hooks/useRuleActions";
import { useRuleEditor } from "./hooks/useRuleEditor";
import { useRuleFilters } from "./hooks/useRuleFilters";

export function useRuleList(
  props: AdminApprovalsTabProps,
  toolApprovalRules: ReturnType<typeof useToolApprovalRules>,
) {
  const { setNotice, servers, nameOfTool, ruleOptions } = toolApprovalRules;
  const { policies, divisions, spaces, platform, isPlatform, adminDivisions, onChanged } = props;
  const { exampleOf, defaultTier, roles, nameOfRole } = ruleOptions;
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [tierFilter, setTierFilter] = useState<"all" | "platform" | "compliance" | "division">("all");
  const [divFilter, setDivFilter] = useState("all");
  const [search, setSearch] = useState("");
  useEffect(() => setVisibleLimit(PAGE_SIZE), [statusFilter, tierFilter, divFilter, search]);
  const ruleFilters = useRuleFilters({
    policies,
    adminDivisions,
    defaultTier,
    statusFilter,
    tierFilter,
    divFilter,
    search,
    visibleLimit,
  });
  const { form, setForm } = ruleFilters;
  const domain = form.arg_rules.external_domain || (form.arg_rules.external_domain === "" ? "" : undefined);
  const [modalOpen, setModalOpen] = useState(false);
  const ruleEditor = useRuleEditor({
    divisions,
    isPlatform,
    adminDivisions,
    exampleOf,
    defaultTier,
    setForm,
    setModalOpen,
  });
  const { sim, setSimResult } = ruleEditor;
  const ruleActions = useRuleActions({
    divisions,
    spaces,
    platform,
    onChanged,
    servers,
    nameOfTool,
    roles,
    nameOfRole,
    form,
    setModalOpen,
    sim,
    setSimResult,
    setNotice,
  });

  const [section, setSection] = useState<"rules" | "tools">("rules");
  return {
    visibleLimit,
    setVisibleLimit,
    statusFilter,
    setStatusFilter,
    tierFilter,
    setTierFilter,
    divFilter,
    setDivFilter,
    search,
    setSearch,
    ruleFilters,
    domain,
    modalOpen,
    setModalOpen,
    ruleEditor,
    ruleActions,
    section,
    setSection,
  };
}
