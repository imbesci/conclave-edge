import { stateLabel, formatChecksEstimate } from "@/lib/monitors/monitor-words";
import { cn } from "@/lib/utils";
import type { MonitorStateBadgeProps } from "./monitors-types";

export function MonitorStateBadge({ navigate, detail }: MonitorStateBadgeProps) {
  return (
    <>
      <span
        className={cn(
          "state",
          detail.breaches > 0
            ? "is-bad"
            : detail.state === "attention"
              ? "is-warn"
              : detail.state === "watching" && "is-ok",
        )}
      >
        {detail.checking
          ? "Checking now"
          : detail.breaches > 0
            ? `${detail.breaches} ${detail.breaches === 1 ? "breach" : "breaches"}`
            : stateLabel(detail.state)}
      </span>
      <button
        type="button"
        className="page-meta-link truncate"
        onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
      >
        {detail.space_name}
      </button>
      <span>{formatChecksEstimate(detail.checks_per_month, detail.on_changes)}</span>
    </>
  );
}
