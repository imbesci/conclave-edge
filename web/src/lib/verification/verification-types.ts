import type { EvidenceRef } from "@/lib/api";

export type VerificationMode = "off" | "on" | "required";
export type ClaimVerdict = "supported" | "calculated" | "partial" | "unsupported" | "unchecked";
export type FlaggedClaim = { n: number; start: number; end: number; verdict: ClaimVerdict; text: string };
export type ClaimSpan = {
  n: number;
  start: number;
  end: number;
  verdict: ClaimVerdict;
  method: "rule" | "agent" | null;
  passes: boolean;
  waiting: boolean;
  has_calc?: boolean;
  source_count?: number;
  text: string;
};
export type ClaimCalcInput = { name: string; value: string; evidence?: EvidenceRef };
export type ClaimCalculation = { expression: string; result?: string; inputs: ClaimCalcInput[] };
export type VerifiedClaim = {
  n: number;
  start: number;
  end: number;
  kind: string;
  text: string;
  context: string;
  verdict: ClaimVerdict;
  method: "rule" | "agent" | null;
  evidence: EvidenceRef[];
  calculations: ClaimCalculation[];
  note: string;
  passes: boolean;
  waiting: boolean;
  accepted_reason?: string | null;
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  accepted_at?: string | null;
};
export type DeskApproval = {
  desk_approval_id: string;
  approved_by: string;
  approved_by_name: string;
  note: string;
  created_at: string;
  mine: boolean;
};
export type CitationReport = {
  report_id: string;
  claim_n?: number | null;
  server: string;
  object_ref: string;
  quote: string;
  reason: string;
  reported_by: string;
  reported_by_name: string;
  created_at: string;
};
export type AnswerVerification = {
  status: "none" | "queued" | "checking" | "done" | "failed" | "stale";
  total: number;
  passed: number;
  pending?: number;
  error: string | null;
  finished_at: string | null;
  can_check: boolean;
  flagged: FlaggedClaim[];
  spans?: ClaimSpan[];
  claims?: VerifiedClaim[];
  approvals: DeskApproval[];
  can_approve: boolean;
  reports: CitationReport[];
};
export type RoomVerificationSetting = {
  mode: VerificationMode;
  floor: VerificationMode;
  effective: VerificationMode;
  can_change: boolean;
};
export type SendCheckView = {
  required: boolean;
  state: "not_required" | "waiting" | "passed" | "needs_look" | "failed";
  message?: string;
  can_decide: boolean;
  check?: { status: string; total: number; passed: number; error: string | null; finished_at: string | null };
  claims: VerifiedClaim[];
};
export type WorkbookFinding = {
  kind: string;
  severity: "high" | "medium" | "low";
  sheet: string;
  cell: string;
  message: string;
};
export type WorkbookCheck = {
  status: "none" | "done";
  finished_at?: string | null;
  findings: WorkbookFinding[];
  formulas?: number;
  sheets?: number;
  truncated?: boolean;
};
export type DeskApprovalList = { approvals: DeskApproval[]; can_approve: boolean; why_not: string | null };
export type ModelQualityRow = {
  model: string;
  role: string;
  answers: number;
  checked: number;
  claims: number;
  claims_supported: number;
  claims_by_agent: number;
  bad_citations: number;
  desk_approved: number;
  avg_tokens: number | null;
  avg_ms: number | null;
  small_sample: boolean;
};
export type ModelQualityReport = {
  days: number;
  min_people: number;
  min_answers: number;
  rows: ModelQualityRow[];
};
