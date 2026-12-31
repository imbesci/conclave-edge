import { cn } from "@/lib/utils";
import type { InboxFiltersProps } from "./inbox-types";

export function InboxFilters({
  alerts,
  mentions,
  approvalTotal,
  openQuestions,
  totalCount,
  filter,
  setFilter,
}: InboxFiltersProps) {
  return (
    <div className="page-filters">
      <div className="seg" role="group" aria-label="What to show">
        {(
          [
            ["all", "All", totalCount],
            ["approvals", "Approvals", approvalTotal],
            ["questions", "Questions", openQuestions],
            ["alerts", "Alerts", alerts.length],
            ["mentions", "Mentions", mentions.length],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            className={cn(filter === id && "on")}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
            {count > 0 && <span className="seg-count">{count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
