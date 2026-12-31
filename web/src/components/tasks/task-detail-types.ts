import type { TaskDetails } from "@/lib/api";

export type TaskStatusBadgeProps = {
  taskId: string;
  details: TaskDetails;
  status: string;
  isActive: boolean;
};
