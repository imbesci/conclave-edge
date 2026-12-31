export type SourceCitation = {
  server: string;
  object_ref: string;
  kind?: string;
  title?: string;
  widget?: boolean;
};

export type EvidenceRef = {
  server: string;
  object_ref: string;
  task_id?: string | null;
  artifact_id?: string | null;
  page?: number | null;
  sheet?: string | null;
  cell?: string | null;
  quote?: string;
};

export type CitationEvidence = {
  server: string;
  object_ref: string;
  kind: string;
  title: string;
  verified_live: boolean;
  space_id: string;
  space_name: string;
  epoch: number;
  task_id: string;
  root_task_id: string;
  read_at: string;
  evidence: Record<string, any>;
  related_artifacts: { artifact_id: string; name: string; kind: string; size_bytes?: number }[];
};

export type Message = {
  message_id: string;
  epoch: number;
  author: string;
  kind: "chat" | "agent" | "event" | "task" | "approval" | "question";
  body: Record<string, any>;
  label_ids?: number[];
  task_id: string | null;
  thread_root_id?: string | null;
  reply_count?: number;
  last_reply_at?: string | null;
  last_reply_by?: string | null;
  reply_authors?: string[];
  thread_read_at?: string | null;
  created_at: string;
};
