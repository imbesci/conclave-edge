import type { Division, ApprovalPolicy } from "@/lib/api";
import { ShieldCheck } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { ApprovalRuleList } from "./ApprovalRuleList";
import { useRuleActions } from "./hooks/useRuleActions";
import { useRuleFilters } from "./hooks/useRuleFilters";
import { RuleFilterBar } from "./RuleFilterBar";

type ApprovalRulesPanelProps = {
  divisions: Division[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  nameOfTool: (pattern: string) => string;
  nameOfRole: (id?: string) => string | undefined;
  visibleLimit: number;
  setVisibleLimit: Dispatch<SetStateAction<number>>;
  statusFilter: "active" | "paused" | "all";
  setStatusFilter: Dispatch<SetStateAction<"active" | "paused" | "all">>;
  tierFilter: "compliance" | "platform" | "division" | "all";
  setTierFilter: Dispatch<SetStateAction<"compliance" | "platform" | "division" | "all">>;
  divFilter: string;
  setDivFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  ruleFilters: ReturnType<typeof useRuleFilters>;
  openCreate: () => void;
  openEdit: (p: ApprovalPolicy, duplicate?: boolean) => void;
  openSimulatorFor: (p?: ApprovalPolicy) => void;
  ruleActions: ReturnType<typeof useRuleActions>;
};
export function ApprovalRulesPanel({
  divisions,
  isPlatform,
  isCompliance,
  adminDivisions,
  nameOfTool,
  nameOfRole,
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
  openCreate,
  openEdit,
  openSimulatorFor,
  ruleActions,
}: ApprovalRulesPanelProps) {
  const { counts, filtered, shown } = ruleFilters;

  return (
    <>
      <RuleFilterBar
        divisions={divisions}
        isPlatform={isPlatform}
        isCompliance={isCompliance}
        adminDivisions={adminDivisions}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        tierFilter={tierFilter}
        setTierFilter={setTierFilter}
        divFilter={divFilter}
        setDivFilter={setDivFilter}
        search={search}
        setSearch={setSearch}
        counts={counts}
        openCreate={openCreate}
        openSimulatorFor={openSimulatorFor}
      />

      {shown.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldCheck size={22} />}
          title={
            statusFilter === "active" && counts.active === 0
              ? "No active approval rules"
              : "No rules match these filters"
          }
          description={
            statusFilter === "active" && counts.paused > 0
              ? `${counts.paused} paused rule(s) are hidden. Switch to Paused or All to inspect them.`
              : "Adjust your search/tier filters or create a new approval rule."
          }
        />
      ) : (
        <ApprovalRuleList
          isPlatform={isPlatform}
          isCompliance={isCompliance}
          adminDivisions={adminDivisions}
          nameOfTool={nameOfTool}
          nameOfRole={nameOfRole}
          visibleLimit={visibleLimit}
          setVisibleLimit={setVisibleLimit}
          filtered={filtered}
          shown={shown}
          openEdit={openEdit}
          openSimulatorFor={openSimulatorFor}
          ruleActions={ruleActions}
        />
      )}

      <details className="page-more">
        <summary>How rules are applied</summary>
        <ol>
          <li>Anything the platform team froze or blocked is refused straight away.</li>
          <li>The division and the people in the space limit what an agent can see and use.</li>
          <li>Every active rule that matches adds its approvals, in order. Paused rules are skipped.</li>
          <li>Files leaving Conclave are checked for blocked content and written to the audit log.</li>
        </ol>
      </details>
    </>
  );
}
