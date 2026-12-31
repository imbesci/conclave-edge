import type { InboxFiltersProps } from "./inbox-types";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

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
      <SegmentedControl
        label="What to show"
        value={filter}
        onChange={setFilter}
        items={[
          { id: "all", label: "All", count: totalCount },
          { id: "approvals", label: "Approvals", count: approvalTotal },
          { id: "questions", label: "Questions", count: openQuestions },
          { id: "alerts", label: "Alerts", count: alerts.length },
          { id: "mentions", label: "Mentions", count: mentions.length },
        ]}
      />
    </div>
  );
}
