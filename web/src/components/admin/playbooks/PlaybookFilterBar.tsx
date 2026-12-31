import { Button } from "@/components/ui/Button";
import type { Division } from "@/lib/api";
import { Plus } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { AdminFilterBar } from "../shared/AdminPrimitives";

type PlaybookFilterBarProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  statusFilter: "active" | "paused" | "all";
  setStatusFilter: Dispatch<SetStateAction<"active" | "paused" | "all">>;
  divFilter: string;
  setDivFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  counts: { active: number; paused: number; all: number };
  openCreate: () => void;
};
export function PlaybookFilterBar({
  divisions,
  isPlatform,
  adminDivisions,
  statusFilter,
  setStatusFilter,
  divFilter,
  setDivFilter,
  search,
  setSearch,
  counts,
  openCreate,
}: PlaybookFilterBarProps) {
  return (
    <AdminFilterBar
      status={statusFilter}
      onStatusChange={setStatusFilter}
      statusLabel="Filter playbooks by status"
      statusTabs={[
        { id: "active", label: "Active", count: counts.active },
        { id: "paused", label: "Paused", count: counts.paused },
        { id: "all", label: "All", count: counts.all },
      ]}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search playbooks…"
      searchAriaLabel="Search playbooks"
      filters={
        <select
          className="admin-select-compact"
          aria-label="Filter playbooks by division"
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
      }
      actions={
        (isPlatform || adminDivisions.length > 0) && (
          <Button size="sm" variant="accent" onClick={openCreate}>
            <Plus size={13} /> New playbook
          </Button>
        )
      }
    />
  );
}
