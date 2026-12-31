export type TokenMintRow = {
  jti: string;
  task_id: string;
  root_task_id?: string | null;
  space_id?: string | null;
  epoch?: number | null;
  requested_by?: string | null;
  agent_role?: string | null;
  audience: string;
  tool: string;
  decision: "allowed" | "denied" | string;
  reason?: string | null;
  created_at: string;
};

export type AuditEventRow = {
  seq: number;
  stream: string;
  record_id: string;
  op: string;
  exported: boolean;
  recorded_at: string;
  record: Record<string, any>;
};

export type EntitlementEventRow = {
  event_id: number;
  principal_id: string;
  group_id: string;
  op: "add" | "remove" | string;
  received_at: string;
};

export type BarrierConflict = {
  barrier_a: string;
  barrier_b: string;
  description: string;
  created_by: string;
  created_at: string;
};

export type AuditExport = {
  export_id: string;
  batch_seq: number;
  prev_hash: string;
  bundle_hash: string;
  record_count: number;
  counts: Record<string, number>;
  s3_uri: string;
  to_ts: string;
  created_at: string;
};
