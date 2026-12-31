import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";

type ApprovalsViewTabsProps = {
  toolCounts: { all: number; required: number; none: number; overridden: number };
  counts: { active: number; paused: number; all: number };
  section: "rules" | "tools";
  setSection: Dispatch<SetStateAction<"rules" | "tools">>;
};
export function ApprovalsViewTabs({ toolCounts, counts, section, setSection }: ApprovalsViewTabsProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
      <div
        className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
        role="tablist"
        aria-label="Approval configuration view"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === "rules"}
          onClick={() => setSection("rules")}
          className={cn(
            "rounded px-3 py-1 text-xs font-medium transition-colors",
            section === "rules"
              ? "bg-[var(--surface-1)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          Conditional rules ({counts.active})
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-tool-approval-modes"
          aria-selected={section === "tools"}
          onClick={() => setSection("tools")}
          className={cn(
            "rounded px-3 py-1 text-xs font-medium transition-colors",
            section === "tools"
              ? "bg-[var(--surface-1)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
          )}
        >
          Tool approval modes ({toolCounts.required} gated · {toolCounts.overridden} overridden)
        </button>
      </div>
      {section === "tools" && (
        <span className="text-xs text-[var(--muted-foreground)]">
          Promote any tool to pause for Temporal confirmation, or unpromote to auto-run (explicit Compliance
          rules always stay enforced).
        </span>
      )}
    </div>
  );
}
