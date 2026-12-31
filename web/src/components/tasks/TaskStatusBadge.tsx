import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import type { TaskStatusBadgeProps } from "./task-detail-types";

export function TaskStatusBadge({ taskId, details, status, isActive }: TaskStatusBadgeProps) {
  return (
    <>
      <span className={cn("state", isActive ? "is-new" : status === "failed" ? "is-bad" : "is-ok")}>
        {isActive
          ? "Running"
          : status === "failed"
            ? "Failed"
            : status === "cancelled"
              ? "Stopped"
              : "Finished"}
      </span>
      <span>Asked by {details.task.requested_by}</span>
      {details.task.created_at && <span>{dateTime(details.task.created_at)}</span>}
      <code title="Run id">{taskId}</code>
    </>
  );
}
