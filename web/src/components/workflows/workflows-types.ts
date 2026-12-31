import type { WorkflowAgent } from "@/lib/api";

export const EMPTY_WORKFLOW = {
  name: "",
  description: "",
  scope: "user" as WorkflowAgent["scope"],
  space_id: "",
  division_id: "",
  instructions: "",
  write_policy: "propose_writes" as WorkflowAgent["write_policy"],
  approver_mode: "owner" as WorkflowAgent["approver_mode"],
  output_mode: "room" as WorkflowAgent["output_mode"],
  cron_expr: "",
  timezone: "America/New_York",
  event_pattern: "",
  source_filter: "",
  debounce_seconds: 0,
};
export type WorkflowForm = typeof EMPTY_WORKFLOW;
export const EMPTY_SOURCE = {
  source_id: "",
  display_name: "",
  auth_mode: "hmac_sha256" as "hmac_sha256" | "bearer_secret",
  signature_header: "X-Conclave-Signature",
  timestamp_header: "",
  division_id: "",
  allowed_spaces: [] as string[],
  event_type_path: "",
  default_event_type: "webhook.received",
  subject_path: "",
  space_id_path: "",
  default_space_id: "",
  idempotency_path: "",
  secret: "",
};
