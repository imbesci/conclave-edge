import { Button } from "@/components/ui/Button";
import type { Division, ApprovalPolicy } from "@/lib/api";
import { Plus } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminFilterBar } from "../shared/AdminPrimitives";

type RuleFilterBarProps = {
  divisions: Division[];
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  statusFilter: "active" | "paused" | "all";
  setStatusFilter: Dispatch<SetStateAction<"active" | "paused" | "all">>;
  tierFilter: "division" | "all" | "compliance" | "platform";
  setTierFilter: Dispatch<SetStateAction<"division" | "all" | "compliance" | "platform">>;
  divFilter: string;
  setDivFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  counts: { active: number; paused: number; all: number };
  openCreate: () => void;
  openSimulatorFor: (p?: ApprovalPolicy) => void;
};
export function RuleFilterBar({
  divisions,
  isPlatform,
  isCompliance,
  adminDivisions,
  statusFilter,
  setStatusFilter,
  tierFilter,
  setTierFilter,
  divFilter,
  setDivFilter,
  search,
  setSearch,
  counts,
  openCreate,
  openSimulatorFor,
}: RuleFilterBarProps) {
  return (
    <AdminFilterBar
      status={statusFilter}
      onStatusChange={setStatusFilter}
      statusLabel="Filter approval rules by status"
      statusTabs={[
        { id: "active", label: "Active", count: counts.active },
        { id: "paused", label: "Paused", count: counts.paused },
        { id: "all", label: "All", count: counts.all },
      ]}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search rules"
      searchAriaLabel="Search approval policies"
      filters={
        <>
          <select
            className="admin-select-compact"
            aria-label="Filter by policy tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
          >
            <option value="all">All tiers</option>
            <option value="platform">Platform</option>
            <option value="compliance">Compliance</option>
            <option value="division">Division</option>
          </select>
          <select
            className="admin-select-compact"
            aria-label="Filter by division"
            value={divFilter}
            onChange={(e) => setDivFilter(e.target.value)}
          >
            <option value="all">All divisions</option>
            <option value="__firmwide__">Firmwide only</option>
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
          </select>
        </>
      }
      actions={
        <>
          <Button size="sm" variant="outline" onClick={() => openSimulatorFor()}>
            Try the rules
          </Button>
          {(isPlatform || isCompliance || adminDivisions.length > 0) && (
            <Button size="sm" variant="accent" onClick={openCreate}>
              <Plus size={13} /> New approval rule
            </Button>
          )}
        </>
      }
    />
  );
}
