import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { ToolApprovalEntry } from "@/lib/api";
import { ArrowDownCircle, ArrowUpCircle, RotateCcw, Zap } from "lucide-react";
import { AdminCardHeader } from "../shared/AdminCardHeader";
import { AdminCard } from "../shared/AdminCard";

type ToolApprovalGroupsProps = {
  groupedTools: { server_id: string; server_label: string; items: ToolApprovalEntry[] }[];
  busyTool: string | null;
  toggleToolApproval: (row: ToolApprovalEntry) => Promise<void>;
  resetToolApproval: (row: ToolApprovalEntry) => Promise<void>;
};
export function ToolApprovalGroups({
  groupedTools,
  busyTool,
  toggleToolApproval,
  resetToolApproval,
}: ToolApprovalGroupsProps) {
  return (
    <div className="flex flex-col gap-3">
      {groupedTools.map((group) => (
        <AdminCard key={group.server_id}>
          <AdminCardHeader
            title={group.server_label}
            badges={
              <span className="lbl">
                {group.server_id} · {group.items.length} tool{group.items.length === 1 ? "" : "s"}
              </span>
            }
          />
          <div className="divide-y divide-[var(--border)]">
            {group.items.map((row) => {
              const isReq = row.effective_mode === "required";
              const isBusy = busyTool === row.tool;
              return (
                <div
                  key={row.tool}
                  data-testid={`tool-approval-row-${row.tool}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-medium text-[var(--foreground)]">
                        {row.tool}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)]">— {row.label}</span>
                      <Badge variant={isReq ? "default" : "secondary"}>
                        {isReq ? "Approval needed (Temporal)" : "No approval"}
                      </Badge>
                      {row.overridden && (
                        <Badge variant="outline">
                          Overridden (default: {row.default_mode === "required" ? "approval" : "none"})
                        </Badge>
                      )}
                    </div>
                    {row.overridden && row.updated_by && (
                      <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        Set by {row.updated_by}
                        {row.reason ? ` · ${row.reason}` : ""}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {row.can_toggle && row.overridden && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        title="Reset to built-in default"
                        data-testid={`tool-approval-reset-${row.tool}`}
                        onClick={() => void resetToolApproval(row)}
                      >
                        <RotateCcw size={13} /> Reset
                      </Button>
                    )}
                    {row.can_toggle ? (
                      <Button
                        size="sm"
                        variant={isReq ? "outline" : "accent"}
                        disabled={isBusy}
                        data-testid={`tool-approval-toggle-${row.tool}`}
                        onClick={() => void toggleToolApproval(row)}
                      >
                        {isReq ? (
                          <>
                            <ArrowDownCircle size={13} /> Unpromote to auto-run
                          </>
                        ) : (
                          <>
                            <ArrowUpCircle size={13} /> Promote to approval
                          </>
                        )}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)]">
                        <Zap size={12} /> Read-only
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </AdminCard>
      ))}
    </div>
  );
}
