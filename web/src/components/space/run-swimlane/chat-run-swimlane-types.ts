import type { StreamDraft, Message, SpaceTaskSummary, Approval, Artifact } from "@/lib/api";

export type ChatRun = {
  id: string;
  prompt?: string | null;
  createdAt?: string;
  endedAt?: string | null;
  requestedBy?: string;
  draft?: StreamDraft;
  status?: string;
};
export type ChatRunSwimlaneProps = {
  me: string;
  messages: Message[];
  streams: StreamDraft[];
  tasks?: SpaceTaskSummary[];
  tasksFresh?: boolean;
  taskStatuses?: Record<string, string>;
  approvals?: Approval[];
  files?: Artifact[];
  inThread?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onLineage?: (taskId: string) => void;
};
