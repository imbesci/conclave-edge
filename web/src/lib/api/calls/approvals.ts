import type { AgentQuestion, QuestionAnswer } from "@/lib/questions/question-types";
import { enc, qs, req } from "@/lib/http/request";
import type { Approval, ApprovalPolicy, ApprovalRole, ToolApprovalEntry } from "../types/approvals";

export const approvalsCalls = {
  approvals: (status?: string) => req<Approval[]>("GET", `/api/approvals${qs({ status })}`),
  approval: (id: string) => req<Approval>("GET", `/api/approvals/${id}`),
  decide: (id: string, allow: boolean, reason?: string) =>
    req<Approval>(
      "POST",
      `/api/approvals/${id}`,
      reason?.trim() ? { allow, reason: reason.trim() } : { allow },
    ),
  answerQuestion: (id: string, answer: QuestionAnswer) =>
    req<AgentQuestion>("POST", `/api/questions/${id}/answer`, { answer }),
  approvalPolicies: () => req<ApprovalPolicy[]>("GET", "/api/approval-policies"),
  approvalRoles: () => req<ApprovalRole[]>("GET", "/api/approval-policies/roles"),
  saveApprovalPolicy: (body: Record<string, any>) =>
    req<ApprovalPolicy>("POST", "/api/approval-policies", body),
  toggleApprovalPolicy: (id: string, enabled: boolean) =>
    req<ApprovalPolicy>("PATCH", `/api/approval-policies/${id}`, { enabled }),
  deleteApprovalPolicy: (id: string) =>
    req<{ deleted: boolean; policy_id: string }>("DELETE", `/api/approval-policies/${enc(id)}`),
  toolApprovals: () => req<ToolApprovalEntry[]>("GET", "/api/tool-approvals"),
  setToolApproval: (tool: string, mode: "required" | "none", reason = "") =>
    req<ToolApprovalEntry>("PUT", `/api/tool-approvals/${enc(tool)}`, { mode, reason }),
  resetToolApproval: (tool: string) => req<ToolApprovalEntry>("DELETE", `/api/tool-approvals/${enc(tool)}`),
  batchSetToolApprovals: (
    changes: { tool: string; mode: "required" | "none" | "default"; reason?: string }[],
  ) => req<{ updated: ToolApprovalEntry[]; count: number }>("POST", "/api/tool-approvals/batch", { changes }),
  simulateApproval: (body: Record<string, any>) =>
    req<{
      required: boolean;
      matched_policies: { policy_id: string; name: string; owner_tier: string }[];
      stages: { role: string; division_id?: string }[];
    }>("POST", "/api/policies/simulate-approval", body),
};
